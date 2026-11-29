"""Import a DeepSeek-R1 model through a local Ollama install and wire it to ALLERA.

There is NO "DeepSeek 5B". The official Ollama library offers deepseek-r1 in 1.5b, 7b, 8b,
14b, 32b, 70b and 671b. This tool offers the sizes a normal PC can run (1.5b, 7b, 8b, 14b)
and picks 1.5b or 7b automatically from your free RAM unless you choose.

What it does (it needs Ollama running locally: https://ollama.com/download):
  1. checks Ollama, free RAM and free disk space;
  2. pulls the model (Ollama verifies each blob's SHA-256 digest while downloading);
  3. records a receipt (tag, digest, size, parameter size, quantization);
  4. runs a smoke test through ALLERA's own LLM bridge;
  5. writes allera_llm.cmd / allera_llm.ps1 and prints the Claude Desktop env block.

Usage:   python import_model.py [--size auto|1.5b|7b|8b|14b] [--host http://127.0.0.1:11434]
                                [--dry-run] [--yes] [--skip-test] [--out DIR]
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Callable, Iterator

import llm_backend

# Download sizes (GB, default Q4 quantisation) as listed in the official Ollama library.
DOWNLOAD_GB = {"1.5b": 1.1, "7b": 4.7, "8b": 4.9, "14b": 9.0}
RAM_FOR_7B_GB = 10.0          # heuristic: weights ~4.7 GB + KV cache + OS headroom
SMOKE_PROMPT = "What is 17*3? Reply with only the number."
SMOKE_EXPECT = "51"


class ImportError_(RuntimeError):
    """User-facing failure with a clear message."""


# ------------------------------------------------------------------ hardware
def free_ram_gb() -> float | None:
    try:
        import psutil  # optional
        return psutil.virtual_memory().available / 1e9
    except Exception:
        pass
    try:
        if sys.platform == "win32":
            import ctypes

            class MEMORYSTATUSEX(ctypes.Structure):
                _fields_ = [("dwLength", ctypes.c_ulong), ("dwMemoryLoad", ctypes.c_ulong),
                            ("ullTotalPhys", ctypes.c_ulonglong), ("ullAvailPhys", ctypes.c_ulonglong),
                            ("ullTotalPageFile", ctypes.c_ulonglong), ("ullAvailPageFile", ctypes.c_ulonglong),
                            ("ullTotalVirtual", ctypes.c_ulonglong), ("ullAvailVirtual", ctypes.c_ulonglong),
                            ("sullAvailExtendedVirtual", ctypes.c_ulonglong)]
            stat = MEMORYSTATUSEX()
            stat.dwLength = ctypes.sizeof(MEMORYSTATUSEX)
            ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(stat))
            return stat.ullAvailPhys / 1e9
        with open("/proc/meminfo", encoding="utf-8") as fh:
            for line in fh:
                if line.startswith("MemAvailable:"):
                    return int(line.split()[1]) * 1024 / 1e9
    except Exception:
        pass
    return None


def choose_size(ram_gb: float | None) -> str:
    """7b only when there is clearly room for it; otherwise the safe 1.5b."""
    return "7b" if ram_gb is not None and ram_gb >= RAM_FOR_7B_GB else "1.5b"


def models_dir() -> Path:
    return Path(os.environ.get("OLLAMA_MODELS") or (Path.home() / ".ollama" / "models"))


def has_disk_space(path: Path, need_gb: float, free_bytes: int | None = None) -> bool:
    if free_bytes is None:
        probe = path
        while not probe.exists() and probe != probe.parent:
            probe = probe.parent
        free_bytes = shutil.disk_usage(probe).free
    return free_bytes / 1e9 >= need_gb * 1.5


# --------------------------------------------------------------- ollama API
def _require_loopback(host: str) -> str:
    parsed = urllib.parse.urlparse(host)
    if parsed.scheme != "http" or not parsed.hostname or not llm_backend._is_loopback(parsed.hostname):
        raise ImportError_("Ollama must be a local http://127.0.0.1:PORT (or localhost) address.")
    return host.rstrip("/")


class _Opener:
    def __init__(self) -> None:
        self.opener = urllib.request.build_opener(llm_backend._NoRedirect)

    def open(self, request, timeout):
        try:
            return self.opener.open(request, timeout=timeout)
        except urllib.error.HTTPError as exc:
            raise ImportError_(f"Ollama returned HTTP {exc.code}.") from None
        except (urllib.error.URLError, OSError):
            raise ImportError_("Cannot reach Ollama. Install it from https://ollama.com/download and start it.") from None


def _get_json(host: str, path: str, timeout: float = 10) -> dict:
    with _Opener().open(urllib.request.Request(host + path), timeout) as resp:
        return json.loads(resp.read(5_000_000).decode("utf-8"))


def _post_json(host: str, path: str, body: dict, timeout: float = 30) -> dict:
    req = urllib.request.Request(host + path, data=json.dumps(body).encode("utf-8"),
                                 headers={"Content-Type": "application/json"}, method="POST")
    with _Opener().open(req, timeout) as resp:
        return json.loads(resp.read(5_000_000).decode("utf-8"))


def installed_models(host: str) -> dict[str, dict]:
    return {m.get("name", ""): m for m in _get_json(host, "/api/tags").get("models", [])}


def pull_events(host: str, tag: str, timeout: float = 3600) -> Iterator[dict]:
    req = urllib.request.Request(host + "/api/pull", data=json.dumps({"model": tag, "stream": True}).encode("utf-8"),
                                 headers={"Content-Type": "application/json"}, method="POST")
    with _Opener().open(req, timeout) as resp:
        for raw in resp:
            line = raw.strip()
            if not line:
                continue
            try:
                event = json.loads(line.decode("utf-8"))
            except (ValueError, UnicodeError):
                raise ImportError_("Ollama sent a malformed progress line.") from None
            if "error" in event:
                raise ImportError_(f"Ollama could not pull {tag}: {str(event['error'])[:200]}")
            yield event


def pull(host: str, tag: str, show: Callable[[str], None] = print) -> None:
    last_pct, finished = -10, False
    for event in pull_events(host, tag):
        total, done = event.get("total"), event.get("completed")
        if total and done is not None:
            pct = int(100 * done / total)
            if pct >= last_pct + 10:
                show(f"  {event.get('status', 'downloading')[:40]}: {pct}%")
                last_pct = pct
        if event.get("status") == "success":
            finished = True
    if not finished:
        raise ImportError_("The download ended without Ollama confirming success; run again to resume.")


# ------------------------------------------------------------ verify + wire
def smoke_test(host: str, tag: str) -> dict:
    cfg = llm_backend.load_config({"ALLERA_LLM_URL": host + "/v1", "ALLERA_LLM_MODEL": tag,
                                   "ALLERA_LLM_TIMEOUT": "600", "ALLERA_LLM_MAX_TOKENS": "1024"})
    result = llm_backend.ask(SMOKE_PROMPT, cfg)
    result["passed"] = SMOKE_EXPECT in result["answer"]
    return result


def write_outputs(out: Path, host: str, tag: str, receipt: dict) -> list[Path]:
    out.mkdir(parents=True, exist_ok=True)
    env = {"ALLERA_LLM_URL": host + "/v1", "ALLERA_LLM_MODEL": tag, "ALLERA_LLM_TIMEOUT": "600",
           "ALLERA_LLM_MAX_TOKENS": "1024"}
    cmd = out / "allera_llm.cmd"
    cmd.write_text("\r\n".join(f"set {k}={v}" for k, v in env.items()) + "\r\n", encoding="utf-8")
    ps1 = out / "allera_llm.ps1"
    ps1.write_text("\n".join(f'$env:{k} = "{v}"' for k, v in env.items()) + "\n", encoding="utf-8")
    rec = out / "model_receipt.json"
    rec.write_text(json.dumps(receipt, indent=2, ensure_ascii=False), encoding="utf-8")
    return [cmd, ps1, rec]


def run(size: str, host: str, out: Path, dry_run: bool, assume_yes: bool, skip_test: bool,
        say: Callable[[str], None] = print, ask_yes: Callable[[str], bool] | None = None) -> int:
    host = _require_loopback(host)
    if size.lower() in ("5b", "5", "5.0b"):
        raise ImportError_("There is no DeepSeek 5B. Official deepseek-r1 sizes: 1.5b, 7b, 8b, 14b, 32b, 70b, 671b. "
                           "Closest runnable choices: 1.5b or 7b (or 8b/14b with more RAM).")
    ram = free_ram_gb()
    if size == "auto":
        size = choose_size(ram)
    elif size not in DOWNLOAD_GB:
        raise ImportError_(f"Unsupported size '{size}'. Choose one of: auto, {', '.join(DOWNLOAD_GB)}.")
    tag, need = f"deepseek-r1:{size}", DOWNLOAD_GB[size]
    say(f"Plan: {tag}  (download ~{need} GB)  | free RAM: {'unknown' if ram is None else f'{ram:.1f} GB'}")
    if size != "1.5b" and ram is not None and ram < RAM_FOR_7B_GB:
        say(f"WARNING: only {ram:.1f} GB free RAM; {size} may be very slow or fail. 1.5b is safer.")
    if dry_run:
        say("Dry run: nothing downloaded.")
        return 0
    try:
        version = _get_json(host, "/api/version").get("version", "?")
    except ImportError_:
        raise
    say(f"Ollama reachable (version {version}).")
    present = installed_models(host)
    if tag not in present:
        if not has_disk_space(models_dir(), need):
            raise ImportError_(f"Not enough free disk space for {tag} (need ~{need * 1.5:.1f} GB free in {models_dir()}).")
        if not assume_yes and not (ask_yes or (lambda q: input(q + " [y/N] ").strip().lower() == "y"))(
                f"Download {tag} (~{need} GB) now?"):
            say("Cancelled.")
            return 1
        say(f"Pulling {tag} (Ollama verifies each blob's SHA-256 digest)...")
        pull(host, tag, say)
        present = installed_models(host)
        if tag not in present:
            raise ImportError_("Ollama reports success but the model is not listed; run `ollama list` to check.")
    else:
        say(f"{tag} is already installed.")
    info = present[tag]
    try:
        details = _post_json(host, "/api/show", {"model": tag}).get("details", {})
    except ImportError_:
        details = {}
    receipt = {"tag": tag, "digest": info.get("digest"), "size_bytes": info.get("size"),
               "parameter_size": details.get("parameter_size"), "quantization": details.get("quantization_level"),
               "family": details.get("family"), "imported_at": time.strftime("%Y-%m-%d %H:%M:%S"),
               "verified_by": "Ollama blob SHA-256 digests; ALLERA smoke test below"}
    if not skip_test:
        say("Smoke test (a CPU can take a minute or more)...")
        result = smoke_test(host, tag)
        receipt["smoke_test"] = {"prompt": SMOKE_PROMPT, "answer": result["answer"][:200], "passed": result["passed"],
                                 "latency_s": result["latency_s"], "reasoning_chars_removed": result["reasoning_chars_removed"]}
        say(f"  answer: {result['answer'][:80]!r}  passed={result['passed']}  latency={result['latency_s']}s")
        if not result["passed"]:
            write_outputs(out, host, tag, receipt)
            raise ImportError_("Smoke test FAILED: the model did not answer 17*3 correctly. Receipt saved; do not rely on it.")
    files = write_outputs(out, host, tag, receipt)
    say("Wrote: " + ", ".join(str(p) for p in files))
    say("Claude Desktop: add this under your allera server entry:")
    say(json.dumps({"env": {"ALLERA_LLM_URL": host + "/v1", "ALLERA_LLM_MODEL": tag,
                            "ALLERA_LLM_TIMEOUT": "600", "ALLERA_LLM_MAX_TOKENS": "1024"}}, indent=2))
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Import DeepSeek-R1 via Ollama and wire it to ALLERA")
    parser.add_argument("--size", default="auto")
    parser.add_argument("--host", default="http://127.0.0.1:11434")
    parser.add_argument("--out", default=".")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--yes", action="store_true")
    parser.add_argument("--skip-test", action="store_true")
    args = parser.parse_args(argv)
    try:
        return run(args.size, args.host, Path(args.out), args.dry_run, args.yes, args.skip_test)
    except (ImportError_, llm_backend.LLMBackendError) as exc:
        print(f"ERROR: {exc}")
        return 2


if __name__ == "__main__":
    sys.exit(main())
