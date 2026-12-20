"""ALLERA local app.

Stdlib HTTP server bound to the loopback interface only. It reuses the core in
allera/core (tasks, secret scanning, safe arithmetic, local LLM client) and
needs no API key or token (SO-7).

Run:  python allera/app/server.py   (then open http://127.0.0.1:8765/)
"""
from __future__ import annotations

import json
import os
import sys
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Optional
import urllib.request
from urllib.parse import urlsplit

APP_DIR = Path(__file__).resolve().parent
REPO_DIR = APP_DIR.parents[1]
CORE_DIR = REPO_DIR / "allera" / "core"
if str(CORE_DIR) not in sys.path:
    sys.path.insert(0, str(CORE_DIR))

import allera  # noqa: E402  (core: scan_text, TaskStore)
import llm_backend  # noqa: E402
from offline_assistant import _safe_arithmetic  # noqa: E402

DEFAULT_PORT = 8765
DEFAULT_LLM_URL = "http://127.0.0.1:8089/v1"
DEFAULT_LLM_MODEL = "qwen2.5-1.5b-instruct-q4_k_m"
MAX_BODY_BYTES = 16 * 1024
MAX_TEXT_CHARS = 4000
MAX_TITLE_CHARS = 200
ALLOWED_HOSTS = {"127.0.0.1", "localhost"}
ASSET_ROUTES = {"/assets/allera-avatar.jpg": REPO_DIR / "allera" / "assets" / "allera-avatar.jpg"}
STATUS_FILE = APP_DIR / "status.generated.json"
PLAIN_NO_MODEL = (
    "النموذج المحلي غير متصل. شغّله بالأمر: allera/tools/start_local_llm.sh ثم أعد المحاولة."
)
PROVENANCE_NOTE = "نص مولَّد محلياً ولم يتحقق منه ALLERA"


class AppError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status
        self.message = message


class AppState:
    """Everything the handler needs. Built once per server, so tests can isolate it."""

    def __init__(self, state_dir: Path, llm_url: Optional[str] = None, llm_model: Optional[str] = None):
        self.state_dir = Path(state_dir)
        self.state_dir.mkdir(parents=True, exist_ok=True)
        self.tasks = allera.TaskStore(self.state_dir / "tasks.json")
        self.llm_url = (llm_url if llm_url is not None else os.environ.get("ALLERA_LLM_URL", DEFAULT_LLM_URL)).rstrip("/")
        self.llm_model = llm_model or os.environ.get("ALLERA_LLM_MODEL", DEFAULT_LLM_MODEL)

    def llm_config(self) -> llm_backend.LLMConfig:
        # SO-7: no key. The client sends an Authorization header only when a key is set.
        env = {"ALLERA_LLM_URL": self.llm_url, "ALLERA_LLM_MODEL": self.llm_model}
        cfg = llm_backend.load_config(env)
        if cfg is None:
            raise AppError(HTTPStatus.SERVICE_UNAVAILABLE, PLAIN_NO_MODEL)
        return cfg


def _read_build() -> Optional[dict]:
    if STATUS_FILE.exists():
        try:
            return json.loads(STATUS_FILE.read_text(encoding="utf-8"))
        except ValueError:
            return {"error": "ملف الحالة المولَّد تالف. أعد بناءه بـ tools/build_status.py"}
    return None


def status_payload(state: AppState) -> dict[str, Any]:
    tasks = state.tasks.list()
    counts: dict[str, int] = {}
    for item in tasks:
        counts[item.get("status", "open")] = counts.get(item.get("status", "open"), 0) + 1
    model = {"configured": True, "host": urlsplit(state.llm_url).hostname or "",
             "model": state.llm_model, "reachable": False}
    try:
        urllib.request.urlopen(state.llm_url + "/models", timeout=2).read(1024)
        model["reachable"] = True
    except Exception:
        model["reachable"] = False
    return {
        "app": {"name": "ALLERA", "mode": "key-free-local", "external_api": False},
        "model": model,
        "tasks": {"total": len(tasks), "by_status": counts},
        "build": _read_build(),
    }


def _json_body(handler: "Handler") -> dict[str, Any]:
    ctype = (handler.headers.get("Content-Type") or "").split(";")[0].strip().lower()
    if ctype != "application/json":
        raise AppError(HTTPStatus.UNSUPPORTED_MEDIA_TYPE, "أرسل البيانات بصيغة JSON.")
    try:
        length = int(handler.headers.get("Content-Length") or 0)
    except ValueError:
        raise AppError(HTTPStatus.BAD_REQUEST, "طول الطلب غير صالح.")
    if length <= 0:
        raise AppError(HTTPStatus.BAD_REQUEST, "الطلب فارغ.")
    if length > MAX_BODY_BYTES:
        raise AppError(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, "الطلب أكبر من الحد المسموح.")
    raw = handler.rfile.read(length)
    try:
        data = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        raise AppError(HTTPStatus.BAD_REQUEST, "تعذّر قراءة البيانات. تأكد من صيغة JSON.")
    if not isinstance(data, dict):
        raise AppError(HTTPStatus.BAD_REQUEST, "يجب أن تكون البيانات كائناً من الحقول.")
    return data


def _text_field(data: dict, name: str, limit: int, required: bool = True) -> str:
    value = data.get(name, "")
    if not isinstance(value, str):
        raise AppError(HTTPStatus.BAD_REQUEST, f"الحقل {name} يجب أن يكون نصاً.")
    value = value.strip()
    if required and not value:
        raise AppError(HTTPStatus.BAD_REQUEST, f"الحقل {name} مطلوب.")
    if len(value) > limit:
        raise AppError(HTTPStatus.BAD_REQUEST, f"الحقل {name} أطول من {limit} حرفاً.")
    return value


def api_tasks_list(state: AppState) -> dict:
    return {"tasks": state.tasks.list()}


def api_tasks_add(state: AppState, data: dict) -> dict:
    title = _text_field(data, "title", MAX_TITLE_CHARS)
    priority = data.get("priority", "normal")
    if priority not in allera.TaskStore.PRIORITIES:
        raise AppError(HTTPStatus.BAD_REQUEST, "الأولوية غير معروفة.")
    return {"task": state.tasks.add(title, priority)}


def api_tasks_update(state: AppState, data: dict) -> dict:
    tid = _text_field(data, "id", 64)
    status = _text_field(data, "status", 32)
    if status not in allera.TaskStore.STATUSES:
        raise AppError(HTTPStatus.BAD_REQUEST, "الحالة غير معروفة.")
    try:
        return {"task": state.tasks.update(tid, status)}
    except KeyError:
        raise AppError(HTTPStatus.NOT_FOUND, "المهمة غير موجودة.")


def api_calc(data: dict) -> dict:
    expression = _text_field(data, "expression", 256)
    try:
        value = _safe_arithmetic(expression)
    except (ZeroDivisionError, OverflowError, ValueError, SyntaxError, TypeError):
        raise AppError(HTTPStatus.BAD_REQUEST, "التعبير غير صالح أو غير مدعوم، أو يؤدي إلى قسمة على صفر.")
    return {"expression": expression, "result": value}


def api_scan(data: dict) -> dict:
    text = _text_field(data, "text", MAX_TEXT_CHARS)
    findings = allera.scan_text(text)
    # Report kinds and line numbers only. Never echo a matched value.
    report = [{"kind": f.get("kind"), "line": f.get("line")} for f in findings]
    return {"clean": not report, "findings": report,
            "note": "فحص بالأنماط. غياب النتائج لا يعني غياب الأسرار."}


def api_ask(state: AppState, data: dict) -> dict:
    prompt = _text_field(data, "prompt", MAX_TEXT_CHARS)
    cfg = state.llm_config()
    try:
        out = llm_backend.ask(prompt, cfg, system="أنت ALLERA، سكرتيرة تنفيذية محلية. أجب بالعربية بإيجاز ووضوح.")
    except llm_backend.LLMBackendError:
        raise AppError(HTTPStatus.SERVICE_UNAVAILABLE, PLAIN_NO_MODEL)
    except OSError:
        raise AppError(HTTPStatus.SERVICE_UNAVAILABLE, PLAIN_NO_MODEL)
    return {"answer": out.get("answer", ""), "model": out.get("model"),
            "provenance": PROVENANCE_NOTE, "latency_s": out.get("latency_s")}


class Handler(BaseHTTPRequestHandler):
    server_version = "ALLERA-app/1"
    state: AppState  # set by make_server

    def log_message(self, format: str, *args) -> None:  # keep prompts and values out of logs
        return

    def _host_ok(self) -> bool:
        host = (self.headers.get("Host") or "").split(":")[0].strip().lower()
        return host in ALLOWED_HOSTS

    def _send(self, status: int, body: bytes, ctype: str) -> None:
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", "default-src 'self'; img-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'")
        self.end_headers()
        self.wfile.write(body)

    def _json(self, status: int, payload: dict) -> None:
        self._send(status, json.dumps(payload, ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8")

    def _error(self, err: AppError) -> None:
        self._json(err.status, {"error": err.message})

    def _guard(self) -> bool:
        if not self._host_ok():
            self._json(HTTPStatus.FORBIDDEN, {"error": "الطلب من مضيف غير مسموح به."})
            return False
        return True

    def do_GET(self) -> None:  # noqa: N802
        if not self._guard():
            return
        path = urlsplit(self.path).path
        try:
            if path in ("/", "/index.html"):
                body = (APP_DIR / "static" / "index.html").read_bytes()
                return self._send(HTTPStatus.OK, body, "text/html; charset=utf-8")
            if path in ASSET_ROUTES:
                return self._send(HTTPStatus.OK, ASSET_ROUTES[path].read_bytes(), "image/jpeg")
            if path == "/api/status":
                return self._json(HTTPStatus.OK, status_payload(self.state))
            if path == "/api/tasks":
                return self._json(HTTPStatus.OK, api_tasks_list(self.state))
            if path.startswith("/static/"):
                name = path[len("/static/"):]
                target = (APP_DIR / "static" / name).resolve()
                if target.parent != (APP_DIR / "static").resolve() or not target.is_file():
                    raise AppError(HTTPStatus.NOT_FOUND, "الملف غير موجود.")
                ctype = "text/css; charset=utf-8" if name.endswith(".css") else "application/javascript; charset=utf-8"
                return self._send(HTTPStatus.OK, target.read_bytes(), ctype)
            raise AppError(HTTPStatus.NOT_FOUND, "الصفحة غير موجودة.")
        except AppError as err:
            self._error(err)
        except Exception:  # never leak internals to the page
            self._json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": "حدث خطأ داخلي. أعد المحاولة."})

    def do_POST(self) -> None:  # noqa: N802
        if not self._guard():
            return
        path = urlsplit(self.path).path
        try:
            data = _json_body(self)
            if path == "/api/tasks":
                return self._json(HTTPStatus.CREATED, api_tasks_add(self.state, data))
            if path == "/api/tasks/update":
                return self._json(HTTPStatus.OK, api_tasks_update(self.state, data))
            if path == "/api/calc":
                return self._json(HTTPStatus.OK, api_calc(data))
            if path == "/api/scan":
                return self._json(HTTPStatus.OK, api_scan(data))
            if path == "/api/ask":
                return self._json(HTTPStatus.OK, api_ask(self.state, data))
            raise AppError(HTTPStatus.NOT_FOUND, "الخدمة غير موجودة.")
        except AppError as err:
            self._error(err)
        except Exception:
            self._json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": "حدث خطأ داخلي. أعد المحاولة."})


def make_server(state_dir: Path, port: int = DEFAULT_PORT, llm_url: Optional[str] = None,
                llm_model: Optional[str] = None) -> ThreadingHTTPServer:
    state = AppState(state_dir, llm_url=llm_url, llm_model=llm_model)
    handler = type("BoundHandler", (Handler,), {"state": state})
    # Loopback only: a non-loopback bind is refused outright.
    return ThreadingHTTPServer(("127.0.0.1", port), handler)


def main() -> int:
    state_dir = Path(os.environ.get("ALLERA_APP_STATE", APP_DIR / "state"))
    port = int(os.environ.get("ALLERA_APP_PORT", DEFAULT_PORT))
    server = make_server(state_dir, port)
    print(f"ALLERA app: http://127.0.0.1:{server.server_address[1]}/  (Ctrl+C to stop)")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
