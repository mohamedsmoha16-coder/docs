"""Check your Claude Desktop setup the way Claude Desktop uses it.

Reads claude_desktop_config.json, validates the 'allera' entry, launches the configured
command (from a neutral working directory, like a desktop app would) and performs a real
MCP handshake, then calls allera_status.

Usage:  python verify_install.py [--config PATH] [--server allera]
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import sys
import tempfile
from pathlib import Path

import anyio
from mcp.client.client import Client
from mcp.client.stdio import StdioServerParameters


def default_config() -> Path:
    if sys.platform == "win32":
        return Path(os.environ.get("APPDATA", "")) / "Claude" / "claude_desktop_config.json"
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Application Support" / "Claude" / "claude_desktop_config.json"
    return Path.home() / ".config" / "Claude" / "claude_desktop_config.json"


def check_config(path: Path, server: str) -> tuple[list[str], dict | None]:
    """Return (problems, entry). Problems are plain-language and actionable."""
    if not path.is_file():
        return [f"Config file not found: {path}"], None
    try:
        data = json.loads(path.read_text(encoding="utf-8-sig"))  # tolerate the BOM Windows editors add
    except (ValueError, UnicodeError) as exc:
        return [f"Config is not valid JSON ({exc}). Check commas and that backslashes in paths are doubled (\\\\)."], None
    entry = (data.get("mcpServers") or {}).get(server) if isinstance(data, dict) else None
    if not isinstance(entry, dict):
        return [f"No mcpServers.{server} entry in the config."], None
    problems = []
    command, args, env = entry.get("command"), entry.get("args", []), entry.get("env", {})
    if not isinstance(command, str) or not command:
        problems.append("'command' must be a non-empty string.")
    elif not (shutil.which(command) or Path(command).is_file()):
        problems.append(f"Command not found: {command!r}. Use the full path to python.exe if it is not on PATH.")
    if not isinstance(args, list) or not all(isinstance(a, str) for a in args):
        problems.append("'args' must be a list of strings.")
    else:
        for a in args:
            if a.lower().endswith(".py") and not Path(a).is_file():
                problems.append(f"Script not found: {a}")
    if not isinstance(env, dict) or not all(isinstance(k, str) and isinstance(v, str) for k, v in env.items()):
        problems.append("'env' must map strings to strings.")
    return problems, (None if problems else entry)


async def handshake(entry: dict) -> dict:
    env = dict(os.environ)
    env.pop("ALLERA_LLM_URL", None)
    env.update(entry.get("env", {}))
    params = StdioServerParameters(command=entry["command"], args=entry.get("args", []), env=env,
                                   cwd=tempfile.mkdtemp())          # neutral cwd, like a desktop app
    with anyio.fail_after(60):
        async with Client(params) as client:
            tools = [t.name for t in (await client.list_tools()).tools]
            status = (await client.call_tool("allera_status", {})).structured_content
            return {"protocol": client.protocol_version, "tools": tools, "status": status}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--config", default=str(default_config()))
    parser.add_argument("--server", default="allera")
    args = parser.parse_args(argv)
    problems, entry = check_config(Path(args.config), args.server)
    if problems:
        print("CONFIG PROBLEMS:")
        for p in problems:
            print("  -", p)
        return 1
    try:
        info = anyio.run(handshake, entry)
    except Exception as exc:  # any launch/handshake failure is a failed install
        print(f"HANDSHAKE FAILED: {type(exc).__name__}: {str(exc)[:300]}")
        return 1
    backend = info["status"].get("llm_backend", {})
    print(f"OK  protocol {info['protocol']}  tools: {len(info['tools'])}  server {info['status'].get('server_version')}")
    print("LLM backend:", "configured -> " + str(backend.get("model")) if backend.get("configured") else "not configured")
    return 0


if __name__ == "__main__":
    sys.exit(main())
