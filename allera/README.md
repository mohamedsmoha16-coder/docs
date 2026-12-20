# ALLERA

سكرتيرة تنفيذية محلية، تعمل بلا أي مفتاح أو توكن (SO-7). لا تتصل بخدمة خارجية مدفوعة.

![ALLERA](assets/allera-avatar.jpg)

## التشغيل
```bash
python3 allera/app/server.py          # ثم افتح http://127.0.0.1:8765/
```
الخادم يستمع على 127.0.0.1 فقط، ويرفض أي مضيف غير محلي.

النموذج المحلي اختياري للسؤال والتوليد، ويُشغَّل بـ:
```bash
allera/tools/start_local_llm.sh       # يحتاج llama-cpp-python[server] والنموذج في allera/models/
```
بدونه تعمل الحاسبة والمهام وفحص الأسرار، ويعلن التطبيق أن النموذج غير متصل بوضوح.

## الاختبارات والحالة الحية
```bash
python3 -m pytest allera/app/tests allera/core -q     # اختبارات التطبيق والنواة
python3 allera/tools/build_status.py                    # يولّد allera/app/status.generated.json من فحوص حقيقية
```
الحالة المعروضة في التطبيق تأتي من ملف الفحوص المولَّد، ولا تُكتب يدوياً هنا. أي رقم في هذا الملف يُعاد توليده عند الطلب.

## أين توجد الأشياء
| المسار | المحتوى |
|---|---|
| `allera/app/` | التطبيق: الخادم، الصفحة، الاختبارات |
| `allera/core/` | النواة: المهام، فحص الأسرار، الحاسبة، عميل النموذج المحلي |
| `allera/tools/` | أدوات التشغيل: الفحوص، توليد الحالة، تشغيل النموذج |
| `.claude/skills/` | المهارات (تُتحقق بـ `tools/validate_skills.py`) |
| `allera/prompt-master/` | طبقة Prompt Master المدمجة ومصدرها |
| `allera/registry/` | الموصلات، المنهج، المصادر، المواقف، القرارات |
| `allera/ledger/` | سجل الأخطاء والتصحيحات |
| `allera/SESSION_MINUTES.md` | البنود الدائمة وسجل الجلسة |
