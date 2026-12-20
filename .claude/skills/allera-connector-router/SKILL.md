---
name: allera-connector-router
description: "Choose the right connector or MCP tool for a task from the registry, in a fixed fallback order. Ask the human only for credentials or approvals. Use before any external action - search, page scraping, code hosting, browser automation, library docs, models and datasets, email, deployment, analytics. Triggers: any task needing an external service, موصل، أداة خارجية، connector."
---

# Connector router

## Routing table (key-free first, SO-7)
| Capability | Order of preference |
|---|---|
| Local work (files in the workspace, tasks, memory, secret scan, calculations) | ALLERA core, no key |
| Text generation | Local model via llama-cpp-python (no key). Keyed model APIs only if the user asks |
| Web search | Key-free core providers (GitHub, Crossref, arXiv, Stack Overflow, Hacker News), then public HTTPS pages. Keyed options (Brave, Firecrawl) only as optional improvements |
| Page content | Public HTTPS fetch, then Playwright MCP (no key) for JavaScript pages |
| Browser automation and screenshots | Playwright MCP (no key), or Chromium through the `playwright` library |
| Library documentation | Context7 (no key over HTTP), then the library's official docs site |
| Models and datasets | Hugging Face public API and downloads (no token for public files) |
| Code hosting | Public GitHub search and public clones (no token). GitHub MCP with a token only when a private repository is needed |
| Email, deployment, analytics, and other business services | Keyed or authorized connectors. These are optional and never a prerequisite of a core task |

## Rules
1. Prefer connected over installable, and installable over needs-credential.
2. Do not reach a service by an unlisted route if a connector for it exists.
3. If a connector fails, report the exact error, retry once, then fall back to the next option.
4. If credentials are missing, use the credential-request flow. Never ask the user to paste a secret in chat.
5. Record the route used in the report, so the user knows what ran.

## Verify
- The chosen connector appears in `allera/registry/connectors.md` with a ✅ or an explicit status.
- The report states which route ran.

## Anti-patterns
- Calling a deprecated server because it is the first one listed.
- Asking the user to choose between tool names instead of the outcome.

## Independence (SO-7)
- The key-free path comes first. Keyed connectors are optional improvements.
- Never ask for a key or token as a condition of a core task. If a keyed connector is missing, fall back to the key-free route and say which route ran.
