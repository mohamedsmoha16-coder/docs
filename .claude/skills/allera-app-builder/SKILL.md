---
name: allera-app-builder
description: "Build websites, web apps, mobile apps, and larger software end-to-end - scope, stack selection by comparison, scaffold, implement in vertical slices, test, run locally, and deploy only when authorized. Use when the user asks to build, create, or ship an app, site, platform, tool, or product. Triggers: ابنِ، موقع، تطبيق، منصة، app، website، build، ship."
---

# App builder

## When to use
A request to create a working product, not a single function. For a single change to an existing repo, use `allera-code-engineering`.

## Steps
1. **Scope in at most 5 bullets:** the users, the core flows, the data, the integrations, and the constraints (Arabic RTL, phone width, offline needs, budget).
2. **Choose the stack by comparison.** Compare 2 to 3 options with `allera-compare-and-decide`. Prefer what the repo already uses. Record the decision.
3. **Scaffold minimally.** Create the project skeleton, a README with run instructions, and a test command. Commit the skeleton only when asked.
4. **Build in vertical slices.** Finish one complete flow (UI, then logic, then data, then tests) before starting the next.
5. **Quality gates per slice:**
   - Build passes and tests pass.
   - The page renders at 390px width with no horizontal scroll.
   - Arabic text displays right-to-left where it applies.
   - Errors reach the user in plain language.
   - No secrets appear in code.
6. **Run locally and check the result visually** (screenshot through Playwright when available) before claiming the app works.
7. **Deploy only when asked,** through the connector chosen by `allera-connector-router`. Report the URL and the rollback path.

## Framework notes
- For Next.js, read the docs bundled in the installed `next` package (`node_modules/next/dist/docs/`) before writing code. Do not rely on memory for APIs.

## Verify
- The app runs locally from the README's command.
- The slice's tests pass, and the screenshot shows the intended screen.

## Anti-patterns
- Building all screens before any flow works end to end.
- Declaring the app finished without running it.
- Deploying without an explicit request.
