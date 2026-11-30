---
name: allera-web-research
description: "Research the web at four depths - light, medium, deep, and exhaustive (cumulative across all source classes) - with source reliability tiers and cross-checking. Use for any question needing current facts, sources, comparisons, prices, or technical verification. Triggers: ابحث، بحث، مصادر، research، latest، current، أحدث، سعر."
---

# Web research

## Choose the depth
| Depth | Tools | Sources | Use when |
|---|---|---|---|
| **light** | WebSearch standard, one query | 2 to 3 results | definitions, quick facts |
| **medium** | 3 to 5 parallel WebSearch queries from different angles, plus Firecrawl search | at least 2 independent sources per key claim | comparisons, recent events |
| **deep** | WebSearch extended, plus page reads (Firecrawl scrape or the web-fetch agent) of primary pages: docs, changelogs, repositories | primary sources, tabulated | technical decisions, pricing, specification details |
| **exhaustive** | everything above, plus `firecrawl_developer_search`, `firecrawl_gov_search` (legal), `firecrawl_research_search_papers`, GitHub search, the Hugging Face hub, package registries, and the credential-free providers in `allera/registry/reuse-map.md` | cumulative: merge, deduplicate by URL, tier, cross-check | high-stakes decisions, "find everything", competitive mapping |

If the user does not state a depth, start at **medium**. Escalate only when the first pass is thin, off-target, or possibly outdated.

## Reliability tiers
- **official (5):** vendor documentation, specifications, source repositories, changelogs.
- **reliable (4):** established press, peer-reviewed papers, well-known maintainers.
- **unofficial (2):** blogs, forums, aggregators, affiliate comparisons, marketing pages. These are claims, not facts.

## Steps
1. State the depth you are using.
2. Run the queries in parallel within one turn where they are independent.
3. For each key claim, open the primary page. A search snippet is not a source.
4. Record every source with its tier and its date in the notes.
5. When sources disagree, report the disagreement. Do not average it away.
6. Put dates on every time-sensitive claim.

## Verify
- Each key claim cites at least one official source, or two independent sources.
- Contradictions are listed in the report.

## Anti-patterns
- Presenting a vendor's own marketing as neutral.
- Citing an article that was never opened.
- Quoting prices without a date.

## Independence (SO-7)
- The key-free path comes first. Keyed connectors are optional improvements.
- Never ask for a key or token as a condition of a core task. If a keyed connector is missing, fall back to the key-free route and say which route ran.
