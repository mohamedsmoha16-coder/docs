#!/usr/bin/env python3
"""ALLERA core - local assistant and staged self-verifying runtime (stdlib only).

This file is the dependency-free core of the merged ALLERA project. The MCP server
(allera_mcp_server.py) and offline_assistant.py import it, so each capability lives in
exactly one place. Stage 13 of the selftest enforces that this file imports only the
standard library.

Standard library only. ASCII-only source; Arabic text lives in RES as unicode escapes.
Run `python allera.py -h` for the command list. First steps: selftest, probe, models, ask.
"""
import argparse, ast, atexit, datetime, hashlib, io, ipaddress, json, os, platform, re, secrets
import shutil, signal, socket, subprocess, sys, tempfile, threading, time, unittest
import importlib.metadata as md
import xml.etree.ElementTree as ET
from dataclasses import dataclass, field
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Callable, Dict, List, Optional, Tuple
from urllib.error import HTTPError, URLError
from urllib.parse import quote_plus, urlencode, urlparse
from urllib.request import Request, urlopen

if sys.version_info < (3, 10):
    sys.exit("Python 3.10+ is required")

VERSION = "7.3.0"
GUARD = "ALLERA_NO_RECURSE"
SCRIPT = Path(__file__).resolve()
ROOT = Path(os.environ.get("ALLERA_HOME") or SCRIPT.parent).resolve()
DEFAULT_PORT = 9931
STATE_DEFAULT = Path(os.environ.get("ALLERA_STATE_DIR") or (ROOT / "state"))   # one state dir shared with offline_assistant
TMP_PREFIX = ".allera-"
SYSTEM_PROMPT = ("You are ALLERA, a local personal assistant. Never claim an action, test, or research "
                 "result without evidence. Never invent citations or capabilities. Separate facts, "
                 "inferences, and assumptions. Answer in the user's language.")

RES = json.loads(r'''{"ar": {"lbl_done": "\u0645\u0627 \u062a\u0645", "lbl_verification": "\u0627\u0644\u062a\u062d\u0642\u0642", "lbl_incomplete": "\u0645\u0627 \u0644\u0645 \u064a\u0643\u062a\u0645\u0644", "lbl_external": "\u0627\u0644\u0627\u0639\u062a\u0645\u0627\u062f \u0627\u0644\u062e\u0627\u0631\u062c\u064a", "lbl_rollback": "\u0627\u0644\u062a\u0631\u0627\u062c\u0639", "lbl_next": "\u0627\u0644\u062e\u0637\u0648\u0629 \u0627\u0644\u062a\u0627\u0644\u064a\u0629 / \u0627\u0644\u0645\u0648\u0627\u0641\u0642\u0629 \u0627\u0644\u0645\u0637\u0644\u0648\u0628\u0629", "approval_prompt": "\u0647\u0644 \u062a\u0648\u0627\u0641\u0642 \u0635\u0631\u0627\u062d\u0629\u064b \u0639\u0644\u0649 \u062a\u0646\u0641\u064a\u0630 \u0647\u0630\u0627 \u0627\u0644\u0625\u062c\u0631\u0627\u0621\u061f \u0627\u0643\u062a\u0628 yes \u0644\u0644\u0645\u0648\u0627\u0641\u0642\u0629", "approval_denied": "\u0644\u0645 \u062a\u064f\u0645\u0646\u062d \u0627\u0644\u0645\u0648\u0627\u0641\u0642\u0629\u061b \u0644\u0645 \u064a\u064f\u0646\u0641\u064e\u0651\u0630 \u0627\u0644\u0625\u062c\u0631\u0627\u0621.", "hermes_stop": "\u062a\u0648\u0642\u0641: \u064a\u062c\u0628 \u062a\u062d\u062f\u064a\u062f \u0645\u0646\u062a\u062c HERMES \u0627\u0644\u0645\u0642\u0635\u0648\u062f \u0648\u0625\u0635\u062f\u0627\u0631\u0647 \u0642\u0628\u0644 \u0628\u0646\u0627\u0621 \u0623\u064a \u062a\u0643\u0627\u0645\u0644\u060c \u0648\u0644\u0627 \u0623\u0641\u062a\u0631\u0636.", "verdict_partial": "\u0627\u0644\u0646\u062a\u064a\u062c\u0629: \u0628\u0646\u0627\u0621 \u062c\u0632\u0626\u064a \u0635\u0627\u062f\u0642\u060c \u062a\u0648\u062c\u062f \u0645\u0631\u0627\u062d\u0644 \u063a\u064a\u0631 \u0645\u0643\u062a\u0645\u0644\u0629 \u0645\u0639 \u0623\u0633\u0628\u0627\u0628\u0647\u0627.", "verdict_complete": "\u0627\u0644\u0646\u062a\u064a\u062c\u0629: \u062c\u0645\u064a\u0639 \u0627\u0644\u0645\u0631\u0627\u062d\u0644 \u0645\u0643\u062a\u0645\u0644\u0629."}, "en": {"lbl_done": "Done", "lbl_verification": "Verification", "lbl_incomplete": "Not complete", "lbl_external": "External dependency", "lbl_rollback": "Rollback", "lbl_next": "Next step / approval required", "approval_prompt": "Do you explicitly approve this action? Type yes to approve", "approval_denied": "Approval not granted; action not executed.", "hermes_stop": "STOP: the intended HERMES product and version must be identified before any integration; no assumption is made.", "verdict_partial": "Result: honest partial build; some stages are incomplete, reasons listed.", "verdict_complete": "Result: all stages complete."}, "claim_patterns": {"en": ["(?i)\\bquantum\\b", "(?i)\\b(7th|seventh)[- ]generation\\b", "(?i)\\b(outperform\\w*|beats?|surpass\\w*|better than)\\b.*\\b(google|openai|microsoft|anthropic|meta|nvidia|amazon)\\b", "(?i)\\b\\d+\\+?\\s*years?\\s+of\\s+(human\\s+)?experience\\b", "(?i)\\b(zero|no)\\s+(errors?|bugs?|hallucinations?)\\b|eliminat\\w+\\s+(all\\s+)?errors", "(?i)100\\s*%\\s*(accurate|correct|reliable)"], "ar": ["\u0627\u0644\u062c\u064a\u0644 \u0627\u0644\u0633\u0627\u0628\u0639", "\u0627\u0644\u0645\u062d\u0631\u0643 \u0627\u0644\u0643\u0645\u064a|\u062d\u0648\u0633\u0628\u0629 \u0643\u0645\u064a\u0629|\u0627\u0644\u062d\u0648\u0633\u0628\u0629 \u0627\u0644\u0643\u0645\u064a\u0629", "\\d+\\s*(\u0633\u0646\u0629|\u0633\u0646\u0648\u0627\u062a)\\s*(\u0645\u0646\\s*)?\u062e\u0628\u0631\u0629", "\u0627\u0644\u0642\u0636\u0627\u0621 (\u0627\u0644\u0643\u0627\u0645\u0644 )?\u0639\u0644\u0649 \u0627\u0644\u0623\u062e\u0637\u0627\u0621"]}}''')


def t(key: str, lang: str = "ar") -> str:
    return RES.get(lang, RES["en"]).get(key, RES["en"].get(key, key))


# ------------------------------------------------------------------ utilities
def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(p) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def utc_stamp() -> str:
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")


def jdump(obj, indent: Optional[int] = 1) -> str:
    return json.dumps(obj, ensure_ascii=True, indent=indent, default=str)


def atomic_write(path, data: bytes) -> None:
    """Write via temp file + fsync + replace; keeps the mode of an existing target."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=str(path.parent), prefix=TMP_PREFIX)
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(data)
            fh.flush()
            os.fsync(fh.fileno())
        if path.exists():
            shutil.copymode(str(path), tmp)
        os.replace(tmp, str(path))
    except BaseException:
        if os.path.exists(tmp):
            os.unlink(tmp)
        raise


SKIP_VCS = frozenset({".git", "node_modules", "__pycache__", ".venv", "venv"})
SKIP_RES = SKIP_VCS | {"resources", "res", "locales", "i18n"}


def walk(root, skip=SKIP_VCS):
    """Yield regular files under root, pruning skipped directory names (relative to root only)."""
    root = Path(root)
    if root.is_file():
        yield root
        return
    for d, dirs, files in os.walk(root):
        dirs[:] = [x for x in dirs if x.lower() not in skip]
        for f in files:
            p = Path(d, f)
            if not p.is_symlink():
                yield p


# ------------------------------------------------------- stage 3: approval gate
SAFE_ACTIONS = frozenset({"read", "snapshot", "verify", "report"})


class ApprovalGate:
    """Deny-by-default gate. Only the exact reply 'yes' approves; silence never does."""

    def __init__(self, responder: Optional[Callable[[str, str], Optional[str]]] = None):
        self.responder = responder
        self.audit: List[dict] = []

    def request(self, action: str, detail: str = "") -> bool:
        if action in SAFE_ACTIONS:
            self.audit.append({"action": action, "approved": True, "mode": "auto"})
            return True
        answer = self.responder(action, detail) if self.responder else None
        ok = isinstance(answer, str) and answer.strip().lower() == "yes"
        self.audit.append({"action": action, "approved": ok, "mode": "explicit"})
        return ok

    def require(self, action: str, detail: str = "") -> None:
        if not self.request(action, detail):
            raise PermissionError("approval not granted for " + action)


def make_responder(lang: str, assume_yes: bool = False):
    def responder(action: str, detail: str):
        if assume_yes:
            return "yes"
        if not sys.stdin or not sys.stdin.isatty():
            return None
        print("[%s] %s" % (action, detail))
        print(t("approval_prompt", lang))
        return input("> ")
    return responder


# ------------------------------------------------ stage 4: snapshots / rollback
class SnapshotStore:
    def __init__(self, root):
        self.root = Path(root)
        self.root.mkdir(parents=True, exist_ok=True)

    def snapshot(self, target, label: str = "snap") -> Path:
        target = Path(target)
        digest = sha256_file(target)
        dest = self.root / ("%s_%s_%s.bak" % (utc_stamp(), label, digest[:12]))
        shutil.copy2(target, dest)
        meta = {"source": str(target.resolve()), "sha256": digest, "label": label}
        atomic_write(dest.with_suffix(".json"), jdump(meta).encode("ascii"))
        return dest

    def latest(self, label: Optional[str] = None, source=None) -> Optional[Path]:
        want = str(Path(source).resolve()) if source else None
        for meta_file in sorted(self.root.glob("*.json"), reverse=True):
            meta = json.loads(meta_file.read_text(encoding="ascii"))
            if (label is None or meta["label"] == label) and (want is None or meta["source"] == want):
                return meta_file.with_suffix(".bak")
        return None

    def restore(self, snap, target) -> None:
        snap = Path(snap)
        meta = json.loads(snap.with_suffix(".json").read_text(encoding="ascii"))
        if sha256_file(snap) != meta["sha256"]:
            raise ValueError("snapshot is corrupted")
        atomic_write(target, snap.read_bytes())


# ------------------------------------------------ stage 5: secrets / PII scanner
SECRET_PATTERNS = [
    ("aws_access_key", re.compile(r"AKIA[0-9A-Z]{16}")),
    ("private_key", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
    ("bearer_token", re.compile(r"(?i)bearer\s+[A-Za-z0-9\-._~+/]{20,}")),
    ("generic_secret", re.compile(r"(?i)(api[_-]?key|secret|password|passwd|token)\s*[:=]\s*['\"][^'\"\s]{8,}['\"]")),
    ("provider_token", re.compile(r"\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9_]{20,})\b")),
    ("email", re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")),
]
# Unquoted "key: value" / "key=value" assignments. Too noisy for source code, so only used when asked.
ASSIGNED_SECRET_RE = re.compile(r"(?i)\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|password)\b\s*[:=]\s*\S{6,}")
CARD_RE = re.compile(r"\b(?:\d[ -]?){13,19}\b")
SECRET_KEY_RE = re.compile(r"(?i)(api[_-]?key|secret|password|passwd|token|authorization)")


def luhn_ok(number: str) -> bool:
    digits = [int(c) for c in number if c.isdigit()]
    if not 13 <= len(digits) <= 19:
        return False
    total = 0
    for i, d in enumerate(reversed(digits)):
        if i % 2 == 1:
            d = d * 2 - 9 if d > 4 else d * 2
        total += d
    return total % 10 == 0


def scan_text(text: str, include_email: bool = True, assignments: bool = False) -> List[dict]:
    out = []
    for ln, line in enumerate(text.splitlines(), 1):
        for kind, pat in SECRET_PATTERNS:
            if (kind != "email" or include_email) and pat.search(line):
                out.append({"kind": kind, "line": ln})
        if assignments and ASSIGNED_SECRET_RE.search(line):
            out.append({"kind": "assigned_secret", "line": ln})
        out += [{"kind": "card_number", "line": ln} for m in CARD_RE.finditer(line) if luhn_ok(m.group(0))]
    return out


def redact(text: str, include_email: bool = True) -> str:
    for kind, pat in SECRET_PATTERNS:
        if kind != "email" or include_email:
            text = pat.sub("[REDACTED:%s]" % kind, text)
    return CARD_RE.sub(lambda m: "[REDACTED:card_number]" if luhn_ok(m.group(0)) else m.group(0), text)


def sanitize(obj):
    if isinstance(obj, dict):
        return {k: ("[REDACTED:key]" if SECRET_KEY_RE.search(str(k)) else sanitize(v)) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [sanitize(v) for v in obj]
    return redact(obj) if isinstance(obj, str) else obj


def scan_tree(root, max_bytes: int = 1_000_000) -> Tuple[List[dict], int]:
    """Secrets/PII scan over text files; returns (findings, number of unreadable or oversized files)."""
    bad, skipped = [], 0
    for fp in walk(root):
        try:
            if fp.stat().st_size > max_bytes:
                raise ValueError("too large")
            bad += [{"file": str(fp), **x} for x in scan_text(fp.read_text(encoding="utf-8"))]
        except (ValueError, OSError):
            skipped += 1
    return bad, skipped


# ------------------------------------------------- stage 6: Arabic-free lint
ARABIC_RANGES = ((0x0600, 0x06FF), (0x0750, 0x077F), (0x08A0, 0x08FF), (0xFB50, 0xFDFF), (0xFE70, 0xFEFF))
SOURCE_EXTS = {".py", ".js", ".ts", ".tsx", ".jsx", ".java", ".kt", ".c", ".cpp", ".h", ".cs", ".go",
               ".rs", ".sh", ".ps1", ".bat", ".css", ".rb", ".php", ".swift"}


def has_arabic(s: str) -> bool:
    return any(lo <= ord(c) <= hi for c in s for lo, hi in ARABIC_RANGES)


def lint_text(text: str) -> List[int]:
    return [i for i, line in enumerate(text.splitlines(), 1) if has_arabic(line)]


def lint_tree(root) -> List[dict]:
    out = []
    for p in walk(root, SKIP_RES):
        if has_arabic(p.name):
            out.append({"file": str(p), "line": 0, "why": "file name"})
        if p.suffix.lower() in SOURCE_EXTS:
            try:
                text = p.read_text(encoding="utf-8")
            except (UnicodeDecodeError, OSError):
                out.append({"file": str(p), "line": 0, "why": "unreadable source"})
                continue
            out += [{"file": str(p), "line": ln, "why": "source text"} for ln in lint_text(text)]
    return out


# ------------------------------------------------- stage 7: claim boundaries
CLAIM_RES = [("%s_%d" % (lang, i), re.compile(src)) for lang in ("en", "ar") for i, src in enumerate(RES["claim_patterns"][lang])]


def check_claims(text: str) -> List[dict]:
    out = []
    for ln, line in enumerate(text.splitlines(), 1):
        for name, pat in CLAIM_RES:
            if pat.search(line):
                has_ev = "[evidence:" in line.lower()
                out.append({"line": ln, "pattern": name,
                            "status": "evidence_attached_needs_review" if has_ev else "unverified",
                            "action": "convert to KPI + benchmark + test, or remove"})
    return out


# ------------------------------------------------- stage 8: source registry
SRC_CATS = {"official", "reliable", "unofficial"}
RELIABILITY = {"official": 5, "reliable": 4, "unofficial": 2}
URL_RE = re.compile(r"^https://[^\s/]+\.[^\s/]+")


def validate_sources(items) -> Tuple[List[str], dict]:
    if isinstance(items, dict):
        items = items.get("sources")
    if not isinstance(items, list):
        return ["source list is missing or invalid"], {"official_or_reliable": 0, "unofficial": 0,
                                                       "meets_20_30": False, "disclosure": "No usable source list."}
    errors, seen, valid = [], set(), []
    for i, s in enumerate(items):
        if not isinstance(s, dict):
            errors.append("#%d is not an object" % i)
            continue
        valid.append(s)
        miss = [k for k in ("title", "url", "category", "accessed", "reliability") if k not in s]
        if miss:
            errors.append("#%d missing %s" % (i, miss))
            continue
        if not URL_RE.match(str(s["url"])):
            errors.append("#%d invalid or non-HTTPS url" % i)
        if s["url"] in seen:
            errors.append("#%d duplicate url" % i)
        seen.add(s["url"])
        if s["category"] not in SRC_CATS:
            errors.append("#%d invalid category" % i)
        try:
            datetime.date.fromisoformat(str(s["accessed"]))
        except ValueError:
            errors.append("#%d invalid accessed date" % i)
        rel = s["reliability"]
        if not (isinstance(rel, int) and not isinstance(rel, bool) and 0 <= rel <= 5):
            errors.append("#%d reliability must be int 0..5" % i)
        elif s["category"] == "unofficial" and rel >= 4:
            errors.append("#%d unofficial source presented as reliable" % i)
    good = sum(1 for s in valid if s.get("category") in ("official", "reliable"))
    unof = sum(1 for s in valid if s.get("category") == "unofficial")
    meets = not errors and good >= 20 and unof >= 30
    return errors, {"official_or_reliable": good, "unofficial": unof, "meets_20_30": meets,
                    "disclosure": "" if meets else "Target 20 reliable + 30 unofficial NOT met or list has errors; state this explicitly.",
                    "note": "Source count is not evidence of correctness."}


# ------------------------------------------------- stages 9 / 2: epistemics, task protocol
@dataclass
class Statement:
    kind: str
    text: str
    evidence: str = ""


def validate_statements(stmts: List[Statement]) -> List[str]:
    errors = []
    for i, s in enumerate(stmts):
        if s.kind not in ("fact", "inference", "assumption"):
            errors.append("#%d invalid kind" % i)
        if not s.text.strip():
            errors.append("#%d empty text" % i)
        if s.kind == "fact" and not s.evidence.strip():
            errors.append("#%d fact without evidence" % i)
    return errors


@dataclass
class TaskSpec:
    goal: str
    scope: str
    constraints: List[str]
    done_criterion: str
    stop_conditions: List[str]
    steps: List[str] = field(default_factory=list)
    large: bool = False
    impactful: bool = False
    plan_explained: bool = False

    def validate(self) -> List[str]:
        e = ["%s is required" % n for n in ("goal", "scope", "done_criterion") if not getattr(self, n).strip()]
        if not self.stop_conditions:
            e.append("stop_conditions is required")
        if self.large and len(self.steps) < 2:
            e.append("large task must be split into 2+ steps")
        if self.impactful and not self.plan_explained:
            e.append("plan must be explained before an impactful change")
        return e


# ------------------------------------------- stages 10 / 22 / 11: logs, change log, report
class JsonlLog:
    """Append-only redacted JSON-lines log (metadata only; secrets never reach the file)."""

    def __init__(self, path):
        self.path = Path(path)

    def add(self, event: str, **fields) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        rec = sanitize({"ts": utc_stamp(), "event": event, **fields})
        with open(self.path, "a", encoding="ascii") as fh:
            fh.write(json.dumps(rec, ensure_ascii=True) + "\n")

    def entries(self, event: Optional[str] = None) -> List[dict]:
        if not self.path.exists():
            return []
        rows = [json.loads(x) for x in self.path.read_text(encoding="ascii").splitlines() if x]
        return [r for r in rows if event is None or r.get("event") == event]


class ChangeLog(JsonlLog):
    def record(self, change: str, reason: str, verification: str) -> None:
        for name, v in (("change", change), ("reason", reason), ("verification", verification)):
            if not isinstance(v, str) or not v.strip():
                raise ValueError("%s is required" % name)
        self.add("change", change=change, reason=reason, verification=verification)


def render_report(lang, done, verification, incomplete, external, rollback, nxt) -> str:
    rows = (("lbl_done", done), ("lbl_verification", verification), ("lbl_incomplete", incomplete),
            ("lbl_external", external), ("lbl_rollback", rollback), ("lbl_next", nxt))
    return "\n".join("- %s: %s" % (t(k, lang), v) for k, v in rows)


# ------------------------------------------------- stage 13: license / dependency audit
def classify_license(text: str) -> str:
    s = (text or "").lower()
    if not s.strip():
        return "unknown"
    if re.search(r"\b(agpl|gpl|lgpl|mpl|eupl|copyleft)", s):
        return "copyleft"
    if re.search(r"\b(mit|bsd|apache|isc|psf|python software foundation|unlicense|zlib)\b", s):
        return "permissive"
    return "unknown"


def audit_installed() -> List[dict]:
    out = []
    for d in md.distributions():
        try:
            meta = d.metadata
            lic = meta.get("License-Expression") or meta.get("License") or ""
            if not lic.strip() or len(lic) > 200:
                lic = " ".join(c for c in (meta.get_all("Classifier") or []) if c.startswith("License"))
            out.append({"name": meta.get("Name", "?"), "license_class": classify_license(lic)})
        except (TypeError, AttributeError, OSError):
            out.append({"name": "?", "license_class": "unknown"})  # damaged metadata is reported, not hidden
    return out


def script_imports(src: str) -> set:
    names = set()
    for node in ast.walk(ast.parse(src)):
        if isinstance(node, ast.Import):
            names |= {a.name.split(".")[0] for a in node.names}
        elif isinstance(node, ast.ImportFrom) and node.module and node.level == 0:
            names.add(node.module.split(".")[0])
    return names


# ------------------------------------------------- stages 14 / 15 / 16: environment
def detect_platform(system=None, version=None, env=None) -> str:
    env = os.environ if env is None else env
    system = system or platform.system()
    if "ANDROID_ROOT" in env and "ANDROID_DATA" in env:
        return "android"
    if system == "Windows":
        try:
            build = int((version or platform.version()).split(".")[2])
        except (IndexError, ValueError):
            return "windows_unknown"
        return "windows11" if build >= 22000 else "windows10"
    return "linux" if system == "Linux" else "other_" + system.lower()


def ram_bytes() -> Optional[int]:
    """Total physical memory, or None when the OS call fails. [UNVERIFIED on Windows: needs a Windows host]"""
    try:
        if os.name == "nt":
            import ctypes

            class MemStatus(ctypes.Structure):
                _fields_ = [("dwLength", ctypes.c_ulong), ("dwMemoryLoad", ctypes.c_ulong)] + [
                    (n, ctypes.c_ulonglong) for n in ("total", "avail", "ptotal", "pavail", "vtotal", "vavail", "vext")]
            m = MemStatus()
            m.dwLength = ctypes.sizeof(m)
            return int(m.total) if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(m)) else None
        return os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES")
    except (OSError, ValueError, AttributeError):
        return None


def probe_resources(path=None) -> dict:
    du = shutil.disk_usage(path or os.getcwd())
    return {"cpus": os.cpu_count() or 1, "mem_bytes": ram_bytes(), "disk_total": du.total, "disk_free": du.free}


KNOWN_RUNTIMES = ("ollama", "llama-cli", "llama-server", "llamafile", "lms")


def server_binary(root=ROOT, path_env: Optional[str] = None) -> Optional[Path]:
    """Bundled runtime/*/llama-server (newest folder name first), else PATH."""
    name = "llama-server.exe" if os.name == "nt" else "llama-server"
    for p in sorted(Path(root).glob("runtime/*/" + name), reverse=True):
        if p.is_file():
            return p
    found = shutil.which(name, path=path_env)
    return Path(found) if found else None


def discover_local_runtimes(path_env: Optional[str] = None, root=ROOT) -> dict:
    found = {n: shutil.which(n, path=path_env) for n in KNOWN_RUNTIMES}
    bundled = server_binary(root, path_env)
    if bundled:
        found["llama-server"] = str(bundled)
    return {"found": {k: v for k, v in found.items() if v}, "verified_integration": False,
            "note": "Presence on disk or PATH is not proof the runtime works or has a model loaded."}


# ------------------------------------------------- stage 27: portable names and safe paths
WIN_RESERVED = {"CON", "PRN", "AUX", "NUL"} | {"COM%d" % i for i in range(1, 10)} | {"LPT%d" % i for i in range(1, 10)}
PROTECTED_PARTS = {"secrets", ".git", "node_modules", "__pycache__"}
PROTECTED_NAMES = {"auth.json", "credentials.json"}


def validate_portable_name(name: str) -> List[str]:
    e = []
    if not name or len(name) > 255:
        e.append("length")
    if re.search(r'[<>:"/\\|?*\x00-\x1f]', name):
        e.append("illegal character")
    if name.endswith((" ", ".")):
        e.append("trailing space or dot")
    if name.split(".")[0].upper() in WIN_RESERVED:
        e.append("reserved name")
    return e


def safe_path(root, relative: str) -> Path:
    """Resolve relative inside root; reject traversal, symlink escapes, and protected locations."""
    root = Path(root).resolve()
    cand = (root / relative).resolve()
    if cand != root and root not in cand.parents:
        raise ValueError("path escapes the selected workspace")
    if any(part.lower() in PROTECTED_PARTS for part in cand.relative_to(root).parts):
        raise ValueError("protected path")
    if cand.name.lower() in PROTECTED_NAMES or cand.name.lower().startswith(".env"):
        raise ValueError("protected file")
    return cand


# ------------------------------------------------- workspace skills (read / write / edit / delete / clean / exec)
JUNK_FILES = {"thumbs.db", ".ds_store"}
OUTPUT_CAP = 65536


class Workspace:
    """Guarded file and command operations. Every change needs approval, leaves a snapshot, and is logged."""

    def __init__(self, root, state, gate: ApprovalGate):
        self.root = Path(root).resolve()
        self.gate = gate
        self.snaps = SnapshotStore(Path(state) / "snapshots")
        self.log = JsonlLog(Path(state) / "allera.log.jsonl")

    def read(self, rel: str, limit: int = 1_000_000) -> str:
        p = safe_path(self.root, rel)
        if not p.is_file() or p.stat().st_size > limit:
            raise ValueError("file is missing or exceeds the %d byte limit" % limit)
        return p.read_text(encoding="utf-8")

    def write(self, rel: str, content: str) -> dict:
        p = safe_path(self.root, rel)
        if p.exists() and not p.is_file():
            raise ValueError("only regular files can be replaced")
        if not p.exists() and validate_portable_name(p.name):
            raise ValueError("non-portable file name: " + ", ".join(validate_portable_name(p.name)))
        self.gate.require("write", rel)
        snap = self.snaps.snapshot(p, "file") if p.exists() else None
        atomic_write(p, content.encode("utf-8"))
        digest = sha256_file(p)
        self.log.add("write", path=rel, sha256=digest, backup=bool(snap))
        return {"path": str(p), "sha256": digest, "backup": str(snap) if snap else None}

    def edit(self, rel: str, old: str, new: str) -> dict:
        text = self.read(rel, 2_000_000)
        n = text.count(old) if old else 0
        if n != 1:
            raise ValueError("old text must occur exactly once (found %d)" % n)
        p = safe_path(self.root, rel)
        self.gate.require("edit", rel)
        snap = self.snaps.snapshot(p, "file")
        atomic_write(p, text.replace(old, new, 1).encode("utf-8"))
        digest = sha256_file(p)
        self.log.add("edit", path=rel, sha256=digest)
        return {"path": str(p), "sha256": digest, "backup": str(snap)}

    def delete(self, rel: str) -> dict:
        p = safe_path(self.root, rel)
        if not p.is_file():
            raise ValueError("only regular files can be deleted")
        self.gate.require("delete", rel)
        snap = self.snaps.snapshot(p, "file")
        p.unlink()
        self.log.add("delete", path=rel, backup=True)
        return {"deleted": str(p), "backup": str(snap)}

    def restore(self, rel: str) -> dict:
        p = safe_path(self.root, rel)
        snap = self.snaps.latest(source=p)
        if snap is None:
            raise ValueError("no snapshot exists for " + rel)
        self.gate.require("rollback_restore", rel)
        self.snaps.restore(snap, p)
        self.log.add("restore", path=rel, snapshot=snap.name)
        return {"restored": str(p), "from": snap.name}

    def clean(self, apply: bool = False, min_age: int = 3600) -> dict:
        """Report regenerable junk (pycache, pyc, stale temp files) and duplicate files; delete junk only on approval."""
        junk, dup_by_size, now = [], {}, time.time()
        for d, dirs, files in os.walk(self.root):
            dirs[:] = [x for x in dirs if x.lower() not in {".git", "node_modules", "secrets"}]
            for x in list(dirs):
                if x == "__pycache__":
                    junk.append(Path(d, x))
                    dirs.remove(x)
            for f in files:
                p = Path(d, f)
                if p.is_symlink():
                    continue
                low = f.lower()
                try:
                    st = p.stat()
                except OSError:
                    continue
                if low.endswith(".pyc") or low in JUNK_FILES or (f.startswith(TMP_PREFIX) and now - st.st_mtime > min_age):
                    junk.append(p)
                elif 0 < st.st_size <= 50_000_000:
                    dup_by_size.setdefault(st.st_size, []).append(p)
        groups = {}
        for paths in (v for v in dup_by_size.values() if len(v) > 1):
            for p in paths:
                groups.setdefault(sha256_file(p), []).append(str(p))
        dups = [v for v in groups.values() if len(v) > 1][:50]
        size = sum(sum(q.stat().st_size for q in p.rglob("*") if q.is_file()) if p.is_dir() else p.stat().st_size for p in junk)
        rep = {"junk_items": len(junk), "junk_bytes": size, "junk": [str(p) for p in junk[:200]],
               "duplicate_groups": dups, "applied": False,
               "note": "Duplicates are only reported, never deleted automatically."}
        if apply and junk:
            self.gate.require("clean", "%d junk items, %d bytes under %s" % (len(junk), size, self.root))
            for p in junk:
                shutil.rmtree(p) if p.is_dir() else p.unlink()
            rep["applied"] = True
            self.log.add("clean", items=len(junk), bytes=size)
        return rep

    def run(self, argv: List[str], timeout: int = 60) -> dict:
        """Run one program (no shell) in the workspace after approval; output is capped."""
        if not argv:
            raise ValueError("command is required")
        exe = shutil.which(argv[0])
        if not exe:
            raise ValueError("executable not found on PATH: " + argv[0])
        self.gate.require("exec_command", " ".join(argv))
        try:
            r = subprocess.run([exe] + argv[1:], cwd=str(self.root), capture_output=True, timeout=timeout)
        except subprocess.TimeoutExpired as exc:
            raise TimeoutError("command exceeded %d seconds" % timeout) from exc
        self.log.add("exec", program=Path(exe).name, returncode=r.returncode)
        cut = lambda b: b[:OUTPUT_CAP].decode("utf-8", "replace")
        return {"argv": argv, "returncode": r.returncode, "stdout": cut(r.stdout), "stderr": cut(r.stderr),
                "truncated": len(r.stdout) > OUTPUT_CAP or len(r.stderr) > OUTPUT_CAP}


# ------------------------------------------------- stages 19 / 20: decomposition and task store
def decompose(text: str) -> List[str]:
    parts = []
    for line in text.splitlines():
        line = re.sub(r"^\s*(\d+[.)]|[-*])\s*", "", line).strip()
        parts += [p.strip() for p in line.split(";") if p.strip()]
    return parts


class TaskStore:
    STATUSES = {"open", "in_progress", "done", "blocked"}
    PRIORITIES = {"low", "normal", "high", "urgent"}

    def __init__(self, path):
        self.path = Path(path)

    def _load(self) -> dict:
        if not self.path.exists():
            return {}
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
        except ValueError as exc:
            raise ValueError("task store is corrupted: %s" % self.path) from exc
        if not isinstance(data, dict):
            raise ValueError("task store has invalid structure")
        return data

    def _save(self, data: dict) -> None:
        atomic_write(self.path, jdump(data).encode("ascii"))

    def list(self) -> List[dict]:
        return sorted(self._load().values(), key=lambda x: x["created"])

    def get(self, tid: str) -> dict:
        return self._load()[tid]

    def add(self, title: str, priority: str = "normal") -> dict:
        title = title.strip()
        if not title or len(title) > 1000:
            raise ValueError("task title must contain 1..1000 characters")
        if priority not in self.PRIORITIES:
            raise ValueError("invalid priority")
        data, now = self._load(), utc_stamp()
        item = {"id": secrets.token_hex(6), "title": title, "status": "open", "priority": priority,
                "created": now, "updated": now}
        data[item["id"]] = item
        self._save(data)
        return item

    def update(self, tid: str, status: str) -> dict:
        if status not in self.STATUSES:
            raise ValueError("invalid task status")
        data = self._load()
        data[tid]["status"] = status
        data[tid]["updated"] = utc_stamp()
        self._save(data)
        return data[tid]


# ------------------------------------------------- experience memory (lessons learned)
class Lessons(JsonlLog):
    def __init__(self, state):
        super().__init__(Path(state) / "lessons.jsonl")

    def record(self, kind: str, text: str) -> None:
        if kind not in ("error", "experience") or not text.strip():
            raise ValueError("kind must be error|experience and text must not be empty")
        self.add("lesson", kind=kind, text=text.strip()[:1000])

    def find(self, keyword: str = "") -> List[dict]:
        k = keyword.lower()
        return [r for r in self.entries("lesson") if k in r.get("text", "").lower()]


# ------------------------------------------------- local model (llama.cpp server on loopback, no credentials)
KNOWN_MODELS = {"Qwen3-1.7B-Q4_K_M.gguf": (1282439264, "d2387ca2dbfee2ffabce7120d3770dadca0b293052bc2f0e138fdc940d9bc7b5")}


def model_files(root=ROOT) -> List[Path]:
    return sorted(Path(root, "models").glob("*.gguf"))


def verify_model(path) -> dict:
    path = Path(path)
    if not path.is_file():
        return {"verified": False, "reason": "model file missing"}
    actual, size = sha256_file(path), path.stat().st_size
    if path.name not in KNOWN_MODELS:
        return {"verified": False, "reason": "no pinned digest for this file; record the sha256 if you trust it",
                "bytes": size, "sha256": actual}
    want_bytes, want_sha = KNOWN_MODELS[path.name]
    return {"verified": actual == want_sha and size == want_bytes, "bytes": size, "sha256": actual, "expected_sha256": want_sha}


class LocalModel:
    def __init__(self, model_path=None, port: int = DEFAULT_PORT):
        self.port = port
        self.base_url = "http://127.0.0.1:%d" % port
        self.model_path = Path(model_path) if model_path else None
        self.process: Optional[subprocess.Popen] = None

    def _request(self, path: str, body: Optional[dict] = None, timeout: int = 5) -> dict:
        data = None if body is None else json.dumps(body).encode("utf-8")
        headers = {} if data is None else {"Content-Type": "application/json"}
        with urlopen(Request(self.base_url + path, data=data, headers=headers), timeout=timeout) as r:
            return json.loads(r.read(4 * 1024 * 1024))

    def health(self) -> bool:
        try:
            self._request("/health", timeout=2)
            return True
        except (OSError, ValueError):
            return False

    def _cmd(self) -> List[str]:
        exe = server_binary()
        if not exe:
            raise RuntimeError("llama-server not found in runtime/*/ or on PATH")
        if not self.model_path or not self.model_path.is_file():
            raise RuntimeError("model file is missing: %s" % self.model_path)
        return [str(exe), "-m", str(self.model_path), "--host", "127.0.0.1", "--port", str(self.port),
                "--ctx-size", "8192", "--threads", str(min(os.cpu_count() or 4, 8)), "--no-webui"]

    def start(self, wait_seconds: int = 180, reuse: bool = True) -> None:
        if self.health():
            if not reuse:
                raise RuntimeError("port %d is already served by another process" % self.port)
            print("note: reusing the server already running on port %d (its model is not verified)" % self.port, file=sys.stderr)
            return
        cmd = self._cmd()
        flags = getattr(subprocess, "CREATE_NO_WINDOW", 0) if os.name == "nt" else 0
        self.process = subprocess.Popen(cmd, cwd=str(Path(cmd[0]).parent), stdout=subprocess.DEVNULL,
                                        stderr=subprocess.DEVNULL, creationflags=flags)
        atexit.register(self.stop)
        deadline = time.monotonic() + wait_seconds
        while time.monotonic() < deadline:
            if self.process.poll() is not None:
                code = self.process.returncode
                self.stop()
                raise RuntimeError("llama-server exited with code %s (its output is suppressed to avoid logging user data)" % code)
            if self.health():
                return
            time.sleep(0.2)
        self.stop()
        raise TimeoutError("llama-server did not become healthy within %d seconds" % wait_seconds)

    def chat(self, messages: List[dict], max_tokens: int = 512, timeout: int = 300) -> str:
        if not messages or not 1 <= max_tokens <= 4096:
            raise ValueError("messages and max_tokens (1..4096) are required")
        if any(not isinstance(m, dict) or m.get("role") not in {"system", "user", "assistant"}
               or not isinstance(m.get("content"), str) for m in messages):
            raise ValueError("invalid chat message structure")
        if not self.health():
            raise RuntimeError("local model server is not running")
        payload = {"model": self.model_path.stem if self.model_path else "local", "messages": messages,
                   "temperature": 0.2, "max_tokens": max_tokens, "stream": False}
        result = self._request("/v1/chat/completions", payload, timeout=timeout)
        try:
            return result["choices"][0]["message"]["content"].strip()
        except (KeyError, IndexError, TypeError, AttributeError) as exc:
            raise RuntimeError("local model returned an unexpected response") from exc

    def stop(self) -> None:
        if self.process is not None and self.process.poll() is None:
            self.process.terminate()
            try:
                self.process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                self.process.kill()
                self.process.wait(timeout=5)
        self.process = None


# ------------------------------------------------- stages 17 / 18: adapters, router, comparison
class ModelAdapter:
    def __init__(self, name: str, tags: Tuple[str, ...] = ()):
        self.name, self.tags = name, tuple(tags)

    def call(self, prompt: str) -> str:
        raise NotImplementedError


class FunctionAdapter(ModelAdapter):
    def __init__(self, name, fn, tags=()):
        super().__init__(name, tags)
        self.fn = fn

    def call(self, prompt):
        return self.fn(prompt)


class CommandAdapter(ModelAdapter):
    """Calls a local CLI: prompt on stdin, answer on stdout."""

    def __init__(self, name, argv: List[str], tags=(), timeout: int = 120):
        super().__init__(name, tags)
        self.argv, self.timeout = list(argv), timeout

    def call(self, prompt):
        r = subprocess.run(self.argv, input=prompt, capture_output=True, text=True, timeout=self.timeout)
        if r.returncode != 0:
            raise RuntimeError("exit %d" % r.returncode)
        return r.stdout


class ServerAdapter(ModelAdapter):
    """One GGUF file served on demand by llama-server (started for the call, stopped after)."""
    model_cls = LocalModel

    def __init__(self, path, tags=("chat", "plan"), port: int = DEFAULT_PORT, reuse: bool = True):
        super().__init__(Path(path).stem, tags)
        self.path, self.port, self.reuse = Path(path), port, reuse

    def call(self, prompt, max_tokens: int = 768):
        model = self.model_cls(self.path, self.port)
        model.start(reuse=self.reuse)
        try:
            return model.chat([{"role": "system", "content": SYSTEM_PROMPT}, {"role": "user", "content": prompt}], max_tokens)
        finally:
            model.stop()


class Router:
    def __init__(self):
        self.adapters: Dict[str, ModelAdapter] = {}

    def register(self, adapter: ModelAdapter) -> None:
        if adapter.name in self.adapters:
            raise KeyError("duplicate adapter " + adapter.name)
        self.adapters[adapter.name] = adapter

    def route(self, kind: str) -> ModelAdapter:
        matches = sorted((a for a in self.adapters.values() if kind in a.tags), key=lambda a: a.name)
        if not matches:
            raise LookupError("no adapter for " + kind)
        return matches[0]


def build_router(root=ROOT, port: int = DEFAULT_PORT) -> Router:
    """One adapter per models/*.gguf. Tags are guessed from the file name only (code models get 'code')."""
    router = Router()
    for p in model_files(root):
        router.register(ServerAdapter(p, ("chat", "plan") + (("code",) if "code" in p.name.lower() else ()), port))
    return router


def pick_adapter(router: Router, name: Optional[str], task: str) -> ModelAdapter:
    if name:
        for a in router.adapters.values():
            if name in (a.name, a.name + ".gguf"):
                return a
        raise LookupError("unknown model %r; available: %s" % (name, ", ".join(router.adapters) or "none"))
    if not router.adapters:
        raise RuntimeError("no .gguf model found in %s" % (ROOT / "models"))
    return router.route(task)


def compare_models(adapters: List[ModelAdapter], prompt: str) -> List[dict]:
    out = []
    for a in sorted(adapters, key=lambda x: x.name):
        t0 = time.perf_counter()
        try:
            text, err = a.call(prompt), None
        except Exception as exc:  # isolation is the purpose: one failing model must not stop the comparison
            text, err = "", "%s: %s" % (type(exc).__name__, exc)
        out.append({"name": a.name, "ms": round((time.perf_counter() - t0) * 1000, 3), "chars": len(text),
                    "output_sha256": sha256_bytes(text.encode("utf-8")), "preview": text[:300], "error": err})
    return out


# ------------------------------------------------- stage 23: credential-free research (public metadata APIs)
OFFICIAL_GITHUB_ORGS = {"ggml-org", "QwenLM", "Qwen", "python", "ollama", "NousResearch"}
OFFICIAL_HF_ORGS = {"Qwen", "ggml-org", "meta-llama", "microsoft", "google"}
OFFICIAL_HINTS = {"qwen": [("github", "QwenLM", "Qwen3"), ("hf", "Qwen", "Qwen3"), ("hf", "ggml-org", "Qwen3")],
                  "llama": [("github", "ggml-org", "llama.cpp")], "hermes": [("github", "NousResearch", "hermes")],
                  "ollama": [("github", "ollama", "ollama")]}
STOP_WORDS = {"with", "from", "that", "this", "local", "online", "what", "how", "the", "and", "for", "cpp"}


def source_category(url: str) -> str:
    """Known first-party organisations are official; every other result is a community source."""
    p = urlparse(url)
    parts = p.path.strip("/").split("/")
    if p.hostname == "github.com" and len(parts) >= 2 and parts[0] in OFFICIAL_GITHUB_ORGS:
        return "official"
    if p.hostname == "huggingface.co" and len(parts) >= 2 and parts[0] in OFFICIAL_HF_ORGS:
        return "official"
    return "unofficial"


def _http(url: str, timeout: int, limit: int = 4 * 1024 * 1024) -> bytes:
    with urlopen(Request(url, headers={"User-Agent": "ALLERA-local/1.1", "Accept": "application/json"}), timeout=timeout) as r:
        return r.read(limit)


def _strip(text) -> str:
    return re.sub(r"\s+", " ", re.sub(r"<[^>]*>", " ", text or "")).strip()


def _make(title, url, summary, category, provider, **extra) -> dict:
    return {"title": _strip(title)[:300], "url": url, "summary": _strip(summary)[:700], "category": category,
            "reliability": RELIABILITY[category], "provider": provider,
            "accessed": datetime.datetime.now(datetime.timezone.utc).date().isoformat(), **extra}


def _github(query, timeout, org="", limit=20):
    q = (query + " org:" + org).strip() if org else query
    data = json.loads(_http("https://api.github.com/search/repositories?" + urlencode({"q": q, "per_page": limit, "sort": "stars"}), timeout))
    return [_make(i.get("full_name", ""), i.get("html_url", ""), i.get("description"), source_category("https://github.com/" + i.get("full_name", "")),
                  "github", license=(i.get("license") or {}).get("spdx_id"), stars=i.get("stargazers_count", 0)) for i in data.get("items", [])]


def _huggingface(query, timeout, author="", limit=20):
    params = {"search": query, "limit": limit, "sort": "downloads", **({"author": author} if author else {})}
    data = json.loads(_http("https://huggingface.co/api/models?" + urlencode(params), timeout))
    return [_make(i.get("id", ""), "https://huggingface.co/" + i.get("id", ""),
                  "pipeline=%s library=%s" % (i.get("pipeline_tag", "unknown"), i.get("library_name", "unknown")),
                  source_category("https://huggingface.co/" + i.get("id", "")), "huggingface", downloads=i.get("downloads", 0))
            for i in (data if isinstance(data, list) else [])]


def _crossref(query, timeout):
    items = json.loads(_http("https://api.crossref.org/works?" + urlencode({"query.bibliographic": query, "rows": 20}), timeout)).get("message", {}).get("items", [])
    return [_make((i.get("title") or [""])[0], "https://doi.org/" + i["DOI"], i.get("publisher"), "reliable", "crossref", doi=i["DOI"])
            for i in items if i.get("DOI") and (i.get("title") or [""])[0]]


def _arxiv(query, timeout):
    root = ET.fromstring(_http("https://export.arxiv.org/api/query?search_query=all:%s&start=0&max_results=10" % quote_plus(query), timeout, 2 * 1024 * 1024))
    ns, rows = {"a": "http://www.w3.org/2005/Atom"}, []
    for e in root.findall("a:entry", ns):
        link = next((x.get("href", "") for x in e.findall("a:link", ns) if x.get("rel") == "alternate"), "")
        if e.findtext("a:title", "", ns) and link:
            rows.append(_make(e.findtext("a:title", "", ns), link, e.findtext("a:summary", "", ns), "reliable", "arxiv"))
    return rows


def _stackoverflow(query, timeout):
    data = json.loads(_http("https://api.stackexchange.com/2.3/search/advanced?" + urlencode(
        {"order": "desc", "sort": "relevance", "site": "stackoverflow", "q": query, "pagesize": 20}), timeout))
    return [_make(i.get("title", ""), i.get("link", ""), "score=%s answers=%s" % (i.get("score", 0), i.get("answer_count", 0)),
                  "unofficial", "stackoverflow") for i in data.get("items", [])]


def _hackernews(query, timeout):
    data = json.loads(_http("https://hn.algolia.com/api/v1/search?" + urlencode({"query": query, "tags": "story", "hitsPerPage": 20}), timeout))
    return [_make(i.get("title", ""), i.get("url") or "https://news.ycombinator.com/item?id=" + i.get("objectID", ""),
                  "points=%s comments=%s" % (i.get("points", 0), i.get("num_comments", 0)), "unofficial", "hackernews") for i in data.get("hits", [])]


def default_providers(query: str) -> list:
    out, low = [], query.lower()
    for key, specs in OFFICIAL_HINTS.items():
        for kind, org, q in (specs if key in low else []):
            fn = _github if kind == "github" else _huggingface
            out.append(("%s_%s" % (kind, org), lambda _q, to, f=fn, o=org, qq=q: f(qq, to, o, 10)))
    return out + [("github", lambda q, to: _github(q, to)), ("huggingface", lambda q, to: _huggingface(q, to)),
                  ("crossref", _crossref), ("arxiv", _arxiv), ("stackoverflow", _stackoverflow), ("hackernews", _hackernews)]


def _relevant(item: dict, query: str) -> bool:
    terms = {x.lower() for x in re.findall(r"[\w]+(?:[.-][\w]+)*", query) if x.lower() not in STOP_WORDS and len(x) >= 3}
    text = (item["title"] + " " + item["summary"] + " " + item["url"]).lower()
    return not terms or any(term in text for term in terms)


PROVIDER_ERRORS = (HTTPError, URLError, TimeoutError, OSError, ET.ParseError, ValueError, KeyError, TypeError, AttributeError)


def search(query: str, target: int = 50, timeout: int = 20, providers: Optional[list] = None, pause: float = 0.25) -> dict:
    query = query.strip()
    if not query or len(query) > 500:
        raise ValueError("query must contain 1..500 characters")
    if not 1 <= target <= 50:
        raise ValueError("target must be between 1 and 50")
    providers = default_providers(query) if providers is None else providers
    cq = round(target * 0.4)
    uq = target - cq
    items, seen, errors = [], set(), []
    credible = lambda rows: sum(x["category"] in ("official", "reliable") for x in rows)
    for name, fn in providers:
        try:
            for it in fn(query, timeout):
                if it["url"].startswith("https://") and it["url"] not in seen and _relevant(it, query):
                    seen.add(it["url"])
                    items.append(it)
        except PROVIDER_ERRORS as exc:  # a provider failure is recorded in the result, never hidden
            errors.append({"provider": name, "error": type(exc).__name__})
        if credible(items) >= cq and len(items) - credible(items) >= uq:
            break
        time.sleep(pause)
    cred = [x for x in items if x["category"] in ("official", "reliable")]
    unof = [x for x in items if x["category"] == "unofficial"]
    selected = cred[:cq] + unof[:uq]
    chosen = {x["url"] for x in selected}
    selected += [x for x in items if x["url"] not in chosen][:target - len(selected)]
    n_cred = credible(selected)
    return {"query": query, "sources": selected, "errors": errors, "all_providers_failed": bool(errors) and not items,
            "counts": {"official": sum(x["category"] == "official" for x in selected),
                       "reliable": sum(x["category"] == "reliable" for x in selected),
                       "unofficial": len(selected) - n_cred, "target_met": n_cred >= cq and len(selected) - n_cred >= uq},
            "disclosure": "Metadata search only. Review source content before relying on claims; quotas are not proof of accuracy."}


# ------------------------------------------------- stage 26: loopback-only web chat
LOOPBACK_HOSTS = {"127.0.0.1", "::1", "localhost"}
INDEX_HTML = """<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>ALLERA Local</title>
<style>
:root{color-scheme:dark;font:16px system-ui,sans-serif}body{margin:0;background:#0c1722;color:#eef4f8}
main{max-width:820px;min-height:100dvh;margin:auto;display:flex;flex-direction:column;padding:1rem;box-sizing:border-box}
h1{font-size:1.35rem;margin:.5rem 0}#status{color:#93b5c8;font-size:.85rem}
#messages{flex:1;display:flex;flex-direction:column;gap:.8rem;padding:1rem 0}
.message{white-space:pre-wrap;overflow-wrap:anywhere;padding:.85rem 1rem;border-radius:14px;background:#142638}
.user{background:#173d4c;align-self:flex-end;max-width:92%}
form{position:sticky;bottom:0;display:flex;gap:.5rem;background:#0c1722;padding:.75rem 0}
textarea{flex:1;min-height:3.2rem;max-height:10rem;resize:vertical;border-radius:12px;border:1px solid #476274;background:#101f2b;color:inherit;padding:.75rem;font:inherit}
button{border:0;border-radius:12px;padding:0 1.2rem;background:#3aa3a3;color:#051718;font-weight:700}button:disabled{opacity:.5}
</style></head><body><main><h1>ALLERA Local</h1>
<div id="status">The model runs on this device. No cloud API is used.</div>
<section id="messages" aria-live="polite"></section>
<form id="form"><textarea id="message" dir="auto" maxlength="12000" placeholder="Write a message" required></textarea>
<button id="send" type="submit">Send</button></form></main>
<script>
const form=document.querySelector("#form"),input=document.querySelector("#message"),button=document.querySelector("#send"),box=document.querySelector("#messages");
function add(role,text){const n=document.createElement("div");n.className="message "+role;n.dir="auto";n.textContent=text;box.appendChild(n);n.scrollIntoView({behavior:"smooth",block:"end"});return n}
form.addEventListener("submit",async e=>{e.preventDefault();const text=input.value.trim();if(!text)return;add("user",text);input.value="";button.disabled=true;
const pending=add("assistant","...");try{const r=await fetch("/chat",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({message:text})});
const d=await r.json();if(!r.ok)throw new Error(d.error||"Local request failed");pending.textContent=d.reply}catch(err){pending.textContent="Error: "+err.message}finally{button.disabled=false;input.focus()}});
</script></body></html>
"""


def origin_allowed(origin: Optional[str], host: str, port: int) -> bool:
    if origin is None:
        return True
    allowed = {"http://%s:%d" % ("[::1]" if host == "::1" else host, port)}
    if host == "127.0.0.1":
        allowed.add("http://localhost:%d" % port)
    return origin in allowed


def make_handler(model):
    """HTTP handler serving the chat page and /chat; `model` needs a chat(messages, max_tokens) method."""

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args) -> None:
            return

        def _send(self, status: int, body: bytes, ctype: str) -> None:
            self.send_response(status)
            for k, v in (("Content-Type", ctype), ("Content-Length", str(len(body))), ("X-Content-Type-Options", "nosniff"),
                         ("X-Frame-Options", "DENY"), ("Referrer-Policy", "no-referrer"), ("Cache-Control", "no-store")):
                self.send_header(k, v)
            self.end_headers()
            self.wfile.write(body)

        def _deny(self, post: bool) -> Optional[str]:
            host, port = self.server.bind_host, self.server.server_address[1]
            if not ipaddress.ip_address(self.client_address[0]).is_loopback:
                return "loopback access only"
            if (self.headers.get("Host") or "").lower() not in {"127.0.0.1:%d" % port, "localhost:%d" % port, "[::1]:%d" % port}:
                return "unexpected Host header"
            if post and (not origin_allowed(self.headers.get("Origin"), host, port)
                         or self.headers.get("Sec-Fetch-Site") not in (None, "same-origin", "none")):
                return "same-origin requests only"
            return None

        def do_GET(self) -> None:
            why = self._deny(False)
            if why:
                self._send(403, why.encode(), "text/plain; charset=utf-8")
            elif self.path not in {"/", "/index.html"}:
                self._send(404, b"not found", "text/plain; charset=utf-8")
            else:
                self._send(200, INDEX_HTML.encode("utf-8"), "text/html; charset=utf-8")

        def do_POST(self) -> None:
            why = self._deny(True)
            if why:
                return self._send(403, why.encode(), "text/plain; charset=utf-8")
            if self.path != "/chat":
                return self._send(404, b"not found", "text/plain; charset=utf-8")
            try:
                size = int(self.headers.get("Content-Length", "0"))
                if not 1 <= size <= 32768:
                    raise ValueError("request size is out of range")
                text = json.loads(self.rfile.read(size)).get("message")
                if not isinstance(text, str) or not text.strip() or len(text) > 12000:
                    raise ValueError("message is empty or too large")
                reply = model.chat([{"role": "system", "content": SYSTEM_PROMPT}, {"role": "user", "content": text}], max_tokens=768)
                self._send(200, json.dumps({"reply": reply}, ensure_ascii=True).encode("ascii"), "application/json; charset=utf-8")
            except (ValueError, AttributeError) as exc:  # includes JSON decode errors and non-object bodies
                self._send(400, json.dumps({"error": str(exc)}).encode("ascii", "replace"), "application/json")
            except (RuntimeError, OSError, TimeoutError) as exc:
                self._send(502, json.dumps({"error": type(exc).__name__}).encode("ascii"), "application/json")

    return Handler


def make_server(model, host: str = "127.0.0.1", port: int = 8765) -> ThreadingHTTPServer:
    if host not in LOOPBACK_HOSTS:
        raise ValueError("web UI must bind to loopback")

    class Server(ThreadingHTTPServer):
        address_family = socket.AF_INET6 if ":" in host else socket.AF_INET

    srv = Server((host, port), make_handler(model))
    srv.bind_host = host
    return srv


def serve_web(model, host: str = "127.0.0.1", port: int = 8765) -> None:
    srv = make_server(model, host, port)
    try:
        print("ALLERA local web UI: http://%s:%d  (Ctrl+C to stop)" % ("[::1]" if host == "::1" else host, srv.server_address[1]))
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv.server_close()


# ------------------------------------------------- stage 21 / 28: code hygiene and verified self-update
def find_risky_constructs(src: str) -> List[str]:
    risks = []
    for node in ast.walk(ast.parse(src)):
        if isinstance(node, ast.Call):
            f = node.func
            if isinstance(f, ast.Name) and f.id in ("eval", "exec"):
                risks.append("%s() at line %d" % (f.id, node.lineno))
            if isinstance(f, ast.Attribute) and f.attr == "system" and isinstance(f.value, ast.Name) and f.value.id == "os":
                risks.append("os.system at line %d" % node.lineno)
            risks += ["shell=True at line %d" % node.lineno for kw in node.keywords
                      if kw.arg == "shell" and isinstance(kw.value, ast.Constant) and kw.value.value is True]
        if isinstance(node, ast.ExceptHandler) and node.type is None:
            risks.append("bare except at line %d" % node.lineno)
    return risks


def verify_static(candidate) -> List[str]:
    """Static checks only: nothing from the candidate is executed."""
    try:
        src = Path(candidate).read_text(encoding="utf-8")
        ast.parse(src)
    except (SyntaxError, UnicodeDecodeError, OSError) as exc:
        return ["unreadable or invalid python: %s" % type(exc).__name__]
    errors = ["Arabic characters in source"] if has_arabic(src) else []
    errors += ["risky construct: " + r for r in find_risky_constructs(src)]
    return errors + ["secret finding: %s line %d" % (f["kind"], f["line"]) for f in scan_text(src, include_email=False)]


def selftest_errors(script) -> List[str]:
    """Run `selftest --repeat 1` of a script in a throwaway directory with the recursion guard set."""
    with tempfile.TemporaryDirectory(prefix="allera_cand_") as cwd:
        try:
            r = subprocess.run([sys.executable, str(script), "selftest", "--repeat", "1"], cwd=cwd,
                               env=dict(os.environ, **{GUARD: "1"}), capture_output=True, text=True, timeout=600)
        except subprocess.TimeoutExpired:
            return ["selftest timed out"]
    if r.returncode != 0:
        return ["selftest failed (exit %d)" % r.returncode]
    return [] if "lab verdict: PASS" in r.stdout else ["selftest did not report a PASS verdict (not an ALLERA script?)"]


def apply_update(current, candidate, snaps: SnapshotStore, gate: ApprovalGate) -> Tuple[bool, List[str]]:
    """static checks -> approval -> candidate selftest -> snapshot -> swap -> post-check -> auto rollback."""
    current, candidate = Path(current).resolve(), Path(candidate).resolve()
    if current == candidate:
        return False, ["candidate must differ from the running script"]
    errs = verify_static(candidate)
    if errs:
        return False, errs
    if not gate.request("self_update", "replace %s with %s" % (current, candidate)):
        return False, ["approval not granted"]
    errs = selftest_errors(candidate)
    if errs:
        return False, ["candidate " + e for e in errs]
    snap = snaps.snapshot(current, "selfupdate")
    atomic_write(current, candidate.read_bytes())
    if selftest_errors(current):
        snaps.restore(snap, current)
        return False, ["post-update verification failed; automatically rolled back"]
    return True, []


def clone_script(dest, gate: ApprovalGate) -> dict:
    dest = Path(dest).resolve()
    errs = verify_static(SCRIPT)
    if errs:
        raise ValueError("; ".join(errs))
    if dest.exists():
        gate.require("clone_overwrite", str(dest))
    atomic_write(dest, SCRIPT.read_bytes())
    if sha256_file(dest) != sha256_file(SCRIPT):
        raise RuntimeError("clone verification failed")
    return {"clone": str(dest), "sha256": sha256_file(dest)}


# ------------------------------------------------- stage 29: capability matrix (single source of truth)
CAP_MODES = ("local", "hybrid", "external", "unresolved")
CAP_STATUS = ("implemented", "implemented_with_limits", "partial", "not_implemented", "not_claimed")
LOCAL_OK = {"python", "filesystem"}
CAPABILITIES = [
    {"name": "stage_engine", "mode": "local", "requires": ["python"], "status": "implemented", "note": "30-stage registry, evaluator, selftest gate"},
    {"name": "approval_gate", "mode": "local", "requires": ["python"], "status": "implemented", "note": "deny by default; exact 'yes'"},
    {"name": "snapshot_rollback", "mode": "local", "requires": ["python", "filesystem"], "status": "implemented", "note": "hash-verified snapshots; rollback command"},
    {"name": "workspace_files", "mode": "local", "requires": ["python", "filesystem"], "status": "implemented", "note": "read/write/edit/delete/restore with approval, snapshots, protected paths"},
    {"name": "cleanup", "mode": "local", "requires": ["python", "filesystem"], "status": "implemented_with_limits", "note": "manual; removes regenerable junk only; duplicates reported, never deleted; no automatic trigger"},
    {"name": "command_execution", "mode": "local", "requires": ["python", "filesystem"], "status": "implemented_with_limits", "note": "one program per call, no shell, approval, timeout; not an unrestricted OS controller"},
    {"name": "task_management", "mode": "local", "requires": ["python", "filesystem"], "status": "implemented", "note": "atomic JSON task store; plan --save stores model steps as tasks"},
    {"name": "experience_memory", "mode": "local", "requires": ["python", "filesystem"], "status": "implemented", "note": "lessons log (errors and experiences); failures recorded automatically"},
    {"name": "code_hygiene", "mode": "local", "requires": ["python", "filesystem"], "status": "implemented_with_limits", "note": "lint, secrets scan, AST risk scan cover selected patterns only"},
    {"name": "self_update_and_clone", "mode": "local", "requires": ["python", "filesystem"], "status": "implemented_with_limits", "note": "this one script only; owner approval; no unattended rebuild"},
    {"name": "local_model_chat", "mode": "hybrid", "requires": ["python", "local_model_runtime"], "status": "implemented_with_limits", "note": "needs llama-server and a GGUF in models/; selftest uses a stub server, not a real model"},
    {"name": "model_selection_and_comparison", "mode": "hybrid", "requires": ["python", "local_model_runtime"], "status": "implemented_with_limits", "note": "choose or compare GGUF files; tags guessed from names; needs 2+ models; no weight merging"},
    {"name": "web_ui", "mode": "local", "requires": ["python"], "status": "implemented", "note": "loopback only, origin and host checks"},
    {"name": "research", "mode": "external", "requires": ["internet", "search_provider"], "status": "implemented_with_limits", "note": "public metadata APIs without keys; not a crawl or fact check; selftest covers logic only"},
    {"name": "hermes_integration", "mode": "unresolved", "requires": ["product_identification"], "status": "partial", "note": "serve exposes the llama-server endpoint; product and version unidentified, so unverified"},
    {"name": "android_support", "mode": "external", "requires": ["android_toolchain"], "status": "not_implemented", "note": "detection only"},
    {"name": "quantum_or_seventh_generation_engine", "mode": "unresolved", "requires": ["definition"], "status": "not_implemented", "note": "no engineering definition or hardware"},
    {"name": "model_training", "mode": "unresolved", "requires": ["training_stack"], "status": "not_implemented", "note": "task and lesson storage is not weight training"},
    {"name": "zero_errors_or_years_of_experience", "mode": "unresolved", "requires": [], "status": "not_claimed", "note": "not measurable capabilities"},
]


def validate_capabilities(caps: List[dict]) -> List[str]:
    e, names = [], set()
    for c in caps:
        if c["name"] in names:
            e.append("duplicate " + c["name"])
        names.add(c["name"])
        if c["mode"] not in CAP_MODES:
            e.append("%s: invalid mode" % c["name"])
        if c.get("status", "implemented") not in CAP_STATUS:
            e.append("%s: invalid status" % c["name"])
        if c["mode"] == "local" and set(c["requires"]) - LOCAL_OK:
            e.append("%s: marked local but has external dependency" % c["name"])
    return e


# ------------------------------------------------- stage 30: audit
def build_audit(results: Dict[int, dict]) -> dict:
    entries, counts = [], {}
    for sid in range(1, 30):
        r = results.get(sid, {"status": "NOT_RUN", "evidence": "stage was not executed"})
        counts[r["status"]] = counts.get(r["status"], 0) + 1
        entries.append({"stage": sid, "status": r["status"], "reason": r.get("evidence", "")})
    return {"verdict": "COMPLETE" if counts.get("COMPLETE", 0) == 29 else "PARTIAL", "counts": counts, "entries": entries}


# ================================================================ stage checks (each returns (ok, evidence))
def _tmp():
    return tempfile.TemporaryDirectory(prefix="allera_lab_")


def _raises(exc, fn, *a, **k) -> bool:
    try:
        fn(*a, **k)
    except exc:
        return True
    return False


def _free_port() -> int:
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    return port


STUB_SERVER = '''import json, sys
from http.server import BaseHTTPRequestHandler, HTTPServer
port = int(sys.argv[sys.argv.index("--port") + 1])
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def _j(self, o):
        b = json.dumps(o).encode(); self.send_response(200); self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_GET(self): self._j({"status": "ok"})
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        self._j({"choices": [{"message": {"content": "stub:" + body["messages"][-1]["content"]}}]})
HTTPServer(("127.0.0.1", port), H).serve_forever()
'''


def _stub_model_class(stub_path):
    class StubModel(LocalModel):
        def _cmd(self):
            return [sys.executable, str(stub_path), "--port", str(self.port)]
    return StubModel


def c01(ctx):
    """Roadmap registry: 30 unique stages, forward-only dependencies, each with acceptance text."""
    assert len(STAGES) == 30 and [s.sid for s in STAGES] == list(range(1, 31))
    assert len({s.name for s in STAGES}) == 30
    for s in STAGES:
        assert s.acceptance.strip() and s.goal.strip() and all(d < s.sid for d in s.deps)
    return True, "30 stages, acyclic dependencies"


def c02(ctx):
    """Task protocol: required fields, splitting of large tasks, plan explained before impactful change."""
    assert TaskSpec("g", "s", ["c"], "done", ["stop"], steps=["a", "b"], large=True).validate() == []
    assert TaskSpec("", "s", [], "d", []).validate()
    assert TaskSpec("g", "s", [], "d", ["x"], steps=["a"], large=True).validate()
    assert TaskSpec("g", "s", [], "d", ["x"], impactful=True).validate()
    return True, "valid spec accepted; 3 invalid specs rejected"


def c03(ctx):
    """Approval gate: deny by default; only exact 'yes' approves; silence and 'y' never do."""
    assert ApprovalGate(None).request("publish") is False and ApprovalGate(None).request("unknown_action") is False
    for ans in ("", "y", "No"):
        assert ApprovalGate(lambda a, d, v=ans: v).request("spend") is False
    g = ApprovalGate(lambda a, d: " YES ")
    assert g.request("permanent_delete") is True and g.request("read") is True and len(g.audit) == 2
    assert _raises(PermissionError, ApprovalGate(None).require, "write")
    return True, "gate cases pass, including require()"


def c04(ctx):
    """Snapshot and rollback: restore reproduces the exact bytes; corrupted snapshot is refused."""
    with _tmp() as d:
        f = Path(d) / "x.txt"
        f.write_text("v1", encoding="utf-8")
        s = SnapshotStore(Path(d) / "s")
        snap = s.snapshot(f, "x")
        f.write_text("v2", encoding="utf-8")
        s.restore(snap, f)
        assert f.read_text(encoding="utf-8") == "v1" and s.latest("x") == snap and s.latest(source=f) == snap and s.latest("other") is None
        snap.write_text("tampered", encoding="utf-8")
        assert _raises(ValueError, s.restore, snap, f)
    return True, "restore exact; lookup by label and source; tamper detected"


def c05(ctx):
    """Secrets/PII scanner detects keys, tokens, emails, Luhn-valid cards and redacts without leaking."""
    aws, mail, card = "AKIA" + "IOSFODNN7EXAMPLE", "owner" + "@" + "example.com", "4539 1488 " + "0343 6467"
    pw = "pass" + 'word = "' + "hunter2hunter2" + '"'
    text = "\n".join([aws, mail, card, pw, "order 1234 5678 9012 3456"])
    assert {"aws_access_key", "email", "card_number", "generic_secret"} <= {f["kind"] for f in scan_text(text)}
    red = redact(text)
    assert aws not in red and mail not in red and "hunter2hunter2" not in red and "4539" not in red and "1234 5678 9012 3456" in red
    assert scan_text("plain text only") == []
    with _tmp() as d:
        deep = Path(d) / "res" / "proj"
        deep.mkdir(parents=True)
        (deep / "a.txt").write_text(pw, encoding="utf-8")
        (deep / "bin.dat").write_bytes(b"\xff\xfe\x00")
        found, skipped = scan_tree(deep)
        assert len(found) == 1 and skipped == 1, (found, skipped)
    return True, "4 kinds detected, redaction leak-free, parent dir named 'res' no longer hides findings, unreadable files counted"


def c06(ctx):
    """Arabic-free source rule: detects Arabic in text and names; this script is pure ASCII and vendor-reference free."""
    arabic = "".join(chr(c) for c in (0x0627, 0x0644, 0x0639))
    assert lint_text("x = 1\ny = '%s'" % arabic) == [2] and lint_text("x = 1") == []
    with _tmp() as d:
        (Path(d) / "ok.py").write_text("x = 1\n", encoding="utf-8")
        (Path(d) / ("bad_" + arabic + ".py")).write_text("x = 1\n", encoding="utf-8")
        (Path(d) / "res").mkdir()
        (Path(d) / "res" / "s.py").write_text("x = '%s'\n" % arabic, encoding="utf-8")
        found = lint_tree(d)
        assert len(found) == 1 and found[0]["why"] == "file name"
    data = SCRIPT.read_bytes()
    assert data.isascii() and ("co" + "dex").encode() not in data.lower()
    return True, "detection, resource-dir exemption, self ASCII purity, no vendor reference"


def c07(ctx):
    """Claim-boundary guard flags quantum/generation/superiority/experience/zero-error claims."""
    for s in ("uses a quantum engine", "a 7th generation assistant", "beats Google at coding",
              "has 15 years of experience", "guarantees zero errors", "100% accurate"):
        assert check_claims(s), s
    assert check_claims("\u0627\u0644\u062c\u064a\u0644 \u0627\u0644\u0633\u0627\u0628\u0639")
    assert check_claims("quantum engine [evidence: bench-12]")[0]["status"] == "evidence_attached_needs_review"
    assert check_claims("a local task planner") == []
    return True, "7 claim classes flagged; benign text clean"


def c08(ctx):
    """Source registry: validates fields/dates/HTTPS URLs, enforces 20+30 coverage disclosure, rejects inflated trust."""
    def mk(n, cat, rel):
        return [{"title": "t%d" % i, "url": "https://example.org/%s/%d" % (cat, i), "category": cat,
                 "accessed": "2026-11-19", "reliability": rel} for i in range(n)]
    errs, rep = validate_sources(mk(20, "official", 5) + mk(30, "unofficial", 2))
    assert errs == [] and rep["meets_20_30"] and rep["disclosure"] == ""
    assert validate_sources({"sources": mk(20, "official", 5) + mk(30, "unofficial", 2)})[1]["meets_20_30"]
    assert not validate_sources(mk(19, "reliable", 4) + mk(30, "unofficial", 2))[1]["meets_20_30"]
    assert validate_sources(mk(1, "unofficial", 5))[0] and validate_sources(mk(1, "official", 5) * 2)[0]
    assert validate_sources([dict(mk(1, "official", 5)[0], accessed="19-11-2026")])[0]
    assert validate_sources([dict(mk(1, "official", 5)[0], url="http://example.org/x")])[0]
    assert validate_sources({"unexpected": []})[0] and validate_sources(["x"])[0]
    return True, "coverage, disclosure, inflation, date, HTTPS and shape checks pass (synthetic fixtures)"


def c09(ctx):
    """Fact/inference/assumption tagging: a fact requires evidence."""
    assert validate_statements([Statement("fact", "x", "ref"), Statement("inference", "y"), Statement("assumption", "z")]) == []
    assert validate_statements([Statement("fact", "x")]) and validate_statements([Statement("guess", "x")])
    return True, "tagging rules enforced"


def c10(ctx):
    """Safe logger: secrets and secret-named keys never reach the log file."""
    with _tmp() as d:
        lg = JsonlLog(Path(d) / "l.jsonl")
        key = "AKIA" + "IOSFODNN7EXAMPLE"
        lg.add("evt", note="key " + key, nested={"api_" + "key": "abc"}, **{"pass" + "word": "hunter2" + "hunter2"})
        raw = (Path(d) / "l.jsonl").read_text(encoding="utf-8")
        assert "hunter2" not in raw and key not in raw and "abc" not in raw and len(lg.entries("evt")) == 1
    return True, "log is valid JSON and leak-free"


def c11(ctx):
    """Report template contains the six mandated fields in both languages."""
    for lang in ("ar", "en"):
        r = render_report(lang, "a", "b", "c", "d", "e", "f")
        assert r.count("\n") == 5 and all(t(k, lang) in r for k in
                                          ("lbl_done", "lbl_verification", "lbl_incomplete", "lbl_external", "lbl_rollback", "lbl_next"))
    return True, "6 fields x 2 languages"


def _fake(sid, deps=(), check=None, external="", clar=""):
    return Stage(sid, "f%d" % sid, "g", tuple(deps), "a", check, external, clar)


def _documented(ctx):
    """fake documented check"""
    return True, "ok"


def _undocumented(ctx):
    return True, "ok"


def c12(ctx):
    """Stage evaluator: complete only if acceptance, docs and rollback all hold; handles dependency, external, clarification."""
    r = {}
    assert evaluate_stage(_fake(1, check=_documented), r, ctx)["status"] == "COMPLETE"
    assert evaluate_stage(_fake(1, check=_undocumented), r, ctx)["status"] == "INCOMPLETE"
    assert evaluate_stage(_fake(2, deps=(1,), check=_documented), {1: {"status": "INCOMPLETE"}}, ctx)["status"] == "SKIPPED_DEPENDENCY"
    assert evaluate_stage(_fake(3, external="needs x"), r, ctx)["status"] == "BLOCKED_EXTERNAL"
    assert evaluate_stage(_fake(4, clar="which?"), r, ctx)["status"] == "NEEDS_CLARIFICATION"

    def boom(c):
        """raises"""
        raise RuntimeError("x")
    assert evaluate_stage(_fake(5, check=boom), r, ctx)["status"] == "INCOMPLETE"
    return True, "6 evaluator outcomes verified"


def c13(ctx):
    """License/dependency audit: classifier correctness; this script imports only the standard library."""
    assert classify_license("MIT License") == "permissive" and classify_license("GPL-3.0") == "copyleft"
    assert classify_license("") == "unknown" and classify_license("Apache-2.0") == "permissive"
    third = {m for m in script_imports(SCRIPT.read_text(encoding="utf-8")) if m not in sys.stdlib_module_names}
    assert not third, third
    return True, "stdlib-only; %d installed distributions classified" % len(audit_installed())


def c14(ctx):
    """Platform detection: Windows 10/11 by build number, Linux, Android; unknown inputs are labeled."""
    assert detect_platform("Windows", "10.0.19045", {}) == "windows10" and detect_platform("Windows", "10.0.22631", {}) == "windows11"
    assert detect_platform("Windows", "garbage", {}) == "windows_unknown" and detect_platform("Linux", "", {}) == "linux"
    assert detect_platform("Linux", "", {"ANDROID_ROOT": "/s", "ANDROID_DATA": "/d"}) == "android"
    assert detect_platform("Darwin", "", {}) == "other_darwin"
    return True, "6 detection cases; actual host: " + detect_platform()


def c15(ctx):
    """Resource probe returns CPU count, disk and RAM figures; RAM is None only when the OS call fails."""
    p = probe_resources()
    assert p["cpus"] >= 1 and p["disk_total"] > 0 and (p["mem_bytes"] is None or p["mem_bytes"] > 0)
    return True, "cpus=%d mem=%s" % (p["cpus"], p["mem_bytes"] or "unknown")


def c16(ctx):
    """Local runtime discovery finds PATH and bundled llama-server and never claims verified integration."""
    with _tmp() as d:
        name = "ollama.cmd" if os.name == "nt" else "ollama"
        p = Path(d) / name
        p.write_text("echo", encoding="utf-8")
        p.chmod(0o755)
        r = discover_local_runtimes(d, d)
        assert "ollama" in r["found"] and "llama-cli" not in r["found"] and r["verified_integration"] is False
        bundled = Path(d) / "runtime" / "llama_b1" / ("llama-server.exe" if os.name == "nt" else "llama-server")
        bundled.parent.mkdir(parents=True)
        bundled.write_text("x", encoding="utf-8")
        assert server_binary(d, "") == bundled
    return True, "discovery logic verified; no real model integration claimed"


def c17(ctx):
    """Router picks adapters by task tag deterministically and fails loudly on no match; GGUF files become adapters."""
    r = Router()
    r.register(FunctionAdapter("b_model", lambda p: "b", ("code",)))
    r.register(FunctionAdapter("a_model", lambda p: "a", ("code", "chat")))
    assert r.route("code").name == "a_model" and r.route("chat").name == "a_model"
    assert _raises(LookupError, r.route, "vision") and _raises(KeyError, r.register, FunctionAdapter("a_model", lambda p: "", ()))
    with _tmp() as d:
        (Path(d) / "models").mkdir()
        for n in ("alpha.gguf", "zeta-coder.gguf"):
            (Path(d) / "models" / n).write_bytes(b"x")
        br = build_router(d)
        assert list(br.adapters) == ["alpha", "zeta-coder"] and br.route("code").name == "zeta-coder"
        assert pick_adapter(br, "alpha.gguf", "chat").name == "alpha" and _raises(LookupError, pick_adapter, br, "nope", "chat")
    return True, "routing verified with test adapters and file-based adapters (not real models)"


def c18(ctx):
    """Comparison harness runs all adapters, isolates failures, records latency and hashes, and drives real subprocess servers."""
    def bad(p):
        raise RuntimeError("down")
    cmd = CommandAdapter("cmd", [sys.executable, "-c", "import sys;sys.stdout.write(sys.stdin.read())"])
    by = {x["name"]: x for x in compare_models([FunctionAdapter("ok", lambda p: p.upper()), FunctionAdapter("bad", bad), cmd], "hi")}
    assert by["ok"]["error"] is None and by["ok"]["output_sha256"] == sha256_bytes(b"HI")
    assert by["bad"]["error"].startswith("RuntimeError") and by["cmd"]["output_sha256"] == sha256_bytes(b"hi")
    with _tmp() as d:
        stub = Path(d) / "stub.py"
        stub.write_text(STUB_SERVER, encoding="utf-8")

        class StubAdapter(ServerAdapter):
            model_cls = _stub_model_class(stub)
        ads = [StubAdapter(Path(d) / n, port=_free_port(), reuse=False) for n in ("m1.gguf", "m2.gguf")]
        res = compare_models(ads, "ping")
        assert [x["name"] for x in res] == ["m1", "m2"] and all(x["error"] is None and x["preview"] == "stub:ping" for x in res), res
    return True, "3 adapters + 2 stub llama-server processes; failure isolated (stub is not a real model)"


def c19(ctx):
    """Decomposer splits numbered, bulleted and semicolon-separated work into ordered steps."""
    assert decompose("1. a\n2) b; c\n- d") == ["a", "b", "c", "d"] and decompose("  \n") == []
    return True, "decomposition verified"


def c20(ctx):
    """Task store persists atomically across instances, validates input, and reports corruption."""
    with _tmp() as d:
        p = Path(d) / "t.json"
        task = TaskStore(p).add("title", "high")
        s2 = TaskStore(p)
        assert s2.update(task["id"], "done")["status"] == "done" and TaskStore(p).get(task["id"])["priority"] == "high"
        assert _raises(ValueError, s2.add, "") and _raises(ValueError, s2.add, "x", "weird") and _raises(ValueError, s2.update, task["id"], "bogus")
        assert _raises(KeyError, s2.update, "missing", "done")
        s2.add("\u0645\u0647\u0645\u0629")
        assert any(x["title"] == "\u0645\u0647\u0645\u0629" for x in s2.list())
        p.write_text("{broken", encoding="utf-8")
        assert _raises(ValueError, s2.list)
    return True, "persistence, validation, Arabic round trip, corruption detection"


def c21(ctx):
    """Code hygiene: detects eval/exec/os.system/shell=True/bare except; this script has none and compiles."""
    bad = "eval('1')\nimport os\nos.system('x')\nimport subprocess\nsubprocess.run('x', shell=True)\ntry:\n    pass\nexcept:\n    pass\n"
    assert len(find_risky_constructs(bad)) == 4 and find_risky_constructs(SCRIPT.read_text(encoding="utf-8")) == []
    compile(SCRIPT.read_text(encoding="utf-8"), str(SCRIPT), "exec")
    return True, "4 risk classes detected; self-scan clean; compiles"


def c22(ctx):
    """Change log requires change, reason and verification, and stores them redacted."""
    with _tmp() as d:
        cl = ChangeLog(Path(d) / "c.jsonl")
        cl.record("added x", "needed y", "test z passed")
        assert all(_raises(ValueError, cl.record, *a) for a in (("", "r", "v"), ("c", " ", "v"), ("c", "r", "")))
        assert len(cl.entries("change")) == 1
    return True, "mandatory fields enforced"


def c23(ctx):
    """Research workflow: quota selection, relevance filter, provider-failure reporting and registry compatibility (offline logic only)."""
    def mk(n, cat, tag):
        return [_make("Qwen3 %s %d" % (tag, i), "https://ex.org/%s/%d" % (tag, i), "qwen3", cat, tag) for i in range(n)]

    def boom(q, to):
        raise OSError("down")
    prov = [("o", lambda q, to: mk(12, "official", "o")), ("r", lambda q, to: mk(12, "reliable", "r")), ("u", lambda q, to: mk(40, "unofficial", "u"))]
    out = search("Qwen3", providers=prov, pause=0)
    assert out["counts"]["target_met"] and len(out["sources"]) == 50 and out["counts"]["unofficial"] == 30
    errs, rep = validate_sources(out)
    assert errs == [] and rep["meets_20_30"]
    assert search("Qwen3", 10, providers=prov, pause=0)["counts"]["unofficial"] == 6
    assert search("Qwen3", providers=[("a", boom)], pause=0)["all_providers_failed"]
    assert search("zzzz", providers=[("a", lambda q, to: mk(3, "unofficial", "u"))], pause=0)["sources"] == []
    assert source_category("https://huggingface.co/random-user/m") == "unofficial" and source_category("https://github.com/QwenLM/Qwen3") == "official"
    assert _raises(ValueError, search, "") and _raises(ValueError, search, "q", 51)
    return True, "selection logic verified with synthetic providers; live providers are NOT contacted by selftest (run `research` to test)"


def c26(ctx):
    """Web layer: serves the page, relays chat to a model object, rejects cross-origin, bad Host, oversize and malformed requests."""
    class Chat:
        def chat(self, msgs, max_tokens):
            if msgs[-1]["content"] == "fail":
                raise RuntimeError("down")
            return "reply:" + msgs[-1]["content"]
    srv = make_server(Chat(), "127.0.0.1", 0)
    base = "http://127.0.0.1:%d" % srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()

    def call(path="/", data=None, headers=None):
        try:
            with urlopen(Request(base + path, data=data, headers=headers or {}), timeout=5) as r:
                return r.status, r.read()
        except HTTPError as e:
            return e.code, e.read()
    try:
        J = {"Content-Type": "application/json"}
        assert call()[0] == 200 and b'dir="auto"' in call()[1] and call("/nope")[0] == 404
        s, b = call("/chat", b'{"message":"hi"}', J)
        assert s == 200 and json.loads(b)["reply"] == "reply:hi"
        assert call("/chat", b'{"message":"hi"}', dict(J, Origin="https://evil.example"))[0] == 403
        assert call("/chat", b'{"message":"hi"}', dict(J, Host="evil.example"))[0] == 403
        assert all(call("/chat", x, J)[0] == 400 for x in (b"not json", b"[1]", b'{"message":" "}', b"x" * 40000))
        assert call("/chat", b'{"message":"fail"}', J)[0] == 502
        assert _raises(ValueError, make_server, Chat(), "0.0.0.0", 0)
    finally:
        srv.shutdown()
        srv.server_close()
    return True, "web layer verified against a stub model object (not the real model)"


def c27(ctx):
    """Portable file names: rejects Windows reserved names, illegal characters, trailing dots/spaces."""
    assert all(validate_portable_name(b) for b in ("CON", "nul.txt", "a:b", "a ", "a.", "x" * 300, "a|b"))
    assert all(validate_portable_name(g) == [] for g in ("report.txt", "data_v2.json", "console.log"))
    return True, "10 name cases verified"


def c28(ctx):
    """Verified self-update: static check first, approval before any candidate code runs, backup, atomic swap, auto rollback."""
    if os.environ.get(GUARD):
        raise RuntimeError("skipped by recursion guard")
    with _tmp() as d:
        d = Path(d)
        cur = d / "allera.py"
        shutil.copy2(SCRIPT, cur)
        orig, text = sha256_file(cur), SCRIPT.read_text(encoding="utf-8")
        snaps = SnapshotStore(d / "s")
        yes = lambda: ApprovalGate(lambda a, b: "yes")
        marker = d / "ran.txt"
        evil = d / "evil.py"                       # valid python that would leave a trace if executed
        evil.write_text("open(%r, 'w').write('x')\n" % str(marker), encoding="utf-8")
        for name, body in (("syn.py", "def (:\n"), ("arab.py", text + "\nX = '" + chr(0x0627) + "'\n")):
            (d / name).write_text(body, encoding="utf-8")
            ok, _ = apply_update(cur, d / name, snaps, yes())
            assert not ok and sha256_file(cur) == orig
        ok, _ = apply_update(cur, evil, snaps, ApprovalGate(None))
        assert not ok and not marker.exists() and sha256_file(cur) == orig        # denial: nothing executed
        ok, _ = apply_update(cur, evil, snaps, yes())
        assert not ok and sha256_file(cur) == orig                               # fails candidate selftest, not applied
        assert not apply_update(cur, cur, snaps, yes())[0]
        good = d / "good.py"
        good.write_text(text + "\n# lab marker\n", encoding="utf-8")
        ok, errs = apply_update(cur, good, snaps, yes())
        assert ok and sha256_file(cur) == sha256_file(good), errs
        snaps.restore(snaps.latest("selfupdate"), cur)
        assert sha256_file(cur) == orig
        assert clone_script(d / "copy.py", yes())["sha256"] == sha256_file(SCRIPT)
    return True, "bad candidates rejected, no execution before approval, update applied, rollback exact, clone verified"


def c29(ctx):
    """Capability matrix: no capability may be called local/standalone while it has an external dependency."""
    assert validate_capabilities(CAPABILITIES) == []
    assert validate_capabilities([{"name": "x", "mode": "local", "requires": ["internet"]}])
    assert validate_capabilities([{"name": "x", "mode": "local", "requires": []}] * 2)
    assert validate_capabilities([{"name": "x", "mode": "local", "requires": [], "status": "great"}])
    return True, "%d capabilities declared honestly" % len(CAPABILITIES)


def c30(ctx):
    """Final audit lists every earlier stage and gives a reason for each that is not COMPLETE."""
    a = build_audit(ctx.results)
    assert len(a["entries"]) == 29 and a["verdict"] in ("COMPLETE", "PARTIAL")
    assert all(e["status"] == "COMPLETE" or e["reason"].strip() for e in a["entries"])
    return True, "audit: %s %s" % (a["verdict"], a["counts"])


# ---------------------------------------------------------- stage registry
DEFAULT_ROLLBACK = "Restore the previous script snapshot (rollback command, state/snapshots)."


@dataclass
class Stage:
    sid: int
    name: str
    goal: str
    deps: Tuple[int, ...]
    acceptance: str
    check: Optional[Callable] = None
    external: str = ""
    clarification: str = ""
    rollback: str = DEFAULT_ROLLBACK


def _S(sid, name, goal, deps, acc, check=None, **kw):
    return Stage(sid, name, goal, tuple(deps), acc, check, **kw)


STAGES: List[Stage] = [
    _S(1, "roadmap_registry", "Register the 30 stages with goals, dependencies, acceptance", [], "30 unique stages; forward-only deps", c01),
    _S(2, "task_protocol", "Structured task specification and validation", [1], "invalid specs rejected", c02),
    _S(3, "approval_gate", "Deny-by-default approval for irreversible actions", [2], "silence and 'y' never approve", c03),
    _S(4, "snapshot_rollback", "Verified snapshots and exact restore", [3], "byte-exact restore; tamper detected", c04),
    _S(5, "secrets_scanner", "Detect and redact secrets and PII", [4], "no raw secret in output; no false clean", c05),
    _S(6, "arabic_free_lint", "Enforce Arabic-free source, names and comments", [5], "Arabic detected; script ASCII", c06),
    _S(7, "claim_guard", "Flag unverifiable capability claims", [6], "claim classes flagged", c07),
    _S(8, "source_registry", "Classify sources; 20+30 coverage with disclosure", [7], "coverage and inflation checks", c08),
    _S(9, "epistemic_tags", "Separate fact, inference, assumption", [8], "fact requires evidence", c09),
    _S(10, "safe_logger", "Redacted structured logging", [5], "no leaks in log", c10),
    _S(11, "report_template", "Mandated report fields", [10], "six fields in ar and en", c11),
    _S(12, "stage_evaluator", "Four-condition completion rule", [11], "all evaluator outcomes", c12),
    _S(13, "license_audit", "License classification; stdlib-only runtime", [12], "no third-party imports", c13),
    _S(14, "platform_detect", "Windows 10/11, Linux, Android detection", [12], "6 detection cases", c14),
    _S(15, "resource_probe", "CPU, memory, disk probe", [14], "figures returned", c15),
    _S(16, "local_runtime_discovery", "Find local and bundled model runtimes without claiming integration", [15], "no integration claim", c16),
    _S(17, "model_router", "Deterministic task-to-model routing over GGUF files", [16], "routing and failure cases", c17),
    _S(18, "model_comparison", "Run adapters side by side with failure isolation", [17], "latency and hashes recorded", c18),
    _S(19, "task_decomposer", "Split work into ordered steps", [2], "formats decomposed", c19),
    _S(20, "task_store", "Atomic persistent task store", [19], "persistence verified", c20),
    _S(21, "code_hygiene", "Static risk scan and compile check", [13], "self-scan clean", c21),
    _S(22, "change_log", "Mandatory change, reason, verification record", [10], "fields enforced", c22),
    _S(23, "research_workflow", "Research with 20+30 source selection", [8], "selection logic verified offline", c23),
    _S(24, "hermes_integration", "Integrate the HERMES product", [13], "product and version identified",
       None, clarification=RES["en"]["hermes_stop"]),
    _S(25, "android_support", "Android build target", [14], "builds and runs on a device",
       None, external="Requires Android toolchain and a device/emulator; detection only (stage 14)."),
    _S(26, "web_support", "Loopback web chat", [14], "served and tested against a stub model", c26),
    _S(27, "portable_paths", "Cross-platform safe file names", [14], "10 name cases", c27),
    _S(28, "verified_self_update", "Self-update with backup, verification, auto rollback", [4, 21], "update lab passes", c28),
    _S(29, "capability_matrix", "Honest local/hybrid/external declaration", [16], "no false standalone claims", c29),
    _S(30, "final_audit", "Whole-build audit with reasons", [28, 29], "every non-complete stage explained", c30),
]


def evaluate_stage(stage: Stage, results: Dict[int, dict], ctx) -> dict:
    base = {"sid": stage.sid, "name": stage.name}
    if stage.clarification:
        return {**base, "status": "NEEDS_CLARIFICATION", "evidence": stage.clarification}
    unmet = [d for d in stage.deps if results.get(d, {}).get("status") != "COMPLETE"]
    if unmet:
        return {**base, "status": "SKIPPED_DEPENDENCY", "evidence": "unmet dependencies %s" % unmet}
    if stage.check is None:
        return {**base, "status": "BLOCKED_EXTERNAL", "evidence": stage.external or "no check implemented"}
    try:
        ok, ev = stage.check(ctx)
    except Exception as exc:  # a failing check must become a reported INCOMPLETE stage, never abort the run
        ok, ev = False, "%s: %s" % (type(exc).__name__, exc)
    conds = {"acceptance": bool(ok), "docs": bool((stage.check.__doc__ or "").strip()), "rollback": bool(stage.rollback.strip())}
    return {**base, "status": "COMPLETE" if all(conds.values()) else "INCOMPLETE", "evidence": ev, "conditions": conds}


# ---------------------------------------------------------- laboratory suite
class Ctx:
    def __init__(self, workdir, lang="ar", responder=None):
        self.workdir = Path(workdir)
        self.workdir.mkdir(parents=True, exist_ok=True)
        self.lang = lang
        self.gate = ApprovalGate(responder)
        self.snaps = SnapshotStore(self.workdir / "snapshots")
        self.logger = JsonlLog(self.workdir / "allera.log.jsonl")
        self.results: Dict[int, dict] = {}


class AlleraLab(unittest.TestCase):
    def test_script_is_ascii_and_secret_free(self):
        data = SCRIPT.read_bytes()
        self.assertTrue(data.isascii())
        self.assertEqual(scan_text(data.decode("ascii"), include_email=False), [])

    def test_resources_complete(self):
        self.assertEqual(set(RES["en"]), set(RES["ar"]))
        self.assertTrue(has_arabic("".join(RES["ar"].values())))

    def test_workspace_skills(self):
        with _tmp() as d:
            root, st = Path(d) / "ws", Path(d) / "st"
            root.mkdir()
            yes = ApprovalGate(lambda a, b: "yes")
            ws = Workspace(root, st, yes)
            ws.write("a.txt", "one alpha two alpha")
            self.assertTrue(_raises(PermissionError, Workspace(root, st, ApprovalGate(None)).write, "n.txt", "x"))
            self.assertFalse((root / "n.txt").exists())
            for bad in ("../x", ".env", "secrets/k", "CON.txt"):
                self.assertTrue(_raises(ValueError, ws.write, bad, "x"), bad)
            self.assertTrue(all(_raises(ValueError, ws.edit, "a.txt", o, "Z") for o in ("alpha", "zzz", "")))
            ws.edit("a.txt", "one", "ONE")
            self.assertEqual(ws.read("a.txt"), "ONE alpha two alpha")
            ws.restore("a.txt")
            self.assertEqual(ws.read("a.txt"), "one alpha two alpha")
            ws.delete("a.txt")
            ws.restore("a.txt")
            self.assertEqual(ws.read("a.txt"), "one alpha two alpha")
            (root / "__pycache__").mkdir()
            (root / "__pycache__" / "x.pyc").write_bytes(b"1")
            (root / "d1").write_bytes(b"same")
            (root / "d2").write_bytes(b"same")
            rep = ws.clean()
            self.assertFalse(rep["applied"])
            self.assertEqual(rep["junk_items"], 1)
            self.assertEqual(len(rep["duplicate_groups"]), 1)
            self.assertTrue(_raises(PermissionError, Workspace(root, st, ApprovalGate(None)).clean, True))
            self.assertTrue(ws.clean(apply=True)["applied"])
            self.assertTrue((root / "d1").exists() and not (root / "__pycache__").exists())
            out = ws.run([sys.executable, "-c", "import sys; print(sys.argv[1])", "a;b"])
            self.assertEqual((out["returncode"], out["stdout"].strip()), (0, "a;b"))
            self.assertTrue(_raises(ValueError, ws.run, ["no-such-program-xyz"]))
            self.assertTrue(_raises(TimeoutError, ws.run, [sys.executable, "-c", "import time; time.sleep(5)"], 1))
            self.assertTrue(_raises(PermissionError, Workspace(root, st, ApprovalGate(None)).run, [sys.executable, "-c", "pass"]))
            self.assertNotIn("alpha", (st / "allera.log.jsonl").read_text(encoding="utf-8"))

    def test_lessons(self):
        with _tmp() as d:
            L = Lessons(d)
            L.record("error", "exec timeout on slow disk")
            L.record("experience", "keep snapshots")
            self.assertEqual((len(L.find("timeout")), len(L.find())), (1, 2))
            self.assertTrue(_raises(ValueError, L.record, "other", "x") and _raises(ValueError, L.record, "error", " "))

    def test_local_model_lifecycle(self):
        with _tmp() as d:
            stub = Path(d) / "stub.py"
            stub.write_text(STUB_SERVER, encoding="utf-8")
            port = _free_port()
            m = _stub_model_class(stub)(None, port)
            self.assertFalse(m.health())
            m.start(wait_seconds=30)
            try:
                self.assertEqual(m.chat([{"role": "user", "content": "hello"}], 8), "stub:hello")
                self.assertTrue(_raises(RuntimeError, _stub_model_class(stub)(None, port).start, 5, False))
            finally:
                m.stop()
            self.assertFalse(m.health())
            self.assertTrue(all(_raises(ValueError, m.chat, bad) for bad in ([], [{"role": "x", "content": "a"}])))

            class Dead(LocalModel):
                def _cmd(self):
                    return [sys.executable, "-c", "import sys; sys.exit(7)"]
            self.assertTrue(_raises(RuntimeError, Dead(None, _free_port()).start, 10))

            class Hang(LocalModel):
                def _cmd(self):
                    return [sys.executable, "-c", "import time; time.sleep(30)"]
            self.assertTrue(_raises(TimeoutError, Hang(None, _free_port()).start, 1))
            self.assertTrue(_raises(RuntimeError, LocalModel(Path(d) / "none.gguf")._cmd))
            self.assertFalse(verify_model(Path(d) / "none.gguf")["verified"])

    def test_cli_smoke(self):
        with _tmp() as d:
            run = lambda *args: subprocess.run([sys.executable, str(SCRIPT), "--state", d, "--workspace", d] + list(args),
                                               capture_output=True, text=True, timeout=120)
            self.assertEqual(run("version").stdout.strip(), VERSION)
            r = run("tasks", "add", "smoke task")
            self.assertEqual(r.returncode, 0, r.stderr)
            self.assertIn("smoke task", run("tasks", "list").stdout)
            denied = run("write", "x.txt", "--content", "hi")          # stdin is not a TTY: must be denied
            self.assertEqual(denied.returncode, 2)
            self.assertFalse((Path(d) / "x.txt").exists())
            self.assertEqual(run("--yes", "write", "x.txt", "--content", "hi").returncode, 0)
            self.assertEqual(run("read", "x.txt").stdout.strip(), "hi")
            self.assertEqual(run("read", "../x").returncode, 2)
            self.assertIn("lesson", (Path(d) / "lessons.jsonl").read_text(encoding="utf-8"))   # failures are remembered


def _make_test(stage: Stage):
    def _t(self):
        if stage.sid == 28 and os.environ.get(GUARD):
            self.skipTest("recursion guard")
        with _tmp() as d:
            ctx = Ctx(d, "en")
            if stage.sid == 30:
                ctx.results = {i: {"status": "COMPLETE", "evidence": "ok"} for i in range(1, 30)}
                ctx.results[24] = {"status": "NEEDS_CLARIFICATION", "evidence": "product unresolved"}
            ok, ev = stage.check(ctx)
            self.assertTrue(ok, ev)
            self.assertTrue((stage.check.__doc__ or "").strip(), "check lacks documentation")
    return _t


for _s in STAGES:
    if _s.check is not None:
        setattr(AlleraLab, "test_stage_%02d_%s" % (_s.sid, _s.name), _make_test(_s))


def run_selftest(repeat: int = 3, workdir=None) -> bool:
    runs = []
    for i in range(repeat):
        stream = io.StringIO()
        t0 = time.perf_counter()
        res = unittest.TextTestRunner(stream=stream, verbosity=0).run(unittest.TestLoader().loadTestsFromTestCase(AlleraLab))
        runs.append({"run": i + 1, "tests": res.testsRun, "failures": len(res.failures), "errors": len(res.errors),
                     "skipped": len(res.skipped), "seconds": round(time.perf_counter() - t0, 2)})
        if res.failures or res.errors:
            print(stream.getvalue())
    ok = all(r["failures"] == 0 and r["errors"] == 0 for r in runs) and len({r["tests"] for r in runs}) == 1
    report = {"version": VERSION, "python": platform.python_version(), "platform": detect_platform(), "timestamp": utc_stamp(),
              "repeat": repeat, "runs": runs, "passed": ok, "script_sha256": sha256_file(SCRIPT)}
    if workdir:
        atomic_write(Path(workdir) / "lab_report.json", jdump(report).encode("ascii"))
    for r in runs:
        print("lab run %(run)d: tests=%(tests)d failures=%(failures)d errors=%(errors)d skipped=%(skipped)d time=%(seconds)ss" % r)
    print("lab verdict:", "PASS" if ok else "FAIL")
    return ok


def run_pipeline(workdir, lang: str, assume_yes: bool = False) -> int:
    ctx = Ctx(workdir, lang, make_responder(lang, assume_yes))
    if not run_selftest(3, workdir):
        print("ABORT: laboratory suite failed; no stage executed.")
        return 3
    results: Dict[int, dict] = {}
    ctx.results = results
    for stage in STAGES:
        r = results[stage.sid] = evaluate_stage(stage, results, ctx)
        ctx.logger.add("stage", sid=stage.sid, status=r["status"])
        print("[%2d] %-24s %-20s %s" % (stage.sid, stage.name, r["status"], r["evidence"]))
    counts: Dict[str, int] = {}
    for r in results.values():
        counts[r["status"]] = counts.get(r["status"], 0) + 1
    audit = build_audit(results)
    atomic_write(Path(workdir) / "stage_results.json", jdump({"results": results, "audit": audit}).encode("ascii"))
    pending = [r for r in results.values() if r["status"] != "COMPLETE"]
    print()
    print(t("verdict_partial" if pending else "verdict_complete", lang))
    print(render_report(lang, "%d/30" % counts.get("COMPLETE", 0), "lab suite x3 + per-stage acceptance",
                        "; ".join("%d:%s" % (r["sid"], r["status"]) for r in pending) or "-",
                        "; ".join(s.external for s in STAGES if s.external and s.check is None) or "-",
                        DEFAULT_ROLLBACK, t("hermes_stop", lang) if any(s.clarification for s in STAGES) else "-"))
    return 1 if any(r["status"] in ("INCOMPLETE", "SKIPPED_DEPENDENCY") for r in results.values()) else 0


# ---------------------------------------------------------- CLI
HANDLERS: Dict[str, Callable] = {}


def cmd(name: str):
    def deco(fn):
        HANDLERS[name] = fn
        return fn
    return deco


def _gate(a) -> ApprovalGate:
    return ApprovalGate(make_responder(a.lang, a.yes))


def _ws(a) -> Workspace:
    return Workspace(a.workspace, a.state, _gate(a))


def _adapter(a, task: str) -> ServerAdapter:
    return pick_adapter(build_router(ROOT), getattr(a, "model", None), getattr(a, "task", None) or task)


def _out(obj) -> int:
    print(jdump(obj))
    return 0


@cmd("version")
def h_version(a):
    print(VERSION)
    return 0


@cmd("probe")
def h_probe(a):
    health = LocalModel(None, DEFAULT_PORT).health()
    return _out({"version": VERSION, "platform": detect_platform(), "python": platform.python_version(),
                 "resources": probe_resources(ROOT), "models": [{"name": p.name, "bytes": p.stat().st_size} for p in model_files()],
                 "runtimes": discover_local_runtimes(), "local_server_healthy": health, "endpoint": "http://127.0.0.1:%d" % DEFAULT_PORT})


@cmd("models")
def h_models(a):
    router, table = build_router(ROOT), {}
    for kind in ("chat", "plan", "code"):
        try:
            table[kind] = router.route(kind).name
        except LookupError:
            table[kind] = None
    return _out({"models": [{"name": x.name, "tags": list(x.tags), "bytes": x.path.stat().st_size} for x in router.adapters.values()],
                 "routing": table, "note": "tags are guessed from file names; routing picks the first name per tag"})


@cmd("verify-model")
def h_verify_model(a):
    adapter = _adapter(a, "chat")
    result = verify_model(adapter.path)
    _out(result)
    return 0 if result["verified"] else 1


@cmd("ask")
def h_ask(a):
    if not 1 <= a.max_tokens <= 4096:
        raise ValueError("max-tokens must be 1..4096")
    print(_adapter(a, "chat").call(a.prompt, a.max_tokens))
    return 0


@cmd("chat")
def h_chat(a):
    model = LocalModel(_adapter(a, "chat").path)
    model.start()
    msgs = [{"role": "system", "content": SYSTEM_PROMPT}]
    try:
        print("ALLERA local chat. Enter /exit to stop.")
        while True:
            try:
                prompt = input("You> ").strip()
            except EOFError:
                return 0
            if prompt.lower() in {"/exit", "/quit"}:
                return 0
            if prompt:
                msgs.append({"role": "user", "content": prompt})
                msgs.append({"role": "assistant", "content": model.chat(msgs)})
                msgs = [msgs[0]] + msgs[-20:]
                print("ALLERA> " + msgs[-1]["content"])
    finally:
        model.stop()


@cmd("plan")
def h_plan(a):
    answer = _adapter(a, "plan").call("Break this task into ordered, testable steps as a numbered list. State assumptions and stop conditions. Task: " + a.goal)
    print(answer)
    if a.save:
        steps = decompose("\n".join(x for x in answer.splitlines() if re.match(r"\s*(\d+[.)]|[-*])\s+\S", x)))
        if not steps:
            raise ValueError("model output contained no numbered steps; nothing saved")
        store = TaskStore(a.state / "tasks.json")
        print("saved %d tasks" % len([store.add(s[:1000]) for s in steps]))
    return 0


def _serve(a, web: bool) -> int:
    model = LocalModel(_adapter(a, "chat").path, a.port if not web else DEFAULT_PORT)
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))   # SIGTERM must run the finally block, or llama-server is orphaned
    model.start()
    try:
        print("model endpoint: http://127.0.0.1:%d (llama-server API; compatibility with a given client is unverified)" % model.port)
        if web:
            serve_web(model, "127.0.0.1", a.port)
        else:
            print("serving; Ctrl+C to stop")
            while True:
                time.sleep(3600)
    except KeyboardInterrupt:
        pass
    finally:
        model.stop()
    return 0


@cmd("web")
def h_web(a):
    return _serve(a, True)


@cmd("serve")
def h_serve(a):
    return _serve(a, False)


@cmd("tasks")
def h_tasks(a):
    store = TaskStore(a.state / "tasks.json")
    if a.action == "list":
        return _out(store.list())
    if not a.value:
        raise ValueError("task title (add) or task id (update) is required")
    return _out(store.add(a.value, a.priority) if a.action == "add" else store.update(a.value, a.status))


@cmd("research")
def h_research(a):
    result = search(a.query, a.target)
    if a.save:
        path = a.state / "research" / (utc_stamp() + ".json")
        atomic_write(path, jdump(result).encode("ascii"))
        result["saved_to"] = str(path)
    _out(result)
    return 2 if result["all_providers_failed"] else 0


@cmd("compare")
def h_compare(a):
    router = build_router(ROOT)
    names = a.models.split(",") if a.models else list(router.adapters)
    adapters = [pick_adapter(router, n, "chat") for n in names]
    if len(adapters) < 2:
        raise ValueError("comparison needs at least 2 models in models/ (found %d)" % len(adapters))
    for x in adapters:
        x.reuse = False
    return _out(compare_models(adapters, a.prompt))


@cmd("read")
def h_read(a):
    print(_ws(a).read(a.path))
    return 0


@cmd("write")
def h_write(a):
    return _out(_ws(a).write(a.path, sys.stdin.read() if a.content == "-" else a.content))


@cmd("edit")
def h_edit(a):
    return _out(_ws(a).edit(a.path, a.old, a.new))


@cmd("delete")
def h_delete(a):
    return _out(_ws(a).delete(a.path))


@cmd("clean")
def h_clean(a):
    return _out(_ws(a).clean(a.apply))


@cmd("exec")
def h_exec(a):
    argv = a.argv[1:] if a.argv[:1] == ["--"] else a.argv
    result = _ws(a).run(argv, a.timeout)
    _out(result)
    return 0 if result["returncode"] == 0 else 1


@cmd("rollback")
def h_rollback(a):
    if a.path:
        return _out(_ws(a).restore(a.path))
    snaps = SnapshotStore(a.state / "snapshots")
    snap = snaps.latest("selfupdate")
    if not snap:
        print("no self-update snapshot available")
        return 1
    _gate(a).require("rollback_restore", str(snap))
    snaps.restore(snap, SCRIPT)
    print("restored", snap.name)
    return 0


@cmd("clone")
def h_clone(a):
    return _out(clone_script(a.dest, _gate(a)))


@cmd("update")
def h_update(a):
    ok, errs = apply_update(SCRIPT, a.target, SnapshotStore(a.state / "snapshots"), _gate(a))
    print("updated" if ok else "rejected: %s" % errs)
    return 0 if ok else 1


@cmd("lessons")
def h_lessons(a):
    store = Lessons(a.state)
    if a.action == "add":
        store.record(a.kind, a.value or "")
        return 0
    return _out(store.find(a.value or "") if a.action == "find" else store.entries("lesson"))


@cmd("changelog")
def h_changelog(a):
    log = ChangeLog(a.state / "changes.jsonl")
    if a.action == "add":
        log.record(a.value or "", a.reason or "", a.verify or "")
        return 0
    return _out(log.entries("change"))


@cmd("mcp")
def h_mcp(a):
    """Run the project's MCP server (needs the 'mcp' package; this file itself stays stdlib-only)."""
    server = ROOT / "allera_mcp_server.py"
    if not server.is_file():
        raise RuntimeError("allera_mcp_server.py not found next to this script")
    argv = [sys.executable, str(server)] + (["--http", "--port", str(a.port)] if a.http else [])
    env = dict(os.environ)
    env.setdefault("ALLERA_STATE_DIR", str(a.state))
    if a.write:
        env["ALLERA_MCP_WRITE"] = "1"
    return subprocess.call(argv, env=env)


@cmd("selftest")
def h_selftest(a):
    return 0 if run_selftest(a.repeat) else 1


@cmd("roadmap")
def h_roadmap(a):
    rows = [{"stage": s.sid, "name": s.name, "goal": s.goal, "depends_on": list(s.deps), "acceptance": s.acceptance,
             "kind": "clarification" if s.clarification else ("external" if s.check is None else "verified")} for s in STAGES]
    if a.json:
        return _out(rows)
    for r in rows:
        print("%2d %-24s [%s] deps=%s | %s | accept: %s" % (r["stage"], r["name"], r["kind"], r["depends_on"], r["goal"], r["acceptance"]))
    return 0


@cmd("run")
def h_run(a):
    return run_pipeline(a.workdir or a.state, a.lang, a.yes)


@cmd("skills")
def h_skills(a):
    return _out(CAPABILITIES)


@cmd("lint")
def h_lint(a):
    found = lint_tree(a.target)
    print(jdump(found) if found else "clean")
    return 1 if found else 0


@cmd("scan")
def h_scan(a):
    found, skipped = scan_tree(a.target)
    print(jdump(found) if found else "clean")
    if skipped:
        print("note: %d file(s) unreadable or larger than 1 MB were not scanned" % skipped, file=sys.stderr)
    return 1 if found else 0


@cmd("claims")
def h_claims(a):
    found = check_claims(sys.stdin.read() if a.target == "-" else Path(a.target).read_text(encoding="utf-8"))
    print(jdump(found) if found else "no flagged claims")
    return 1 if found else 0


@cmd("sources")
def h_sources(a):
    errs, rep = validate_sources(json.loads(Path(a.target).read_text(encoding="utf-8")))
    _out({"errors": errs, "report": rep})
    return 1 if errs or not rep["meets_20_30"] else 0


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(prog="allera", description="ALLERA local assistant and staged runtime v" + VERSION)
    ap.add_argument("--state", default=str(STATE_DEFAULT), help="state directory (tasks, snapshots, logs)")
    ap.add_argument("--workspace", default=os.getcwd(), help="directory that file commands may touch")
    ap.add_argument("--lang", default="ar", choices=("ar", "en"))
    ap.add_argument("--yes", action="store_true", help="pre-approve every approval prompt of this invocation")
    sub = ap.add_subparsers(dest="cmd", required=True)
    mp = argparse.ArgumentParser(add_help=False)
    mp.add_argument("--model", help="model name (file stem) from models/")
    mp.add_argument("--task", help="routing tag: chat, plan or code")

    def add(name, *flags, parents=(), **kw):
        p = sub.add_parser(name, parents=list(parents))
        for args, opts in flags:
            p.add_argument(*args, **opts)
        return p
    A = lambda *args, **opts: (args, opts)
    for n in ("version", "probe", "models", "skills", "clean"):
        pass
    add("version"); add("probe"); add("models"); add("skills")
    add("verify-model", parents=[mp])
    add("ask", A("prompt"), A("--max-tokens", type=int, default=768), parents=[mp])
    add("chat", parents=[mp])
    add("plan", A("goal"), A("--save", action="store_true"), parents=[mp])
    add("web", A("--port", type=int, default=8765), parents=[mp])
    add("serve", A("--port", type=int, default=DEFAULT_PORT), parents=[mp])
    add("tasks", A("action", choices=("list", "add", "update")), A("value", nargs="?"), A("--status", default="in_progress"), A("--priority", default="normal"))
    add("research", A("query"), A("--target", type=int, default=50), A("--save", action="store_true"))
    add("compare", A("prompt"), A("--models", help="comma-separated names; default all"))
    add("read", A("path")); add("write", A("path"), A("--content", required=True, help="text, or - to read stdin"))
    add("edit", A("path"), A("--old", required=True), A("--new", required=True)); add("delete", A("path"))
    add("clean", A("--apply", action="store_true"))
    add("exec", A("--timeout", type=int, default=60), A("argv", nargs=argparse.REMAINDER, help="-- program args..."))
    add("rollback", A("path", nargs="?", help="file to restore; omit to roll back this script"))
    add("clone", A("dest")); add("update", A("target"))
    add("lessons", A("action", choices=("add", "list", "find")), A("value", nargs="?"), A("--kind", default="experience", choices=("error", "experience")))
    add("changelog", A("action", choices=("add", "list")), A("value", nargs="?", help="the change"), A("--reason"), A("--verify"))
    add("mcp", A("--http", action="store_true"), A("--port", type=int, default=8732), A("--write", action="store_true", help="expose write/edit/restore tools to MCP clients"))
    add("selftest", A("--repeat", type=int, default=3)); add("roadmap", A("--json", action="store_true"))
    add("run", A("--workdir"))
    for n in ("lint", "scan", "claims", "sources"):
        add(n, A("target"))
    return ap


def main(argv=None) -> int:
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")
    a = build_parser().parse_args(argv)
    a.state, a.workspace = Path(a.state), Path(a.workspace)
    try:
        return HANDLERS[a.cmd](a)
    except KeyboardInterrupt:
        return 130
    except BrokenPipeError:   # reader closed the pipe (e.g. `| head`); not an ALLERA failure
        os.dup2(os.open(os.devnull, os.O_WRONLY), sys.stdout.fileno())
        return 0
    except PermissionError as exc:
        print("ERROR: %s" % exc, file=sys.stderr)
        return 2
    except (ValueError, RuntimeError, TimeoutError, OSError, LookupError, EOFError) as exc:
        print("ERROR: %s: %s" % (type(exc).__name__, exc), file=sys.stderr)
        try:
            Lessons(a.state).record("error", "%s failed: %s: %s" % (a.cmd, type(exc).__name__, str(exc)[:200]))
        except (OSError, ValueError) as log_exc:   # never mask the original error; say the lesson was not stored
            print("note: lesson not recorded (%s)" % type(log_exc).__name__, file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
