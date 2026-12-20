# مشاريع المهندس محمد في الريبو ده

الريبو ده نسخة (fork) من `github/docs`، يعني أغلب الملفات هنا بتاعة موقع توثيق GitHub نفسه ومش بتاعتنا.
المشاريع بتاعتنا هي الفولدرات دي بس:

| الفولدر | إيه هو | آخر نسخة اتجمعت من |
|---|---|---|
| `dske-for-you/` | تطبيق المكان (عملاء، استقبال، مالك، Dev) + سيرفر المكان والراوتر | فرع `ccr-d78e9c33-0k1uk5` (S28، 30 نوفمبر 2026) |
| `allera/` + `.claude/skills/allera-*` + `.mcp.json` | ALLERA: المراحل 0 لـ 3 ونواة الأندرويد | فرع `claude/allera-personal-assistant-bot-kcr3zd` (5 ديسمبر 2026) |
| `repair-engine/` | محرك الإصلاح v4.0.0 في ملف واحد (`export-assets` بيطلّع باقي الملفات) | فرع `ccr-9b510378-aek8vw` (30 نوفمبر 2026) |

كود لعبة The United kingas وبوت Fury King **مش** في الريبو ده.

## تشغيل التستات
- `repair-engine`: `python mcp_cumulative_repair_engine.py export-assets` وبعدين `cd build && pytest`، أو `python mcp_cumulative_repair_engine.py ci`.
- `allera`: `pytest allera/core allera/app/tests` و `python allera/tools/validate_skills.py`.
- `dske-for-you`: `cd dske-for-you && pnpm install && pnpm test && pnpm check`.
