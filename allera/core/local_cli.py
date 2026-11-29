"""Command-line access to ALLERA's bounded offline capabilities."""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from offline_assistant import OfflineAssistant


def load_manus_context(path_text: str) -> list[dict]:
    path = Path(path_text).expanduser()
    if path.is_symlink() or not path.is_file():
        raise ValueError("context file must be an existing regular file, not a symlink")
    if path.stat().st_size > 1_000_000:
        raise ValueError("context file exceeds the 1 MB limit")
    payload = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(payload, dict) or not isinstance(payload.get("items"), list):
        raise ValueError('context JSON must have the form {"items": [{"title", "source_id", "content"}]}')
    return payload["items"]


def main() -> int:
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="backslashreplace")
        except (AttributeError, OSError):
            pass
    parser = argparse.ArgumentParser(description="ALLERA local-only assistant; no model/API calls")
    parser.add_argument("--prompt", help="Run one local request and exit")
    parser.add_argument("--db-path", help="Optional local SQLite file path")
    parser.add_argument("--context-file", help="Optional JSON evidence file supplied by Manus; read-only and ephemeral")
    args = parser.parse_args()
    engine = OfflineAssistant(db_path=args.db_path)
    try:
        manus_context = load_manus_context(args.context_file) if args.context_file else None
    except (OSError, UnicodeError, json.JSONDecodeError, ValueError) as exc:
        print(json.dumps({"error": str(exc), "local_only": True}, ensure_ascii=False), file=sys.stderr)
        return 2

    if args.prompt is not None:
        try:
            print(json.dumps(engine.process(args.prompt, manus_context=manus_context), ensure_ascii=False, indent=2))
            return 0
        except (ValueError, TypeError) as exc:
            print(json.dumps({"error": str(exc), "local_only": True}, ensure_ascii=False), file=sys.stderr)
            return 2

    print("ALLERA local-only mode. Enter status, calc ..., remember key=value, recall key, history key, or exit.")
    while True:
        try:
            prompt = input("ALLERA> ")
        except (EOFError, KeyboardInterrupt):
            print()
            break
        if prompt.strip().casefold() in {"exit", "quit", "خروج"}:
            break
        try:
            print(json.dumps(engine.process(prompt, manus_context=manus_context), ensure_ascii=False, indent=2))
        except (ValueError, TypeError) as exc:
            print(json.dumps({"error": str(exc), "local_only": True}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
