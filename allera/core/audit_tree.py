"""Find Python files damaged by a secret-masking filter ('***' pasted into code).

Read-only: never modifies anything.   Usage:  python audit_tree.py PATH
"""
from __future__ import annotations

import sys
import tokenize
from pathlib import Path


def stray_stars(path: Path) -> bool:
    with open(path, "rb") as fh:
        try:
            toks = list(tokenize.tokenize(fh.readline))
        except (tokenize.TokenError, SyntaxError):
            return False
    return any(a.type == tokenize.OP and a.string == "**" and b.type == tokenize.OP
               and b.string == "*" and a.end == b.start for a, b in zip(toks, toks[1:]))


def main(root: str) -> int:
    damaged = []
    files = list(Path(root).rglob("*.py"))
    for p in files:
        text = p.read_bytes().decode("utf-8", "replace").replace("\r\n", "\n")
        try:
            compile(text, str(p), "exec")
            problem = "stray '***'" if stray_stars(p) else None
        except SyntaxError as exc:
            problem = f"SyntaxError line {exc.lineno}: {exc.msg}"
        if problem:
            damaged.append((p, problem))
    print(f"scanned {len(files)} .py files; damaged: {len(damaged)}")
    for p, problem in damaged:
        print(f"  {p}  ->  {problem}")
    print("\nNote: a SyntaxError can also mean code newer than THIS Python; run with the Python the project uses.")
    return 1 if damaged else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else "."))
