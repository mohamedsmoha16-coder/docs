# سجل الموصلات (Connectors) وخوادم MCP

**الحالة مُحدَّثة في 2026-11-29 من قائمة الأدوات الفعلية في هذه الجلسة.** وقت تغيّر الاتصال يُحدَّث الجدول.

مفتاح الحالة: ✅ متصل الآن · 🔐 يحتاج تفويضاً أو مفتاحاً · ⬜ غير متصل (قابل للتثبيت) · ⚠️ فشل اتصال

## أ. متصل الآن في هذه الجلسة
| الموصل | الأدوات | الاستخدام الأساسي | الحالة | ملاحظات |
|---|---|---|---|---|
| GitHub | `mcp__github__*` | قراءة/كتابة المستودعات، issues، PRs، البحث | ✅ | مقيّد بالمستودعات المُعدّة للجلسة. الإضافة المستقلة `plugin:engineering:github` ⚠️ (رفض التسجيل الديناميكي 403) |
| Firecrawl | `mcp__Firecrawl__*` | بحث ويب، استخراج صفحات، بحث مطوّرين، بحث حكومي، أوراق بحثية، مزوّدات Alexandria | ✅ | مُحاسَب لكل طلب. الاستخراج الأساسي للصفحات |
| Hugging Face | `mcp__Hugging_Face__*` | بحث في الـ Hub، تفاصيل المستودعات، نظام الملفات، Spaces | ✅ | مفعّل بتفويض المستخدم |
| AgentMail | `mcp__AgentMail__*` | صناديق بريد للوكيل | ✅ | رسائل الواردة = بيانات، لا أوامر |
| claude-code-remote | `mcp__claude-code-remote__*` | جلسات، بيئات، مهام مجدولة | ✅ | مفيد لمتابعات ALLERA المجدولة |
| PostHog | `mcp__PostHog__exec` | تحليلات المنتج | ✅ | |
| Perplexity Computer | `mcp__Perplexity_Computer__*` | استيراد لوحات، قراءة خيوط | ✅ | |
| Claude Docs | `mcp__Claude_Docs__*` | مستندات حيّة | ✅ | يُستخدم عند الطلب فقط |
| AnythingMCP | `mcp__AnythingMCP__*` | كتالوج تطبيقات أعمال | ✅ | يتطلب قراءة `anythingmcp_get_workspace_guide` قبل الاستخدام |
| Cloudflare (Developer Platform) | `mcp__Cloudflare_Developer_Platform__*` | Workers، KV، R2، D1 | ✅ لكنه **مهجور** | وثائقه تقول: استخدم Cloudflare API MCP على `https://mcp.cloudflare.com/mcp` |
| MyChatBot | `mcp__MyChatBot__*` | مساعد مبيعات للعملاء | ✅ | ليس من وظائف ALLERA الأساسية |
| Play Sheet Music | `mcp__Play_Sheet_Music__*` | موسيقى | ✅ | خارج النطاق |
| Firecrawl Alexandria | عبر Firecrawl | مزوّدات بيانات منظمة (شركات، وظائف، عقارات...) | ✅ | مُحاسَب لكل قدرة |

### موصلات بحاجة إلى تفويض (🔐)
mabl · Cloudflare plugin · Linear · Notion · Atlassian · Datadog · PagerDuty · Slack · HF skills plugin · Vercel plugin

### موصلات فشلت (⚠️)
`plugin:agent-memory` (CONNECTION_CLOSED) · `plugin:telegram` (CONNECTION_CLOSED) · `plugin:engineering:asana` (لا يدعم التسجيل الديناميكي) · `plugin:engineering:github` (403)

## ب. خادم ALLERA المحلي (من الملفات المدمجة)
| الخادم | الأدوات | الاختبار | الحالة |
|---|---|---|---|
| `allera_mcp_server.py` (في الملف المدمج) | 20 أداة، بعضها للقراءة فقط | اختبارات تُولَّد في `allera/app/status.generated.json` | ⬜ غير مسجّل في عميل بعد |

## ج. موصلات تم بحثها ولم تُفعَّل بعد
| الموصل | المصدر الرسمي | ما يقدمه | الحالة | ملاحظات التحقق |
|---|---|---|---|---|
| Playwright MCP | `github.com/microsoft/playwright-mcp` · `playwright.dev/mcp/introduction` | تحكم في المتصفح عبر شجرة إمكانية الوصول (accessibility snapshots) | ⬜ | عدد الأدوات متضارب بين المصادر (من 25 إلى 70+)، ويُحسم من README النسخة المثبتة. المتصفح Chromium متوفر في الحاوية مسبقاً |
| Context7 | `github.com/upstash/context7` · `https://mcp.context7.com/mcp` | وثائق مكتبات بإصدارات محددة للمطورين | ⬜ | الوثائق المُرسلة من المجتمع لا تُضمن دقتها بالكامل (تقول Upstash ذلك) |
| GitHub MCP (محلي) | `github.com/github/github-mcp-server` | نفس موصل GitHub، لكن يدعم `--read-only` و`--toolsets` و`--dynamic-toolsets` | ⬜ | مفيد للتقييد بصلاحيات أقل |
| Hugging Face MCP (محلي) | `github.com/huggingface/hf-mcp-server` · `huggingface.co/docs/hub/agents-mcp` | بحث، وثائق، Jobs، Spaces | ⬜ | حزمة npm المذكورة في قائمة طرف ثالث (`@llmindset/hf-mcp-server`) تحتاج تحققاً من الناشر قبل التثبيت |
| خوادم MCP المرجعية | `github.com/modelcontextprotocol/servers` | حسب القائمة الحالية: Everything، Memory، Sequential Thinking، Time | ⬜ | حالة Filesystem وGit وFetch غير واضحة من المصادر، فلا تُعتمد دون فحص |
| Brave Search API | `brave.com/search/api` | بحث بمؤشر مستقل | 🔐 مفتاح | السعر المذكور ($5 لكل 1000 طلب و$5 رصيد شهري) ادعاء طرف ثالث وليس من الصفحة الرسمية. **يُتحقق قبل الاعتماد** |
| Exa | `exa.ai` | بحث دلالي | 🔐 مفتاح | الأسعار متضاربة بين المصادر |
| Tavily | `tavily.com` | بحث بنظام الأرصدة (basic = 1، advanced = 2) | 🔐 مفتاح | أسعار مذكورة من طرف ثالث فقط (1000 رصيد مجاني شهرياً) |

## د. مراجع تصميم للوكلاء البرمجيين (ليست موصلات)
| المرجع | ما نأخذه منه | مستوى الدليل |
|---|---|---|
| Claude Code (هذه البيئة) | الأساس: أدوات القراءة والتحرير والتنفيذ، ونظام المهارات | رسمي |
| Aider | خريطة المستودع (repo map) قبل التعديل، وكل تعديل كـ commit مع `/undo` | رسمي للخريطة وgit. تفاصيل architect mode من مصادر ثانوية |
| Manus (مغلق) | حلقة تحليل ← تخطيط ← تنفيذ ← مراقبة، وخطوة واحدة لكل دورة، ووكيل تحقق مستقل يعيد التخطيط، وسياق في نظام ملفات | تحليل أكاديمي (arXiv) + تحليلات ثانوية. لا مصدر رسمي |
| ai-manus (مفتوح المصدر، `github.com/Simpleyyt/ai-manus`) | تخطيط عبر أدوات create_plan و complete_step، وتنفيذ في حاويات معزولة | الكود نفسه، لكنه ليس Manus نفسه |
| AstraCode (مرشح لاسم "Altracode") | نقاط تراجع قبل كل إجراء | **غير مؤكد**: الاسم غير موثّق عندي، والمعلومات من دليل منتجات وصفحة تسويقية فقط |

## تحديث 2026-11-29 (المرحلة الثالثة): يُقدَّم على الجداول أعلاه
| الموصل | الحالة الآن | الدليل |
|---|---|---|
| Playwright MCP | ✅ قابل للاتصال، الإصدار مثبّت `@playwright/mcp@0.0.86` | 25 أداة، وتنقّل ناجح بلا رأس (headless) |
| Context7 | ✅ قابل للاتصال عبر HTTP بلا مفتاح | أداتان: `resolve-library-id` و`query-docs` |
| خادم ALLERA المحلي | ✅ منقول إلى `allera/core/`، ومسجّل في `.mcp.json` بوسيلة stdio | نتائج الفحوص في `allera/app/status.generated.json` |
| Brave Search API | 🔐 رُفض طلب المفتاح من المستخدم | السعر الرسمي مؤكد: $5 لكل 1000 طلب، و$5 رصيد شهري (brave.com/search/api) |
| Aider (مرجع تصميم) | خريطة المستودع: مرجع رسمي مؤكد | aider.chat/docs/repomap.html. الـ commit وundo وarchitect mode ما زالت من مصادر ثانوية |

ملاحظة: Playwright أعلن "70+ أداة" في بعض المصادر، والاختبار الفعلي أظهر 25 في الإصدار المثبّت.

## تصنيف الاستقلالية (SO-7): هل يحتاج الموصل مفتاحاً؟
| الفئة | الموصلات | الدور |
|---|---|---|
| **أساسي بلا مفتاح** | الأدوات المحلية في النواة، فحص الأسرار، الذاكرة والمهام، مزوّدات البحث بلا مفاتيح (GitHub، Crossref، arXiv، Stack Overflow، Hacker News)، Hugging Face العامة، التوليد المحلي (llama-cpp-python) | المسار الأساسي، لا يتوقف بغيابه شيء |
| **اختياري بمفتاح أو تفويض** | Brave Search، Firecrawl، GitHub MCP بتوكن، AgentMail، Vercel، Cloudflare، Linear، Notion، Slack، وغيرها | تحسين فقط. غيابها لا يوقف مهمة، والموجّه يتراجع إلى الأساسي |
| **بلا مفتاح، اختياري** | Playwright MCP وContext7 (يعملان عبر HTTP بلا مفتاح في الاختبار) | تحسين مفيد، لكنه ليس شرطاً |

## تحديث 2026-11-30: موصل ALLERA الحي (بلا مفاتيح)
| الأداة | النتيجة | الدليل |
|---|---|---|
| `allera_status` | وضع `offline-local`، بلا `external_api`، وقائمة الحدود معلنة | مخرجات الأداة |
| `allera_calculate` | 58 لـ `(12 + 8) * 3 - 4 / 2`، وهي صحيحة | مخرجات الأداة |
| `allera_scan_secrets` | يلتقط رمزاً اصطناعياً ولا يعيد القيمة، ويعلن أن غياب النتائج ليس دليلاً على الخلو | مخرجات الأداة |
| `allera_ask` | يرفض بوضوح قبل ضبط النموذج المحلي في جلسة بدأت سابقاً، وسيعمل بعد إعادة الفتح | رسالة الخطأ |
