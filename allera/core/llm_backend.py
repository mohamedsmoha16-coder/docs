"""Optional, opt-in bridge to a LOCAL OpenAI-compatible chat endpoint (e.g. Ollama).

Disabled unless ALLERA_LLM_URL is set. Safe defaults:
  * loopback hosts only, unless ALLERA_LLM_ALLOW_REMOTE=1 (and then https is required);
  * no redirects followed; bounded request/response sizes; hard timeout;
  * credentials never appear in errors or status output.
Everything returned is labelled as model-generated and unverified.

Reasoning models (DeepSeek-R1 family) emit a <think>...</think> block before the answer.
It is removed from the answer; only its size is reported.
"""
from __future__ import annotations

import ipaddress
import json
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from typing import Mapping

MAX_PROMPT_CHARS = 8_000
MAX_REPLY_CHARS = 8_000
MAX_RESPONSE_BYTES = 1_000_000
DEFAULT_TIMEOUT_S = 120.0
DEFAULT_MAX_TOKENS = 1_024
PROVENANCE = "model-generated; not verified by ALLERA"
_THINK_BLOCK = re.compile(r"<think>.*?</think>", re.DOTALL | re.IGNORECASE)


class LLMBackendError(RuntimeError):
    """Raised with a message that is always safe to show to a user."""


@dataclass(frozen=True)
class LLMConfig:
    base_url: str
    model: str
    api_key: str
    timeout_s: float
    max_tokens: int = DEFAULT_MAX_TOKENS

    @property
    def host(self) -> str:
        return urllib.parse.urlparse(self.base_url).hostname or ""

    def public_view(self) -> dict:
        return {"configured": True, "host": self.host, "model": self.model,
                "timeout_s": self.timeout_s, "max_tokens": self.max_tokens}


def _is_loopback(host: str) -> bool:
    if host == "localhost":
        return True
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:
        return False


def _number(env: Mapping[str, str], key: str, default: float, low: float, high: float) -> float:
    try:
        value = float(env.get(key, default))
    except ValueError as exc:
        raise LLMBackendError(f"{key} must be a number.") from exc
    if not low <= value <= high:
        raise LLMBackendError(f"{key} must be between {low:g} and {high:g}.")
    return value


def load_config(env: Mapping[str, str] | None = None) -> LLMConfig | None:
    env = os.environ if env is None else env
    url = env.get("ALLERA_LLM_URL", "").strip()
    if not url:
        return None
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise LLMBackendError("ALLERA_LLM_URL must be an http(s) URL with a host.")
    if parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise LLMBackendError("ALLERA_LLM_URL must not contain credentials, query or fragment.")
    if not _is_loopback(parsed.hostname):
        if env.get("ALLERA_LLM_ALLOW_REMOTE") != "1":
            raise LLMBackendError("Remote LLM hosts are blocked; set ALLERA_LLM_ALLOW_REMOTE=1 to allow https hosts.")
        if parsed.scheme != "https":
            raise LLMBackendError("Remote LLM hosts must use https.")
    model = env.get("ALLERA_LLM_MODEL", "").strip()
    if not model or len(model) > 200:
        raise LLMBackendError("ALLERA_LLM_MODEL must be set (1-200 characters).")
    timeout = _number(env, "ALLERA_LLM_TIMEOUT", DEFAULT_TIMEOUT_S, 1, 900)
    max_tokens = int(_number(env, "ALLERA_LLM_MAX_TOKENS", DEFAULT_MAX_TOKENS, 64, 8192))
    return LLMConfig(url.rstrip("/"), model, env.get("ALLERA_LLM_API_KEY", ""), timeout, max_tokens)


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):  # refuse every redirect
        return None


def strip_reasoning(text: str) -> tuple[str, int]:
    """Remove <think> blocks. Returns (answer, number_of_reasoning_characters_removed)."""
    removed = sum(len(m.group(0)) for m in _THINK_BLOCK.finditer(text))
    answer = _THINK_BLOCK.sub("", text)
    if re.search(r"<think>", answer, re.IGNORECASE):
        raise LLMBackendError(
            "The model used its whole token budget while reasoning and gave no answer; "
            "raise ALLERA_LLM_MAX_TOKENS or use a smaller question."
        )
    return answer.strip(), removed


def ask(prompt: str, cfg: LLMConfig | None, system: str | None = None) -> dict:
    if cfg is None:
        raise LLMBackendError("No LLM backend is configured (set ALLERA_LLM_URL and ALLERA_LLM_MODEL).")
    if not isinstance(prompt, str) or not prompt.strip():
        raise LLMBackendError("The prompt must be a non-empty string.")
    if len(prompt) > MAX_PROMPT_CHARS:
        raise LLMBackendError(f"The prompt exceeds {MAX_PROMPT_CHARS} characters.")
    messages = ([{"role": "system", "content": system}] if system else []) + [{"role": "user", "content": prompt}]
    body = json.dumps({"model": cfg.model, "messages": messages, "temperature": 0.2,
                       "stream": False, "max_tokens": cfg.max_tokens}).encode("utf-8")
    headers = {"Content-Type": "application/json", "Accept": "application/json"}
    if cfg.api_key:
        headers["Authorization"] = f"Bearer {cfg.api_key}"
    request = urllib.request.Request(cfg.base_url + "/chat/completions", data=body, headers=headers, method="POST")
    opener = urllib.request.build_opener(_NoRedirect)
    started = time.perf_counter()
    try:
        with opener.open(request, timeout=cfg.timeout_s) as response:
            raw = response.read(MAX_RESPONSE_BYTES + 1)
    except urllib.error.HTTPError as exc:
        raise LLMBackendError(f"The LLM backend returned HTTP {exc.code}.") from None
    except (urllib.error.URLError, TimeoutError, OSError):
        raise LLMBackendError("The LLM backend is unreachable or timed out.") from None
    latency = time.perf_counter() - started
    if len(raw) > MAX_RESPONSE_BYTES:
        raise LLMBackendError("The LLM backend response exceeded the size limit.")
    try:
        text = json.loads(raw.decode("utf-8"))["choices"][0]["message"]["content"]
    except (ValueError, KeyError, IndexError, TypeError, UnicodeError):
        raise LLMBackendError("The LLM backend returned an unexpected response format.") from None
    if not isinstance(text, str):
        raise LLMBackendError("The LLM backend returned an unexpected response format.")
    answer, reasoning_chars = strip_reasoning(text)
    if not answer:
        raise LLMBackendError("The LLM backend returned an empty answer.")
    return {"answer": answer[:MAX_REPLY_CHARS], "model": cfg.model, "provenance": PROVENANCE,
            "reasoning_chars_removed": reasoning_chars, "latency_s": round(latency, 2)}
