# سجل التجارب الفعلية للمهارات (2026-11-29)

كل مهارة شُغّلت مرة على مهمة حقيقية. ما لم يرد له دليل هنا فلم يُجرَّب.

| المهارة | المهمة الحقيقية | الأداة أو المصدر | النتيجة | الدليل |
|---|---|---|---|---|
| `allera-execution` | تنفيذ خطة هذا الطلب: خطوات مرقمة، تحقق بعد كل خطوة | الجلسة كلها | أُغلقت كل خطوة بدليل، والخطوات المعلّقة معلنة | خرج الأوامر في الجلسة |
| `allera-prompt-master` | تشخيص "أنجز كل ما لم يتم" بقائمة الأنماط الـ13 | `MERGED_RULES.md` القسم 1 | تحوّل الطلب إلى بنود قابلة للقياس، ولكل بند معيار ثنائي. بند المفتاح سُئل عنه عبر النموذج الآمن | رُفض المفتاح، وسُجّل |
| `allera-playbooks` | مراجعة `tools/validate_skills.py` بقائمة Google للمراجعة | `playbooks.md` القسم 1 | لا مانع. الأداة تفعل شيئاً واحداً، وتعلن الفشل برمز خروج | `skills=14 failures=0` |
| `allera-compare-and-decide` | اختيار مصدر وثائق المكتبات | `METHOD.md` | Context7 أولاً، وFirecrawl احتياطاً | D-015 |
| `allera-connector-router` | "وثائق Next.js": أي موصل أولاً؟ | ترتيب الجدول في المهارة | Context7 لأنه متصل، ثم Firecrawl | اتصال Context7 بأدواته |
| `allera-web-research` | عمق "عميق": سعر Brave | صفحة brave.com/search/api المجلوبة من المصدر | السعر الرسمي: $5 لكل 1000 طلب، و$5 رصيد شهري. رقم "$18" في الصفحة نتيجة معيار Brave الخاص وليس سعر الطلب | نص الصفحة الرسمية |
| `allera-github-import` | صحة مستودعات Prompt Master، بحث فقط دون استنساخ | `gh api search/repositories` | 5 نتائج بالترخيص وآخر دفع وعدد النجوم. الأول MIT، ودفعه الأخير 2026-10-22 | JSON من GitHub search |
| `allera-hf-import` | بحث نموذج صغير دون تحميل | واجهة Hub العامة | `Qwen/Qwen2.5-0.5B-Instruct`: Apache-2.0، safetensors، غير محجوب، 3.46 مليون تنزيل | JSON من huggingface.co/api |
| `allera-mcp-hub` | فحص Playwright وContext7 قبل التسجيل | عميل SDK عبر stdio وHTTP | Playwright 0.0.86: 25 أداة، وتنقّل ناجح. Context7: أداتان | خرج الاختبار، exit 0 |
| `allera-mistake-ledger` | بحث الخطأ السابق عند مهمة "نسب شركة لمنتج" | `grep` على `mistakes.jsonl` | عاد M-0004 وقاعدته | السطر المسترجع |
| `allera-safe-workspace` | فحص مسودة فيها مفتاحان اصطناعيان | `scan_text` و`redact` من النواة | اكتُشف النوعان، والتنقيح لم يُبقِ أي قيمة حرفية | `aws_access_key`، `provider_token`، `redacted ... False` |
| `allera-skill-forge` | التحقق من مهارات الإنشاء بالأداة الجديدة | `tools/validate_skills.py` | 14 من 14 تنجح، والاسم يساوي اسم المجلد في كل منها | خرج الأداة |
| `allera-code-engineering` | إعادة إنتاج الاختبارات قبل الإقرار | pytest و`selftest` في نسخة معزولة | 37/37 و34/34 | خرج الاختبارين |
| `allera-app-builder` | صفحة حالة ALLERA، وفحص عرض 390px | Playwright على Chromium المثبّت | `scrollWidth = clientWidth = 390`، والاتجاه RTL، والصورة محمّلة، وصفر أخطاء في وحدة التحكم | `site/preview-390.png` |

## ما لم يُجرَّب بعد (ولماذا)
- **`allera-web-research` بمحرك Brave:** المفتاح مرفوض، فلم يُستدعَ Brave API.
- **`allera-mcp-hub` داخل Claude Code:** Playwright وContext7 وخادم ALLERA مسجّلة في `.mcp.json` وتعمل باتصال SDK. لكن الجلسة الحالية لا تملك أدواتها، وقد تطلب Claude Code موافقتك على خوادم المشروع قبل ظهورها.
- **`allera-hf-import` بتحميل نموذج:** لم يُطلب تحميل، فلم يُنفَّذ، وتبقى مرحلة التحميل والإيصال مُختبرة نظرياً فقط.

## تجارب الاستقلالية (SO-7)، 2026-11-30
| الاختبار | الأداة | النتيجة | الدليل |
|---|---|---|---|
| تنفيذ النواة في بيئة فارغة تماماً | `env -i` بلا أي متغير موروث | 34/34 تنجح بلا أي مفتاح | خرج `selftest` |
| بحث بلا مفاتيح | مزوّدات النواة (Crossref وGitHub) | نتائج فعلية، بلا توكن | `counts: reliable 2, unofficial 4` |
| توليد محلي مباشر، بلا ترويسة Authorization | نموذج Qwen2.5-1.5B عبر 127.0.0.1 | ردّ عربي صحيح في 1.7 ثانية | استجابة HTTP |
| توليد عبر عميل النواة `llm_backend.ask` | `ALLERA_LLM_URL` و`ALLERA_LLM_MODEL` فقط | دالة بايثون في 8 ثوانٍ، ووسم `model-generated; not verified by ALLERA` | خرج `ask` |
| تحقق من كود النموذج بالتنفيذ | تنفيذ الدالة الناتجة مع اختبارات | `EXECUTED_OK`، exit 0 | خرج التنفيذ |
| تكامل موصل ALLERA الحي | `allera_status` و`allera_calculate` و`allera_scan_secrets` | الحاسبة: 58 (صحيح)، والفاحص يلتقط الرمز، والوضع `offline-local` بلا `external_api` | مخرجات الأدوات |
| `allera_ask` الحي | موصل ALLERA في هذه الجلسة | رُفض بلا خطأ صامت لأن العملية بدأت قبل إضافة متغيرات النموذج إلى `.mcp.json`. سيعمل بعد إعادة فتح الجلسة | رسالة الخطأ الصريحة |

النموذج المحلي: `allera/models/qwen2.5-1.5b-instruct-q4_k_m.gguf`، رخصة Apache-2.0، بلا رمز وصول، مع إيصال SHA-256 في `allera/models/qwen2.5-1.5b-instruct-q4_k_m.receipt.json`. التشغيل: `allera/tools/start_local_llm.sh`.
