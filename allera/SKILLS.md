# فهرس مهارات ALLERA

كل مهارة في `.claude/skills/<name>/SKILL.md`، واسم المجلد يساوي `name`. التحقق بـ `tools/validate_skills.py`.

| المهارة | الغرض | متى تُستخدم | الحالة |
|---|---|---|---|
| `allera-execution` | حلقة التنفيذ الفوري: فهم ← خطوة ← تحقق ← تقرير | أي طلب تنفيذ | انظر `TRIAL_RUNS.md` |
| `allera-compare-and-decide` | مقارنة المرشحين وإقرار الأفضل بالمنهج المسجّل | أي اختيار | انظر `TRIAL_RUNS.md` |
| `allera-code-engineering` | كتابة الكود وإصلاحه واختباره بفروقات صغيرة | أي تعديل على كود | انظر `TRIAL_RUNS.md` |
| `allera-app-builder` | بناء موقع أو تطبيق من البداية للتشغيل | "ابنِ ..." | انظر `TRIAL_RUNS.md` |
| `allera-github-import` | البحث في GitHub وتقييم الصحة والترخيص | أي طلب من GitHub | انظر `TRIAL_RUNS.md` |
| `allera-hf-import` | Hugging Face: نماذج وبيانات ومساحات بإيصال وفحص سلامة | أي طلب من Hugging Face | انظر `TRIAL_RUNS.md` |
| `allera-mcp-hub` | اكتشاف خوادم MCP وفحصها وتسجيلها بأقل صلاحية | إضافة موصل أو تقييمه | انظر `TRIAL_RUNS.md` |
| `allera-connector-router` | اختيار الموصل المناسب بترتيب ثابت | قبل أي فعل خارجي | انظر `TRIAL_RUNS.md` |
| `allera-skill-forge` | إنشاء المهارات وتطويرها واستيرادها بعد المراجعة | "أنشئ مهارة" | انظر `TRIAL_RUNS.md` |
| `allera-web-research` | بحث بأربعة أعماق: خفيف، متوسط، عميق، شامل تراكمي | أي سؤال يحتاج مصادر | انظر `TRIAL_RUNS.md` |
| `allera-mistake-ledger` | منع تكرار الأخطاء وتسجيل التصحيحات | بداية كل مهمة غير بسيطة | انظر `TRIAL_RUNS.md` |
| `allera-safe-workspace` | حدود الملفات، فحص الأسرار، اللقطات، بوابة الموافقة | قبل الكتابة أو الإرسال | انظر `TRIAL_RUNS.md` |
| `allera-prompt-master` | الطبقة التلقائية من Prompt Master: تشخيص، نية، بوابة تسليم | **كل طلب**، تلقائياً | انظر `TRIAL_RUNS.md` |
| `allera-playbooks` | ممارسة أكبر الشركات الأمريكية الرائدة لكل موقف (13 موقفاً) | قبل أي فعل في موقف مذكور | انظر `TRIAL_RUNS.md` |

السجل المؤرّخ للتجارب في `TRIAL_RUNS.md`. الحالة الحية للبناء في `allera/app/status.generated.json`.

## سجل التغييرات
- 2026-11-29: الإصدار الأول. 12 مهارة، وسجل موصلات، ومنهج مقارنة، وسجل مصادر، وخريطة أجزاء، وسجل أخطاء مبدئي.
- 2026-11-29 (تحديث): إضافة `allera-prompt-master` و`allera-playbooks`، ودمج Prompt Master 1.8.2 (MIT)، وكتيّب المواقف، وسياسة الجهد (D-008).
- 2026-11-29 (تحديث ثانٍ): تجريب كل مهارة على مهمة حقيقية (`TRIAL_RUNS.md`)، وتحديث الرخصة في `allera-github-import`، وإضافة الموقفين 12 و13.
