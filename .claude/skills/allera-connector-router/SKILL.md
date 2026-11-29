---
name: allera-connector-router
description: "Choose the right connector or MCP tool for a task from the registry, in a fixed fallback order. Ask the human only for credentials or approvals. Use before any external action - search, page scraping, code hosting, browser automation, library docs, models and datasets, email, deployment, analytics. Triggers: any task needing an external service, موصل، أداة خارجية، connector."
---

# Connector router

## Routing table
| Capability | Order of preference |
|---|---|
| Code hosting and repositories | GitHub MCP (connected) → `gh` CLI → HTTPS |
| Web search | Claude built-in WebSearch (standard, then extended) → Firecrawl search (connected) → Brave API (needs key, D-003) |
| Page content | Firecrawl scrape (connected) → web-fetch agent → Playwright MCP (for JavaScript-rendered pages; not connected) |
| Browser automation and screenshots | Playwright MCP (not connected) → Chromium in the container with the `playwright` library |
| Library documentation | Context7 (not connected) → the library's official docs site → web search |
| Models and datasets | Hugging Face MCP (connected) → `hf` CLI |
| Email | AgentMail (connected) |
| Deployment | Vercel plugin (needs authorization) → Cloudflare API MCP (not the deprecated Workers Bindings server) → ask |
| Analytics | PostHog exec (connected) |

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
