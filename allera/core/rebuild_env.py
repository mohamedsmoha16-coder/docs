"""Rebuild a clean virtual environment and PROVE it is undamaged.

Your original gpu_venv cannot be repaired in place: its pyvenv.cfg and 16 library files were
altered by a secret-masking filter. This creates a fresh venv, installs the exact original
package versions plus ALLERA's requirements, then verifies every installed file against the
SHA-256 hashes pip recorded (verify_record.py) and scans for damaged source (audit_tree.py).

Usage:  python rebuild_env.py [--dir venv_clean]
"""
from __future__ import annotations

import argparse
import subprocess
import sys
import venv
from pathlib import Path

HERE = Path(__file__).resolve().parent


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dir", default="venv_clean")
    args = parser.parse_args()
    target = Path(args.dir).resolve()
    print(f"Creating {target} with Python {sys.version.split()[0]} ...")
    venv.EnvBuilder(with_pip=True, clear=False).create(target)
    py = target / ("Scripts/python.exe" if sys.platform == "win32" else "bin/python")
    for req in ("requirements.lock.txt", "requirements.txt"):
        print(f"Installing {req} ...")
        done = subprocess.run([str(py), "-m", "pip", "install", "--disable-pip-version-check", "-q", "-r", str(HERE / req)])
        if done.returncode:
            print(f"pip failed on {req}")
            return 1
    purelib = subprocess.run([str(py), "-c", "import sysconfig;print(sysconfig.get_paths()['purelib'])"],
                             capture_output=True, text=True, check=True).stdout.strip()
    print("\nVerifying every installed file against pip's recorded SHA-256 hashes ...")
    a = subprocess.run([str(py), str(HERE / "verify_record.py"), purelib])
    print("\nScanning for damaged source files ...")
    b = subprocess.run([str(py), str(HERE / "audit_tree.py"), purelib])
    ok = a.returncode == 0 and b.returncode == 0
    print("\nRESULT:", "CLEAN - environment verified" if ok else "PROBLEMS FOUND - see above")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
