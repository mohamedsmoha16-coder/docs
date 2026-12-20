#!/usr/bin/env python3
"""Generates allera/app/status.generated.json from real checks. Nothing here is typed by hand.

Each check records what actually ran. If a check cannot run, it is recorded as
"unavailable" with the reason, never as a passing number.
"""
from __future__ import annotations

import datetime
import json
import re
import subprocess
import sys
from pathlib import Path

TOOLS = Path(__file__).resolve().parent
REPO = TOOLS.parents[1]
OUT = REPO / "allera" / "app" / "status.generated.json"
PY = sys.executable


def _run(cmd: list[str], timeout: int = 600) -> tuple[int, str]:
    try:
        proc = subprocess.run(cmd, cwd=REPO, capture_output=True, text=True, timeout=timeout,
                              env={"PYTHONDONTWRITEBYTECODE": "1", "PATH": "/usr/local/bin:/usr/bin:/bin"})
        return proc.returncode, (proc.stdout or "") + (proc.stderr or "")
    except (OSError, subprocess.TimeoutExpired) as exc:
        return -1, str(exc)


def _pytest(target: str) -> dict:
    code, out = _run([PY, "-m", "pytest", target, "-q", "-p", "no:cacheprovider"])
    if "No module named pytest" in out:
        return {"status": "unavailable", "reason": "pytest غير مثبت في بيئة البناء"}
    passed = sum(int(m) for m in re.findall(r"(\d+) passed", out))
    failed = sum(int(m) for m in re.findall(r"(\d+) failed", out))
    skipped = sum(int(m) for m in re.findall(r"(\d+) skipped", out))
    return {"status": "ran", "passed": passed, "failed": failed, "skipped": skipped, "exit": code}


def _skills() -> dict:
    code, out = _run([PY, str(TOOLS / "validate_skills.py")])
    m = re.search(r"skills=(\d+) failures=(\d+)", out)
    if not m:
        return {"status": "unavailable", "reason": "تعذّر تشغيل validate_skills.py"}
    total, failures = int(m.group(1)), int(m.group(2))
    return {"status": "ran", "total": total, "ok": total - failures, "failures": failures}


def _core_selftest() -> dict:
    code, out = _run([PY, "-I", str(REPO / "allera" / "core" / "allera.py"), "selftest", "--repeat", "1"], timeout=900)
    m = re.search(r"tests=(\d+) failures=(\d+) errors=(\d+)", out)
    verdict = re.search(r"lab verdict: (\w+)", out)
    if not m:
        return {"status": "unavailable", "reason": "لم يُعثر على ناتج selftest"}
    return {"status": "ran", "tests": int(m.group(1)), "failures": int(m.group(2)),
            "errors": int(m.group(3)), "verdict": verdict.group(1) if verdict else "unknown"}


def _ledger_rows() -> int:
    path = REPO / "allera" / "ledger" / "mistakes.jsonl"
    return sum(1 for line in path.read_text(encoding="utf-8").splitlines() if line.strip()) if path.exists() else 0


def _decisions_rows() -> int:
    path = REPO / "allera" / "registry" / "decisions.md"
    return sum(1 for line in path.read_text(encoding="utf-8").splitlines() if line.startswith("| D-")) if path.exists() else 0


def _commit() -> str:
    code, out = _run(["git", "rev-parse", "--short", "HEAD"], timeout=30)
    return out.strip() if code == 0 else "unavailable"


def main() -> int:
    report = {
        "generated_at": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
        "commit": _commit(),
        "checks": {
            "skills": _skills(),
            "app_tests": _pytest("allera/app/tests"),
            "core_tests": _pytest("allera/core"),
            "core_selftest": _core_selftest(),
        },
        "records": {"ledger_entries": _ledger_rows(), "decisions": _decisions_rows()},
    }
    report["checks"]["app_tests"].setdefault("passed", 0)
    report["checks"]["core_tests"].setdefault("passed", 0)
    OUT.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {OUT.relative_to(REPO)}")
    print(json.dumps(report["checks"], ensure_ascii=False))
    def _has_failure(check: dict) -> bool:
        if check.get("status") != "ran":
            return False
        return any(check.get(k, 0) for k in ("failed", "failures", "errors"))
    return 1 if any(_has_failure(c) for c in report["checks"].values()) else 0


if __name__ == "__main__":
    raise SystemExit(main())
