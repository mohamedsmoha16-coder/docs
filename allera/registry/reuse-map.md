# خريطة الأجزاء المُعاد استخدامها من الملفات الثلاثة

الملفات المرفوعة (ولم تُنسخ كاملةً إلى المستودع):
- `allera_merged.zip`: الأحدث والأكمل، ويضم `allera.py` (2382 سطراً)، و`allera_mcp_server.py`، والاختبارات.
- `allera_final.zip`: نسخة سابقة (`allera_fixed/`)، وأهم ما فيها `offline_assistant.py` وتقرير CONFORMANCE.
- `allera.zip`: `allera.py` مستقل (v1.1.0). الفرق بينه وبين الموجود في المدمج: مرحلة تحقق ذاتي إضافية وتعديلات.

## نتائج الاختبار التاريخية (قبل حذف الوحدات بقرار D-026)
الأرقام أدناه تاريخية. الحالة الحية في `allera/app/status.generated.json`.
| الاختبار | النتيجة | البيئة |
|---|---|---|
| `python -I allera.py selftest --repeat 1` | **34/34 PASS** (~15 ثانية) | Python 3.13.18 |
| `pytest` (خادم MCP + النواة، 37 اختباراً) | **37 passed** (~11 ثانية) | بيئة افتراضية مؤقتة، `mcp>=2.3,<3` |
| `simulator/` | حُذف بقرار D-026 | — |

## الأجزاء المُختارة للاستخدام
| الجزء | الموقع في `allera.py` | وظيفته | يُستخدم في المهارة |
|---|---|---|---|
| `ApprovalGate` + `make_responder` | السطور 107–139 | بوابة موافقة صريحة للأفعال الخطرة | `allera-safe-workspace`، `allera-execution` |
| `SnapshotStore` | 141 | لقطة قبل أي تعديل مع إمكانية الاسترجاع | `allera-safe-workspace`، `allera-code-engineering` |
| `scan_text` · `redact` · `scan_tree` · `luhn_ok` | 198–237 | فحص الأسرار والبيانات الشخصية وبطاقات الدفع، وتنقيح قبل العرض | `allera-safe-workspace` |
| `safe_path` · `PROTECTED_PARTS` · `Workspace` | 503–655 | حدود المساحة، ومنع المسارات الحساسة (`.env`، `secrets/`، `.git`) | `allera-safe-workspace` |
| `validate_sources` (تصنيف official/reliable/unofficial) | 289 | التحقق من قائمة المصادر ووزنها | `allera-web-research` |
| `check_claims` | 271 | وضع علامة على الادعاءات المبالغ فيها تلقائياً | `allera-execution`، `allera-web-research` |
| `decompose` · `TaskStore` | 657–714 | تفكيك الطلب إلى مهام، وحفظها بحالتها | `allera-execution` |
| `Lessons` (JSONL) | 716 | سجل دروس قابل للبحث | `allera-mistake-ledger` (البنية نفسها) |
| `Router` · `ModelAdapter` · `build_router` | 830–900 | استبدال المحرك اللغوي دون تغيير المهارات | موجّه المحرك (قيد البناء) |
| مزوّدات البحث بلا مفاتيح: `_github` · `_huggingface` · `_crossref` · `_arxiv` · `_stackoverflow` · `_hackernews` | 961–1020 | بحث وصفي دون مفاتيح، مفيد لمستوى "الاستكشاف الشامل" | `allera-web-research`، `allera-github-import` |
| `allera_mcp_server.py` (20 أداة) | الملف كاملاً | خادم MCP للقراءة الآمنة، والكتابة اختيارية بعلم تشغيل | `allera-mcp-hub` |
| `llm_backend.py` | الملف كاملاً | عميل OpenAI-compatible مُحصَّن | موجّه المحرك (إن اخترنا خادماً محلياً) |

## لم يُعَد استخدامه الآن (ولماذا)
- `gen7_engine.py` و`gen7_serve.py`: تقرير الدمج يقول إنها جدولة فقط، ولا حاجة لها في الجاهزية.
- `audit_tree.py` و`verify_install.py` و`rebuild_env.py` و`import_model.py`: أدوات تشغيل على جهاز المستخدم (Windows)، تُنظر لاحقاً عند التثبيت المحلي.
- `offline_assistant.py`: يعتمد على الذاكرة وpipeline القديم، وسيُراجع عند بناء الموجّه.

## تحذير صريح
تقرير الدمج والـ README في الملف المدمج يذكران ادعاءات مثل "لم يُنزَّل أي نموذج حقيقي أثناء الاختبار". هذه ادعاءات ذاتية من الملفات نفسها، ولم أتحقق منها. ما هو موثّق هنا هو **فقط** نتائج الاختبارين المذكورين أعلاه.
