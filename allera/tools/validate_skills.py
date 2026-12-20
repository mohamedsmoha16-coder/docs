#!/usr/bin/env python3
"""يتحقق من كل مهارة ALLERA: frontmatter يُحلَّل كـ YAML، واسم المهارة يساوي اسم المجلد، ووصف كافٍ.
الخروج برمز 1 عند أي فشل. يُشغَّل قبل تسليم أي مهارة (allera-skill-forge)."""
import glob
import os
import re
import sys

import yaml

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
PATTERN = os.path.join(ROOT, ".claude", "skills", "allera-*", "SKILL.md")
FRONT = re.compile(r"^---\n(.*?)\n---\n", re.S)

failures = 0
files = sorted(glob.glob(PATTERN))
for path in files:
    folder = os.path.basename(os.path.dirname(path))
    text = open(path, encoding="utf-8").read()
    match = FRONT.match(text)
    problems = []
    if not match:
        problems.append("لا يوجد frontmatter")
        meta = {}
    else:
        try:
            meta = yaml.safe_load(match.group(1)) or {}
        except yaml.YAMLError as exc:
            problems.append("YAML غير صالح: " + str(exc).splitlines()[0])
            meta = {}
    if meta:
        if meta.get("name") != folder:
            problems.append(f"name={meta.get('name')!r} لا يساوي اسم المجلد {folder!r}")
        desc = meta.get("description")
        if not isinstance(desc, str) or len(desc) < 40:
            problems.append("description ناقص أو قصير")
    status = "OK  " if not problems else "FAIL"
    print(f"{status} {folder}" + ("" if not problems else " :: " + " | ".join(problems)))
    failures += 1 if problems else 0

print(f"skills={len(files)} failures={failures}")
sys.exit(1 if failures or not files else 0)
