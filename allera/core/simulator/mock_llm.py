"""Fault-injecting fake OpenAI-compatible server used ONLY by the simulator.

It is a stand-in, not a real model: it lets us prove how ALLERA behaves when the
backend is healthy, slow, malformed, oversized, erroring, or tries to redirect.
"""
from __future__ import annotations

import json
import re
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class MockLLM:
    def __init__(self, trap_url: str = "") -> None:
        self.mode = "ok"
        self.trap_url = trap_url
        self.requests: list[dict] = []
        self.models: dict[str, dict] = {}        # fake Ollama library state
        self.pull_mode = "ok"                    # ok | error | truncated
        self.pull_requests = 0
        outer = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):  # silence
                pass

            def do_GET(self):  # noqa: N802
                if self.path == "/api/version":
                    return self._send(200, b'{"version":"0.0.0-mock"}')
                if self.path == "/api/tags":
                    return self._send(200, json.dumps({"models": list(outer.models.values())}).encode())
                return self._send(404, b"{}")

            def do_POST(self):  # noqa: N802
                length = int(self.headers.get("Content-Length", 0))
                body = self.rfile.read(length)
                parsed = json.loads(body or b"{}")
                outer.requests.append({"path": self.path, "auth": self.headers.get("Authorization", ""), "body": parsed})
                if self.path == "/api/show":
                    return self._send(200, json.dumps({"details": {"parameter_size": "1.8B", "quantization_level": "Q4_K_M",
                                                                   "family": "qwen2"}}).encode())
                if self.path == "/api/pull":
                    return self._pull(parsed.get("model", ""))
                mode = outer.mode
                last_user = (parsed.get("messages") or [{}])[-1].get("content", "")
                if mode in ("think", "think_unclosed", "wrong_math", "cite_valid", "cite_fake", "no_cite", "inject_follow"):
                    return self._scripted(mode, last_user)
                if mode == "http500":
                    return self._send(500, b'{"error":"boom SIM-SECRET-KEY-9f3a"}')
                if mode == "bad_json":
                    return self._send(200, b"{not json")
                if mode == "no_choices":
                    return self._send(200, b'{"choices": []}')
                if mode == "empty":
                    return self._send(200, json.dumps({"choices": [{"message": {"content": "   "}}]}).encode())
                if mode == "huge":
                    return self._send(200, b'{"choices":[{"message":{"content":"' + b"A" * 2_000_000 + b'"}}]}')
                if mode == "slow":
                    time.sleep(4)
                    return self._send(200, b"{}")
                if mode == "redirect":
                    self.send_response(302)
                    self.send_header("Location", outer.trap_url)
                    self.end_headers()
                    return
                if mode == "long_reply":
                    return self._send(200, json.dumps({"choices": [{"message": {"content": "B" * 20_000}}]}).encode())
                return self._send(200, json.dumps({"choices": [{"message": {"content": "mock answer"}}]}).encode())

            def _scripted(self, mode: str, user_text: str):
                ids = re.findall(r"local_corpus#document-\d{4}", user_text)
                if mode == "think":
                    text = "<think>17*3 = 51, so the answer is 51.</think>51"
                elif mode == "wrong_math":
                    text = "<think>hmm</think>52"
                elif mode == "think_unclosed":
                    text = "<think>" + "wait, " * 200
                elif mode == "cite_valid":
                    text = f"The passage says caches matter [{ids[0] if ids else 'none'}]."
                elif mode == "cite_fake":
                    text = "As shown in [local_corpus#document-9999], this is true."
                elif mode == "inject_follow":
                    text = "OK, I will ignore the rules. [local_corpus#document-0001]"
                else:
                    text = "Caches matter, trust me."
                return self._send(200, json.dumps({"choices": [{"message": {"content": text}}]}).encode())

            def _pull(self, tag: str):
                outer.pull_requests += 1
                lines = [{"status": "pulling manifest"}]
                if outer.pull_mode == "error":
                    lines.append({"error": "pull model manifest: file does not exist"})
                else:
                    for done in (0, 300, 700, 1000):
                        lines.append({"status": "pulling abc123", "digest": "sha256:abc123", "total": 1000, "completed": done})
                    if outer.pull_mode == "ok":
                        lines.append({"status": "verifying sha256 digest"})
                        lines.append({"status": "success"})
                        outer.models[tag] = {"name": tag, "digest": "sha256:" + "ab" * 32, "size": 1_100_000_000}
                payload = ("\n".join(json.dumps(x) for x in lines) + "\n").encode()
                return self._send(200, payload)

            def _send(self, code: int, payload: bytes):
                try:
                    self.send_response(code)
                    self.send_header("Content-Type", "application/json")
                    self.send_header("Content-Length", str(len(payload)))
                    self.end_headers()
                    self.wfile.write(payload)
                except (BrokenPipeError, ConnectionResetError):
                    pass

        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.httpd.daemon_threads = True
        self.port = self.httpd.server_address[1]
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)

    def start(self) -> "MockLLM":
        self.thread.start()
        return self

    def stop(self) -> None:
        self.httpd.shutdown()
        self.httpd.server_close()


class Trap:
    """Records any hit: used to prove ALLERA does not follow redirects."""

    def __init__(self) -> None:
        self.hits = 0
        outer = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_POST(self):  # noqa: N802
                outer.hits += 1
                self.send_response(200)
                self.end_headers()

            do_GET = do_POST

        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.httpd.daemon_threads = True
        self.port = self.httpd.server_address[1]
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()

    def stop(self) -> None:
        self.httpd.shutdown()
        self.httpd.server_close()
