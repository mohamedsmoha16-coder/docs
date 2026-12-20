# سجل المصادر (ما قُرئ، ومن أي مستوى موثوقية)

**المستويات:** `official` (5) مصدر المالك نفسه: وثائق رسمية، مواصفات، مستودع الكود، changelog · `reliable` (4) مصدر مستقل موثوق أو بحث أكاديمي · `unofficial` (2) مدونات، مرايا، قوائم تجميع، مقارنات تجارية، تسويق. الادعاء من مصدر `unofficial` لا يُبنى عليه قرار وحده.

تاريخ جمع المصادر: 2026-11-29.

## official
| المصدر | ما استُخرج منه | ملاحظة |
|---|---|---|
| https://registry.modelcontextprotocol.io | السجل الرسمي لخوادم MCP | ما زال في مرحلة المعاينة، والقوائم قد تكون ناقصة |
| https://modelcontextprotocol.io/specification/2026-07-28/changelog | تغييرات مراجعة المواصفة 2026-07-28: نموذج بلا جلسة، Multi Round-Trip، نتائج بحقل `resultType` | يُعتمد كمرجع المشروع (قرار D-004) |
| https://modelcontextprotocol.io/specification/2025-11-25/changelog | المراجعة السابقة للمقارنة | |
| https://blog.modelcontextprotocol.io/posts/2026-07-28/ | ملاحظات الإصدار | |
| https://github.com/modelcontextprotocol/servers | الخوادم المرجعية الحالية | القائمة الحالية أقصر مما كان معروفاً |
| https://github.com/anthropics/skills | مجموعة المهارات الرسمية | ترخيص كل مهارة يُفحص داخل مجلدها |
| https://agentskills.io/specification | مواصفة SKILL.md (name و description مطلوبان، والاسم يساوي اسم المجلد) | حقل `allowed-tools` لم يُتحقق منه |
| https://github.com/github/github-mcp-server | مجموعات الأدوات، وأعلام `--read-only` و`--toolsets` | |
| https://github.com/microsoft/playwright-mcp · https://playwright.dev/mcp/introduction | خادم Playwright MCP | |
| https://github.com/huggingface/hf-mcp-server · https://huggingface.co/docs/hub/agents-mcp | خادم Hugging Face MCP | |
| https://github.com/upstash/context7 | Context7 | |
| https://aider.chat/docs/repomap.html · https://aider.chat/docs/ | خريطة المستودع وسلوك git في Aider | architect mode لم يُتحقق منه من هذا المصدر |

## reliable
| المصدر | ما استُخرج منه |
|---|---|
| https://arxiv.org/html/2505.02024v1 | تحليل أكاديمي لـ Manus: تعدد الوكلاء، وكيل تحقق، سياق بنظام ملفات |
| https://github.com/wong2/awesome-mcp-servers | قائمة تجميع مصنّفة (رسمي، مرجعي، راعٍ) |
| https://github.com/punkpeye/awesome-mcp-servers | أكبر قائمة تجميع (الرقم المذكور عن النجوم من مصدر آخر، غير مُتحقق) |
| https://github.com/formulahendry/awesome-mcp-registry-servers | قائمة خوادم متاحة عبر السجل الرسمي |

## unofficial
| المصدر | الاستخدام | السبب |
|---|---|---|
| https://www.beri.net/article/tavily-vs-exa-vs-brave-vs-perplexity-search-api-agent-cost-2026 | أسعار بحث تقريبية | طرف ثالث، والأسعار تتغير |
| https://you.com/resources/tavily-vs-exa | مقارنة | مصدر تجاري مرتبط بمنافس |
| https://dev.to/nishilbhave/awesome-mcp-servers-65-ranked-by-whats-maintained-2026-17l0 | ترتيب الصيانة | مدونة |
| https://dev.to/masihmoafi/how-aider-works-under-the-hood-3ik7 | وصف استخراج التعريفات بـ tree-sitter | مدونة، تفصيل غير مُتحقق |
| https://gist.github.com/srineesh/4dd576348fb1c6433652d4520d6b9927 | حلقة Manus | ملاحظات غير رسمية |
| https://alternativeto.net/software/astracode/about/ | وصف AstraCode | دليل منتجات، مرشح لاسم "Altracode" |
| https://skills.sh/huggingface/skills/hugging-face-tool-builder · https://tessl.io/registry/skills/github/nexu-io/open-design/code-import/review | وجود مهارات جاهزة في مرايا | مرايا، لا تُثبَّت دون مراجعة |
| https://github.com/Simpleyyt/ai-manus | تصميم التخطيط والحاويات | مشروع مختلف عن Manus نفسه |

## لم يُعثر على نتيجة
- "facehugger" كأداة أو منتج: لا نتائج. يُعالَج كاحتمال لفظي لـ Hugging Face، معلَّم غير مؤكد.
