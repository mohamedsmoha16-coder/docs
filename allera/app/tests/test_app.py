"""Tests for the ALLERA local app. Run: python -m pytest allera/app/tests -q"""
from __future__ import annotations

import http.client
import json
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest

APP_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP_DIR))

import server as app  # noqa: E402


def _request(port: int, method: str, path: str, body=None, headers=None, host_header: str | None = None):
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=30)
    hdrs = {"Host": host_header or f"127.0.0.1:{port}"}
    raw = None
    if body is not None:
        raw = body if isinstance(body, bytes) else json.dumps(body).encode("utf-8")
        hdrs["Content-Type"] = "application/json"
        hdrs["Content-Length"] = str(len(raw))
    hdrs.update(headers or {})
    conn.request(method, path, body=raw, headers=hdrs)
    res = conn.getresponse()
    data = res.read()
    conn.close()
    return res.status, res.getheader("Content-Type", ""), data


def _json(port, method, path, body=None):
    status, _, data = _request(port, method, path, body)
    return status, json.loads(data.decode("utf-8")) if data else {}


@pytest.fixture()
def live_server(tmp_path):
    srv = app.make_server(tmp_path / "state", port=0, llm_url="http://127.0.0.1:9/v1", llm_model="test-model")
    thread = threading.Thread(target=srv.serve_forever, daemon=True)
    thread.start()
    yield srv.server_address[1]
    srv.shutdown()
    srv.server_close()


@pytest.fixture()
def stub_llm():
    seen = {"auth": None, "count": 0}

    class Stub(BaseHTTPRequestHandler):
        def log_message(self, *a):
            return

        def do_POST(self):  # noqa: N802
            length = int(self.headers.get("Content-Length") or 0)
            self.rfile.read(length)
            seen["auth"] = self.headers.get("Authorization")
            seen["count"] += 1
            payload = {"id": "x", "object": "chat.completion", "model": "test-model",
                       "choices": [{"index": 0, "finish_reason": "stop",
                                    "message": {"role": "assistant", "content": "مرحباً، أنا ALLERA."}}],
                       "usage": {"completion_tokens": 5}}
            body = json.dumps(payload).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    srv = ThreadingHTTPServer(("127.0.0.1", 0), Stub)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield srv.server_address[1], seen
    srv.shutdown()
    srv.server_close()


def test_server_binds_loopback_only(tmp_path):
    srv = app.make_server(tmp_path / "s", port=0)
    try:
        assert srv.server_address[0] == "127.0.0.1"
    finally:
        srv.server_close()


def test_index_is_arabic_rtl_and_has_no_external_resources(live_server):
    status, ctype, body = _request(live_server, "GET", "/")
    html = body.decode("utf-8")
    assert status == 200 and ctype.startswith("text/html")
    assert 'dir="rtl"' in html and 'lang="ar"' in html
    assert "http://" not in html and "https://" not in html


def test_rejects_foreign_host_header(live_server):
    status, _, data = _request(live_server, "GET", "/api/status", host_header="evil.example")
    assert status == 403
    assert "غير مسموح" in json.loads(data)["error"]


def test_status_reports_unreachable_model_in_plain_words(live_server):
    status, payload = _json(live_server, "GET", "/api/status")
    assert status == 200
    assert payload["app"]["external_api"] is False
    assert payload["model"]["reachable"] is False
    assert payload["tasks"]["total"] == 0


def test_tasks_roundtrip_and_validation(live_server):
    status, created = _json(live_server, "POST", "/api/tasks", {"title": "مراجعة العقد", "priority": "high"})
    assert status == 201 and created["task"]["title"] == "مراجعة العقد"
    tid = created["task"]["id"]
    status, listed = _json(live_server, "GET", "/api/tasks")
    assert status == 200 and [t["id"] for t in listed["tasks"]] == [tid]
    status, updated = _json(live_server, "POST", "/api/tasks/update", {"id": tid, "status": "done"})
    assert status == 200 and updated["task"]["status"] == "done"
    assert _json(live_server, "POST", "/api/tasks", {"title": "   "})[0] == 400
    assert _json(live_server, "POST", "/api/tasks", {"title": "س", "priority": "ASAP"})[0] == 400
    assert _json(live_server, "POST", "/api/tasks/update", {"id": tid, "status": "flying"})[0] == 400
    assert _json(live_server, "POST", "/api/tasks/update", {"id": "missing", "status": "done"})[0] == 404


def test_calculator_correct_and_refuses_unsafe_input(live_server):
    status, out = _json(live_server, "POST", "/api/calc", {"expression": "(12 + 8) * 3 - 4 / 2"})
    assert status == 200 and out["result"] == 58
    status, err = _json(live_server, "POST", "/api/calc", {"expression": "__import__('os').system('x')"})
    assert status == 400 and "غير صالح" in err["error"]
    status, err = _json(live_server, "POST", "/api/calc", {"expression": "1/0"})
    assert status == 400 and "صفر" in err["error"]


def test_secret_scan_reports_kinds_without_echoing_values(live_server):
    fake = "ghp_" + "a" * 36
    status, out = _json(live_server, "POST", "/api/scan", {"text": f"token = {fake}"})
    assert status == 200 and out["clean"] is False
    assert any(f["kind"] == "provider_token" for f in out["findings"])
    assert fake not in json.dumps(out)


def test_ask_fails_in_plain_arabic_when_model_is_down(live_server):
    status, err = _json(live_server, "POST", "/api/ask", {"prompt": "مرحباً"})
    assert status == 503
    assert "start_local_llm.sh" in err["error"]


def test_ask_is_key_free_on_the_wire(tmp_path, stub_llm):
    stub_port, seen = stub_llm
    srv = app.make_server(tmp_path / "s", port=0, llm_url=f"http://127.0.0.1:{stub_port}/v1", llm_model="test-model")
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        status, out = _json(srv.server_address[1], "POST", "/api/ask", {"prompt": "عرّف نفسك"})
        assert status == 200
        assert out["answer"] == "مرحباً، أنا ALLERA."
        assert "ALLERA" in out["provenance"] or "يتحقق" in out["provenance"]
        assert seen["count"] == 1
        assert seen["auth"] is None  # SO-7: no Authorization header when no key exists
    finally:
        srv.shutdown()
        srv.server_close()


def test_rejects_non_json_and_oversized_bodies(live_server):
    status, _, _ = _request(live_server, "POST", "/api/calc", b"x=1", headers={"Content-Type": "text/plain"})
    assert status == 415
    big = b"{" + b'"expression": "' + b"1" * (app.MAX_BODY_BYTES + 10) + b'"}'
    status, _, _ = _request(live_server, "POST", "/api/calc", big)
    assert status == 413


def test_unknown_routes_return_json_errors(live_server):
    status, _, data = _request(live_server, "GET", "/api/nope")
    assert status == 404 and "error" in json.loads(data)


def test_live_local_model_when_running(tmp_path):
    """Runs only when the real local model is up on the default port."""
    import urllib.request
    try:
        urllib.request.urlopen("http://127.0.0.1:8089/v1/models", timeout=2).read(256)
    except Exception:
        pytest.skip("النموذج المحلي غير مشغّل على 8089")
    srv = app.make_server(tmp_path / "live-state", port=0,
                          llm_url="http://127.0.0.1:8089/v1", llm_model="qwen2.5-1.5b-instruct-q4_k_m")
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        status, out = _json(srv.server_address[1], "POST", "/api/ask", {"prompt": "أجب بكلمة واحدة: ما عاصمة مصر؟"})
        assert status == 200 and out["answer"].strip()
    finally:
        srv.shutdown()
        srv.server_close()
