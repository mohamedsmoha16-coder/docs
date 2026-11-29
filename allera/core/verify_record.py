"""Integrity check for an installed Python environment using pip's own RECORD hashes.

Every installed package lists the SHA-256 of each of its files in <pkg>.dist-info/RECORD.
Any file whose bytes differ from that hash was modified after installation, including
SILENT corruption (e.g. a digit string replaced by asterisks) that still parses as Python.

Read-only. Usage:  python verify_record.py PATH_TO_site-packages
"""
from __future__ import annotations

import base64
import csv
import hashlib
import sys
from pathlib import Path


def _digest(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return base64.urlsafe_b64encode(h.digest()).rstrip(b"=").decode("ascii")


def verify(site: Path) -> dict:
    modified, missing, checked, packages = [], [], 0, 0
    for record in sorted(site.glob("*.dist-info/RECORD")):
        packages += 1
        pkg = record.parent.name[: -len(".dist-info")]
        with open(record, newline="", encoding="utf-8") as fh:
            for row in csv.reader(fh):
                if len(row) < 3 or not row[1].startswith("sha256="):
                    continue  # RECORD itself, .pyc and unhashed entries
                rel, want = row[0], row[1].split("=", 1)[1]
                target = (site / rel)
                if not target.exists():
                    missing.append((pkg, rel))
                    continue
                checked += 1
                if _digest(target) != want:
                    modified.append((pkg, rel))
    return {"packages": packages, "files_checked": checked, "modified": modified, "missing": missing}


def main(argv: list[str]) -> int:
    if len(argv) != 2 or not Path(argv[1]).is_dir():
        print("usage: python verify_record.py PATH_TO_site-packages")
        return 2
    r = verify(Path(argv[1]))
    print(f"packages: {r['packages']}  hashed files checked: {r['files_checked']}")
    print(f"MODIFIED after install: {len(r['modified'])}   MISSING: {len(r['missing'])}")
    by_pkg: dict[str, int] = {}
    for pkg, _ in r["modified"]:
        by_pkg[pkg] = by_pkg.get(pkg, 0) + 1
    for pkg, n in sorted(by_pkg.items(), key=lambda kv: -kv[1]):
        print(f"  {pkg}: {n} modified file(s)")
    for pkg, rel in r["modified"][:15]:
        print(f"    - {rel}")
    if len(r["modified"]) > 15:
        print(f"    ... and {len(r['modified']) - 15} more")
    return 1 if (r["modified"] or r["missing"]) else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
