# ALLERA — النسخة المدمجة 7.3.0

## ما الذي حدث في الدمج (7.3.0)
دُمج مشروعان في شجرة واحدة: `allera.py` (نواة بالمكتبة القياسية فقط: بوابة موافقة، لقطات واسترجاع، فاحص أسرار،
مهام، دروس، بحث بلا مفاتيح، 30 مرحلة تحقق ذاتي) و`allera_fixed` (خادم MCP + ذاكرة SQLite + corpus + عميل LLM محلي).
**اتجاه الاعتماد واحد**: خادم MCP وoffline_assistant يستوردان النواة؛ النواة لا تستورد شيئاً من خارج المكتبة القياسية
(تفرضه المرحلة 13 من اختبارها الذاتي). التفاصيل والقرارات في `MERGE_REPORT.md`.

## أدوات MCP (20 أداة افتراضياً)
| المصدر | الأدوات |
|---|---|
| الخادم الأصلي | `allera_status` · `allera_calculate` · `allera_memory_save/recall/history` · `allera_search_corpus` · `allera_ask` · `allera_ask_grounded` |
| النواة `allera.py` | `allera_workspace_list/read` · `allera_scan_secrets` · `allera_check_claims` · `allera_validate_sources` · `allera_task_list/add/update` · `allera_lessons_record/find` · `allera_research` · `allera_probe` |
| اختيارية (`ALLERA_MCP_WRITE=1` عند التشغيل) | `allera_workspace_write/edit/restore` — كل كتابة تسبقها لقطة ويمكن استرجاعها |

الموارد: `allera://status` و`allera://corpus/{n}` · prompt: `allera_grounded_answer`.

### نموذج الأمان (قرار مقصود)
- ملفات المشروع لا تُقرأ إلا داخل `ALLERA_WORKSPACE`؛ إن لم يُضبط فأدوات الملفات ترفض (deny-by-default).
- مسارات `.env` و`secrets/` و`.git` وملفات الاعتماد محجوبة، والاعتمادات داخل النص المقروء تُحجب قبل أن تصل للنموذج.
- **لا تُعرَض عبر MCP أبداً**: تنفيذ الأوامر، الحذف، التنظيف، التحديث الذاتي، الاستنساخ. تبقى في سطر الأوامر مع موافقة بشرية.
  السبب: عميل MCP هو نموذج لغوي قد يُحقن بتعليمات من نص يقرؤه، وبوابة الموافقة التفاعلية لا تعمل على stdio.
- كل ما يعيده البحث أو الملفات موسوم "بيانات غير موثوقة".

## التشغيل
    python allera_mcp_server.py                  # stdio (Claude Desktop / Claude Code)
    python allera_mcp_server.py --http --port 8732   # Streamable HTTP على 127.0.0.1 فقط
    python allera.py mcp [--http] [--write]      # نفس الشيء من سطر أوامر النواة
Claude Code: ملف `.mcp.json` جاهز في جذر المشروع (غير مُختبر هنا لأنه يحتاج Claude Code نفسه). Claude Desktop: `claude_desktop_config.example.json`.

## الحقائق التي بُنيت عليها
- **لا يوجد "الجيل السابع" في MCP.** وحدة الإصدار الرسمية هي *المراجعة المؤرخة* (specification revision)،
  وأحدثها `2026-07-28` (السابقة `2025-11-25`). هذه النسخة تطبّقها وتبلّغ عنها في `allera_status.mcp_revision`،
  والمطابقة بند-ببند مع الـ changelog الرسمي في `CONFORMANCE.md`.
- **لا يوجد DeepSeek 5B.** مكتبة Ollama الرسمية لـ deepseek-r1: 1.5b · 7b · 8b · 14b · 32b · 70b · 671b.
  `import_model.py` يختار 1.5b أو 7b حسب ذاكرتك الحرة (أو تختار أنت).

## خطوات التشغيل بالترتيب (Windows)
1. **بيئة جديدة** (القديمة `gpu_venv` تالفة ولا تُصلح في مكانها):

       python rebuild_env.py

   يبني `venv_clean` بنفس إصدارات مكتباتك العشرة، ويتحقق من كل ملف ببصمات SHA-256.

2. **افحص ما عندك** (قراءة فقط، لا يعدّل شيئاً):

       python verify_record.py مسار\site-packages
       python audit_tree.py مسار\مشروعك

   `verify_record` يكشف التلف الصامت أيضاً. احذف `stage40_package/gen7_serve.py` (استدلال مزيّف ومصادقة وهمية)
   و`stage71/post_execution_report.py` (تالف).

3. **النموذج** (ثبّت Ollama أولاً من ollama.com/download):

       python import_model.py --dry-run
       python import_model.py

   ينزّل، ويسجّل إيصالاً (`model_receipt.json`)، ويجري اختباراً، ويكتب `allera_llm.cmd` و`allera_llm.ps1`.

4. **Claude Desktop**: انسخ `claude_desktop_config.example.json` وعدّل المسارات، ثم:

       python verify_install.py

   يشغّل الخادم كما يفعل Claude Desktop (من مجلد محايد) ويجري المصافحة الفعلية.

5. **اختبار Windows مجاني**: ارفع المجلد إلى GitHub؛ `.github/workflows/ci.yml` يشغّل كل شيء على Windows وmacOS وLinux.

## تفاصيل أدوات الخادم الأصلي
حاسبة آمنة · ذاكرة بتاريخ نسخ · بحث حرفي في corpus · `allera_ask` (نموذج محلي) ·
`allera_ask_grounded` (يبحث أولاً، يعطي المقاطع للنموذج، ثم **يتحقق أن كل استشهاد يشير لمقطع قُدّم فعلاً**،
ولا يستدعي النموذج إن لم توجد أدلة محلية) · موارد `allera://status` و`allera://corpus/{n}` · prompt واحد.
نواتج النموذج دائماً موسومة "غير موثّقة". وسوم `<think>` تُحذف من الجواب ويُبلَّغ بحجمها فقط.

## الاختبار
    python -m pytest -q                                        # 37
    python allera.py selftest --repeat 1                       # 34 اختباراً للنواة
    python simulator/strict_simulator.py                       # 126 فحصاً
    python simulator/strict_simulator.py --soak 60 --rebuild   # + تحمّل + إعادة بناء البيئة (130)

## حدود معروفة (بصراحة)
- لم يُنزَّل أي نموذج حقيقي أثناء الاختبار (لا شبكة لـ Ollama/HuggingFace هناك)؛ المستورد اختُبر مقابل Ollama وهمي.
  جودة إجابات DeepSeek على جهازك تُقاس عندك عبر اختبار `import_model.py`.
- جهازك بمعالج وIntel HD 530: Ollama سيعمل غالباً على المعالج، فتوقّع بطئاً (1.5b أسرع بكثير من 7b).
- لم يُشغَّل على Windows الفعلي؛ غُطّي ببيئة معادية للترميز + CI جاهز + محاكاة تشغيل Claude Desktop.
