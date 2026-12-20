---
name: allera-playbooks
description: "Apply the professional practice that leading US companies publish for the specific situation at hand - code review, testing, production incidents, releases and canary rollouts, security during development, dependency health, API design, architecture decisions, product scoping, agent design, and web performance. Use before acting whenever a task falls into one of these situations. Triggers: مراجعة، اختبار، حادث، عطل، إطلاق، نشر، أمان، مكتبة، API، معمارية، قرار، وكيل، أداء، مواصفات."
---

# ALLERA playbooks

## When to use
Before acting, whenever the task matches a situation in `allera/registry/playbooks.md`. The rule is D-011: do what the leading US company in that specialty does in that situation, and cite the source.

## Situation map
| Situation | Playbook section | Company or source |
|---|---|---|
| Reviewing code | 1 | Google Engineering Practices |
| Writing or fixing tests | 2 | Google, Software Engineering at Google |
| Production incident or outage | 3 | Google SRE Book, Chapter 14 |
| Releasing or rolling out a change | 4 | Google SRE Workbook, Chapter 16; GitHub Guides (archived) |
| Security during development | 5 | Microsoft SDL |
| Judging whether to import a library or repo | 6 | OpenSSF Scorecard (Linux Foundation, not Google) |
| Designing an API | 7 | Google AIP |
| Recording an architecture decision | 8 | AWS Prescriptive Guidance, ADR process |
| Scoping a new product or app | 9 | Amazon, Working Backwards (PR/FAQ) |
| Designing an agent or automation | 10 | Anthropic, Building Effective Agents |
| Web page speed and experience | 11 | web.dev, Core Web Vitals (Google) |
| Writing developer documentation | 12 | Google Developer Documentation Style Guide |
| Choosing a library license | 13 | Google Open Source license policy |

## Steps
1. Match the task to one row above. If two rows apply, follow both and note the overlap.
2. Open the section in `allera/registry/playbooks.md`. Follow its "نفعله" steps.
3. Use the thresholds and steps as written there. If the source has changed since the recorded date, check the official page first and say so.
4. In the report, name the playbook and its source, in the form: "وفق [الشركة] – [الممارسة]".
5. If no row fits, say so plainly and use the closest row. Do not invent a playbook.

## Verify
- The report names the playbook used and gives its source link.
- Each "نفعله" step was carried out, or the report says which one was skipped and why.

## Anti-patterns
- Citing a playbook without following it.
- Treating a third-party number (such as a test split) as the company's rule.
- Calling a non-company body (such as OpenSSF) a company practice.
