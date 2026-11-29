#!/usr/bin/env bash
# SO-3: يفحص المصدر المنشور لـ Prompt Master ويقارنه بالإصدار المُدمج. لا يطبّق أي تغيير تلقائياً.
# التطبيق يتم بعد المراجعة وفق SO-2 و SO-3. الفشل في الشبكة لا يوقف الجلسة.
set -u
DIR="$(cd "$(dirname "$0")/.." && pwd)"
META="$DIR/prompt-master/VERSION.json"
SRC="$(python3 -c "import json,sys; print(json.load(open(sys.argv[1]))['source_url'])" "$META" 2>/dev/null)"
OLD="$(python3 -c "import json,sys; print(json.load(open(sys.argv[1]))['sha256'])" "$META" 2>/dev/null)"
TMP="$(mktemp)"
trap 'rm -f "$TMP"' EXIT
if ! curl -sSL --max-time 8 -o "$TMP" "$SRC" 2>/dev/null || [ ! -s "$TMP" ] || ! head -1 "$TMP" | grep -q '^---'; then
  echo "[PM-SYNC] تعذر الوصول إلى المصدر الآن. الإصدار المُدمج هو الأحدث المعروف. يُعاد الفحص قبل التسليم (SO-3)."
  exit 0
fi
NEW="$(sha256sum "$TMP" | cut -d' ' -f1)"
HDR="$(grep -m1 '^version:' "$TMP" | sed 's/^version: *//')"
if [ "$NEW" = "$OLD" ]; then
  echo "[PM-SYNC] مطابق: الإصدار المُدمج يطابق المصدر (header ${HDR:-?}). لا حاجة لإعادة التجميع."
else
  echo "[PM-SYNC] تغيّر المصدر (header ${HDR:-?}). يُعاد التجميع وفق SO-3 قبل أول تسليم، ثم يُحدَّث VERSION.json بعد المراجعة."
fi
