#!/usr/bin/env bash
# يطبع البنود الدائمة (SO) من محضر الجلسة. يُستدعى من خطاف UserPromptSubmit في كل طلب (SO-1).
set -u
DIR="$(cd "$(dirname "$0")/.." && pwd)"
MIN="$DIR/SESSION_MINUTES.md"
if [ ! -f "$MIN" ]; then
  echo "[ALLERA SO] محضر الجلسة غير موجود: allera/SESSION_MINUTES.md. نفّذ SO-1 بالقواعد المعروفة ثم أبلغ."
  exit 0
fi
echo "[ALLERA standing orders — ملزمة طوال الجلسة]"
awk '/^## البنود الدائمة/{on=1; next} /^## /{on=0} on' "$MIN"
echo "[SO-1] طبّق allera-prompt-master قبل أي فعل وقبل أي تسليم."
