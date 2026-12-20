# Allera Android — حالة البناء (مُسجَّلة من مخرجات فعلية)

| البوابة | الحالة | الدليل |
|---|---|---|
| A. `assembleDebug` | ✅ نجح | BUILD SUCCESSFUL في المحاولة 5 بعد تقييد 429 من Maven Central. APK = 7,103,627 بايت |
| B. `lintDebug` بلا أخطاء فادحة | ✅ 0 أخطاء، 7 تحذيرات | `app/build/reports/lint-results-debug.txt` |
| C. التشغيل البارد < 3 ثوانٍ على Android 14+ | ⬜ لم تُنفَّذ | لا يوجد جهاز أو محاكٍ في هذه البيئة |
| D. اختبار الدخان (/execute وفيبوناتشي) | ⬜ لم تُنفَّذ | تحتاج مفتاح مزوّد؛ المحادثة العامة غير مربوطة في هذا البناء |
| E. الملفات تحت getExternalFilesDir | ⬜ لم تُتحقَّق | يتطلب تشغيل D |
| F. تدوير الشاشة والخلفية | ⬜ لم تُنفَّذ | يتطلب جهازاً |
| G. وضع الطيران | ⬜ لم تُنفَّذ | يتطلب جهازاً |
| H. إصدار Release موقّع | ◐ جزئي | بُني `app-release-unsigned.apk` مع R8؛ النواة محفوظة في الـ dex (40 إشارة). لا يوجد keystore، فلم يُوقَّع، ولم يُختبر تثبيته |

## التحذيرات المقبولة مؤقتاً (من lint)
- `MissingApplicationIcon`: لا يوجد أيقونة تطبيق بعد.
- `DataExtractionRules`: `allowBackup` مهجور من Android 12، ويلزم `dataExtractionRules`.
- `TypographyEllipsis`: نص "..." في strings.xml.
- `GradleDependency` (4): توجد نسخ أحدث من appcompat وmaterial وrecyclerview وsecurity-crypto. الإصدارات مثبّتة بقرار الـ brief.

## ملاحظات
- تحذيرات مترجم JDK 17 بشأن `source 8` و`target 8` غير حاجبة.
- النواة مدمجة كملف واحد: `app/src/main/java/com/allera/agent/AlleraExecutionCore.java`.
- `AIManager` و`MainActivity` نسخ دنيا، لأن الملفات الأصلية المذكورة في الـ brief غير موجودة في الرفع.
