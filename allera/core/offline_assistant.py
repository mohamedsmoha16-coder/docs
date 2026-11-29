"""Safe, local-only assistant primitives for the existing ALLERA V7 package.

This module deliberately does not load a language model, call a network API,
execute generated code, or treat retrieved corpus text as instructions.
"""
from __future__ import annotations

import ast
import json
import math
import os
import re
import sqlite3
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import allera   # single implementation of secret scanning (stdlib-only core)

PACKAGE_DIR = Path(__file__).resolve().parent
CORPUS_PATH = PACKAGE_DIR / "corpus_big.json"
MAX_PROMPT_CHARS = 12_000
MAX_MEMORY_KEY_CHARS = 128
MAX_MEMORY_VALUE_CHARS = 4_096
MAX_CORPUS_BYTES = 5_000_000
MAX_SEARCH_HITS = 3
MAX_MANUS_CONTEXT_ITEMS = 50
MAX_MANUS_CONTEXT_CHARS = 8_000

_TOKEN_RE = re.compile(r"\w{2,}", re.UNICODE)
_STOPWORDS = {
    "me", "my", "is", "of", "to", "in", "it", "an", "as", "at", "be", "by", "do", "if", "on",
    "or", "so", "up", "us", "we", "you", "your", "can", "has", "have", "not", "but", "all",
    "the", "and", "for", "with", "from", "that", "this", "what", "when",
    "where", "which", "about", "into", "are", "was", "how", "why", "allera",
    "في", "من", "على", "الى", "إلى", "عن", "ما", "ماذا", "كيف", "هل", "هذا",
    "هذه", "ذلك", "التي", "الذي", "مع", "الى", "هو", "هي", "كان", "يكون",
}


def _tokens(text: str) -> set[str]:
    return {token.casefold() for token in _TOKEN_RE.findall(text) if token.casefold() not in _STOPWORDS}


def _validate_manus_context(items: list[dict[str, Any]] | None) -> list[dict[str, str]]:
    """Validate bounded, ephemeral evidence text supplied by Manus; never persist it."""
    if items is None:
        return []
    if not isinstance(items, list) or len(items) > MAX_MANUS_CONTEXT_ITEMS:
        raise ValueError(f"Manus context must be a list of at most {MAX_MANUS_CONTEXT_ITEMS} items.")
    clean: list[dict[str, str]] = []
    source_id_pattern = re.compile(r"[A-Za-z0-9][A-Za-z0-9._:/# -]{0,255}\Z")
    for item in items:
        if not isinstance(item, dict):
            raise ValueError("Each Manus context item must be an object.")
        title, source_id, content = item.get("title"), item.get("source_id"), item.get("content")
        if not all(isinstance(value, str) for value in (title, source_id, content)):
            raise ValueError("Each Manus context item needs string title, source_id, and content fields.")
        title, source_id, content = title.strip(), source_id.strip(), content.strip()
        if not title or not content or len(title) > 512 or len(source_id) > 256 or len(content) > MAX_MANUS_CONTEXT_CHARS:
            raise ValueError("A Manus context field is empty or exceeds its size limit.")
        if not source_id_pattern.fullmatch(source_id) or "?" in source_id or "@" in source_id:
            raise ValueError("source_id must be a public source label or URL without credentials/query parameters.")
        if any(allera.scan_text(value, include_email=False, assignments=True) for value in (title, source_id, content)):
            raise ValueError("Manus context appears to contain a credential; remove it before local use.")
        clean.append({"title": title, "source_id": source_id, "content": content})
    return clean


def _safe_arithmetic(expression: str) -> int | float:
    """Evaluate a small arithmetic expression without eval/exec or names."""
    if not expression or len(expression) > 256:
        raise ValueError("The arithmetic expression must contain 1–256 characters.")
    try:
        tree = ast.parse(expression, mode="eval")
    except SyntaxError as exc:
        raise ValueError("The expression is not valid arithmetic.") from exc

    count = 0

    def visit(node: ast.AST, depth: int = 0) -> int | float:
        nonlocal count
        count += 1
        if count > 64 or depth > 16:
            raise ValueError("The arithmetic expression is too complex.")
        if isinstance(node, ast.Expression):
            return visit(node.body, depth + 1)
        if isinstance(node, ast.Constant) and type(node.value) in (int, float):
            value = node.value
            if isinstance(value, int) and value.bit_length() > 256:
                raise ValueError("Integer is too large.")
            if isinstance(value, float) and not math.isfinite(value):
                raise ValueError("Non-finite numbers are not allowed.")
            return value
        if isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.UAdd, ast.USub)):
            value = visit(node.operand, depth + 1)
            return value if isinstance(node.op, ast.UAdd) else -value
        if isinstance(node, ast.BinOp) and isinstance(node.op, (ast.Add, ast.Sub, ast.Mult, ast.Div, ast.FloorDiv, ast.Mod, ast.Pow)):
            left = visit(node.left, depth + 1)
            right = visit(node.right, depth + 1)
            if isinstance(node.op, ast.Pow):
                if abs(right) > 12 or abs(left) > 1_000_000:
                    raise ValueError("Exponentiation is limited to small values.")
                value = left ** right
            elif isinstance(node.op, ast.Add):
                value = left + right
            elif isinstance(node.op, ast.Sub):
                value = left - right
            elif isinstance(node.op, ast.Mult):
                value = left * right
            elif isinstance(node.op, ast.Div):
                value = left / right
            elif isinstance(node.op, ast.FloorDiv):
                value = left // right
            else:
                value = left % right
            if isinstance(value, int) and value.bit_length() > 512:
                raise ValueError("The result is too large.")
            if isinstance(value, float) and (not math.isfinite(value) or abs(value) > 1e100):
                raise ValueError("The result is outside the supported range.")
            return value
        raise ValueError("Only numeric constants and basic arithmetic operators are allowed.")

    return visit(tree)


class OfflineAssistant:
    """Bounded offline utilities; not a general-purpose language model."""

    def __init__(self, db_path: str | os.PathLike[str] | None = None,
                 corpus_path: str | os.PathLike[str] | None = None) -> None:
        if db_path is None:
            state_root = Path(os.environ.get("ALLERA_STATE_DIR", str(Path(__file__).resolve().parent / "state")))
            state_root.mkdir(parents=True, exist_ok=True)
            self.db_path = state_root / "memory.sqlite3"
        else:
            self.db_path = Path(db_path)
            if str(db_path) == ":memory:":
                raise ValueError("Use a temporary SQLite file; per-request connections do not support :memory:.")
            self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self.corpus_path = Path(corpus_path) if corpus_path is not None else CORPUS_PATH
        self._corpus: list[dict[str, Any]] | None = None
        self._initialize_memory()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path), timeout=5)
        conn.execute("PRAGMA busy_timeout = 5000")
        return conn

    def _initialize_memory(self) -> None:
        with closing(self._connect()) as conn:
            conn.execute("CREATE TABLE IF NOT EXISTS memories (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL)")
            conn.execute("CREATE TABLE IF NOT EXISTS memory_history (id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL, value TEXT NOT NULL, updated_at TEXT NOT NULL)")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_memory_history_key_id ON memory_history(key, id DESC)")
            conn.execute("INSERT INTO memory_history(key, value, updated_at) "
                         "SELECT m.key, m.value, m.updated_at FROM memories AS m "
                         "WHERE NOT EXISTS (SELECT 1 FROM memory_history AS h WHERE h.key = m.key)")
            conn.commit()

    @staticmethod
    def capabilities() -> dict[str, Any]:
        return {
            "mode": "offline-local",
            "model_loaded": False,
            "external_api": False,
            "features": [
                "safe_arithmetic", "explicit_sqlite_memory", "local_lexical_corpus_search",
                "append_only_memory_history", "capability_status", "bounded_request_validation",
            ],
            "limitations": [
                "not a general-purpose LLM", "no remote web search", "no QPU or BCI hardware",
                "no autonomous source modification or file deletion",
            ],
        }

    def _memory_put(self, key: str, value: str) -> None:
        key = key.strip()
        if not key or len(key) > MAX_MEMORY_KEY_CHARS:
            raise ValueError(f"Memory key must contain 1–{MAX_MEMORY_KEY_CHARS} characters.")
        if not value.strip() or len(value) > MAX_MEMORY_VALUE_CHARS:
            raise ValueError(f"Memory value must contain 1–{MAX_MEMORY_VALUE_CHARS} characters.")
        now = datetime.now(timezone.utc).isoformat()
        with closing(self._connect()) as conn:
            try:
                conn.execute("BEGIN IMMEDIATE")
                conn.execute("INSERT INTO memory_history(key, value, updated_at) VALUES (?, ?, ?)",
                             (key, value.strip(), now))
                conn.execute(
                    "INSERT INTO memories(key, value, updated_at) VALUES (?, ?, ?) "
                    "ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at",
                    (key, value.strip(), now),
                )
                conn.commit()
            except Exception:
                conn.rollback()
                raise

    def _memory_get(self, key: str) -> str | None:
        with closing(self._connect()) as conn:
            row = conn.execute("SELECT value FROM memories WHERE key = ?", (key.strip(),)).fetchone()
        return row[0] if row else None

    def _memory_history(self, key: str) -> list[dict[str, str]]:
        key = key.strip()
        if not key or len(key) > MAX_MEMORY_KEY_CHARS:
            raise ValueError(f"Memory key must contain 1–{MAX_MEMORY_KEY_CHARS} characters.")
        with closing(self._connect()) as conn:
            rows = conn.execute(
                "SELECT value, updated_at FROM memory_history WHERE key = ? ORDER BY id DESC LIMIT 20",
                (key,),
            ).fetchall()
        return [{"value": row[0], "updated_at": row[1]} for row in rows]

    def _ensure_corpus(self) -> list[dict[str, Any]]:
        if self._corpus is None:
            if not self.corpus_path.exists() or self.corpus_path.stat().st_size > MAX_CORPUS_BYTES:
                self._corpus = []
            else:
                try:
                    data = json.loads(self.corpus_path.read_text(encoding="utf-8"))
                    documented = data.get("documented", []) if isinstance(data, dict) else []
                    self._corpus = [item for item in documented if isinstance(item, dict)]
                except (OSError, json.JSONDecodeError, UnicodeError):
                    self._corpus = []
        return self._corpus

    def corpus_size(self) -> int:
        return len(self._ensure_corpus())

    def corpus_document(self, number: int) -> dict[str, Any] | None:
        """Return document ``number`` (1-based) or None if it does not exist."""
        corpus = self._ensure_corpus()
        if not isinstance(number, int) or not 1 <= number <= len(corpus):
            return None
        item = corpus[number - 1]
        return {"source_id": f"local_corpus#document-{number:04d}",
                "title": str(item.get("title", ""))[:1_000],
                "content": str(item.get("content", ""))[:20_000]}

    def _search_corpus(self, query: str) -> list[dict[str, Any]]:
        self._ensure_corpus()
        query_tokens = _tokens(query)
        if not query_tokens:
            return []
        hits = []
        for index, item in enumerate(self._corpus):
            title = str(item.get("title", ""))[:1_000]
            content = str(item.get("content", ""))[:20_000]
            overlap = query_tokens & _tokens(title + " " + content)
            if not overlap:
                continue
            # A transparent lexical overlap score, not a calibrated confidence.
            hits.append({
                "source_id": f"local_corpus#document-{index + 1:04d}",
                "title": title or f"Document {index + 1}",
                "snippet": content[:900],
                "matched_terms": sorted(overlap),
                "overlap_count": len(overlap),
            })
        hits.sort(key=lambda hit: (-hit["overlap_count"], hit["source_id"]))
        return hits[:MAX_SEARCH_HITS]

    def _search_manus_context(self, query: str, items: list[dict[str, str]]) -> list[dict[str, Any]]:
        query_tokens = _tokens(query)
        hits = []
        for item in items:
            overlap = query_tokens & _tokens(item["title"] + " " + item["content"])
            if overlap:
                hits.append({"source_id": item["source_id"], "title": item["title"],
                             "snippet": item["content"][:900], "matched_terms": sorted(overlap),
                             "overlap_count": len(overlap),
                             "provenance": "Manus-supplied text; not independently verified by ALLERA"})
        hits.sort(key=lambda hit: (-hit["overlap_count"], hit["source_id"]))
        return hits[:MAX_SEARCH_HITS]

    def process(self, prompt: str, manus_context: list[dict[str, Any]] | None = None) -> dict[str, Any]:
        if not isinstance(prompt, str):
            raise TypeError("prompt must be a string")
        prompt = prompt.strip()
        if not prompt:
            raise ValueError("prompt must not be empty")
        if len(prompt) > MAX_PROMPT_CHARS:
            raise ValueError(f"prompt exceeds {MAX_PROMPT_CHARS} characters")
        context_items = _validate_manus_context(manus_context)

        lowered = prompt.casefold()
        if lowered in {"status", "health", "capabilities", "الحالة", "القدرات", "حالة"}:
            return {"answer": "ALLERA تعمل في وضع محلي محدود؛ لا يوجد نموذج لغوي أو API محمّل.",
                    "mode": "capability_status", "sources": [], "saved": False,
                    "capabilities": self.capabilities()}

        put = re.match(r"^(?:remember|save|store|احفظ|تذكر)\s+([^:=]{1,128})\s*[:=]\s*(.{1,4096})$", prompt, re.I | re.S)
        if put:
            key, value = put.group(1).strip(), put.group(2).strip()
            self._memory_put(key, value)
            return {"answer": f"حُفظت المعلومة محليًا باسم: {key}", "mode": "memory_store",
                    "sources": [], "saved": True}

        history = re.match(r"^(?:memory history|history|سجل الذاكرة|سجل)\s+(.{1,128})$", prompt, re.I)
        if history:
            key = history.group(1).strip()
            versions = self._memory_history(key)
            return {"answer": f"تاريخ الذاكرة يحتوي {len(versions)} نسخة محفوظة للمفتاح: {key}",
                    "mode": "memory_history", "sources": versions, "saved": False}

        get = re.match(r"^(?:recall|retrieve|استرجع|اعرض)\s+(.{1,128})$", prompt, re.I)
        if get:
            key = get.group(1).strip()
            value = self._memory_get(key)
            return {"answer": value if value is not None else f"لا توجد ذاكرة محفوظة بالمفتاح: {key}",
                    "mode": "memory_recall", "sources": [], "saved": False}

        calc = re.match(r"^(?:calculate|calc|احسب(?:\s+لي)?)\s*[:：]?\s*(.+)$", prompt, re.I | re.S)
        if calc:
            try:
                result = _safe_arithmetic(calc.group(1).strip())
            except (ZeroDivisionError, OverflowError) as exc:
                raise ValueError("The arithmetic operation is undefined or outside the supported range.") from exc
            return {"answer": str(result), "mode": "safe_arithmetic", "sources": [], "saved": False}

        local_hits = self._search_corpus(prompt)
        context_hits = self._search_manus_context(prompt, context_items)
        hits = (context_hits + local_hits)[:MAX_SEARCH_HITS]
        if hits:
            mode = "combined_lexical_search" if local_hits and context_hits else (
                "manus_context_lexical_search" if context_hits else "local_lexical_search")
            return {"answer": "عُثر على مقتطفات نصية بالمطابقة الحرفية؛ ALLERA لم تتحقق مستقلًا من صحتها.",
                    "mode": mode, "sources": hits, "saved": False}

        return {
            "answer": "لا أملك محليًا نموذجًا عامًا لتنفيذ هذا الطلب. أستطيع إجراء حساب آمن، حفظ/استرجاع معلومة بطلب صريح، فحص الحالة، أو البحث الحرفي في corpus المحلي.",
            "mode": "unsupported_local_request", "sources": [], "saved": False,
        }
