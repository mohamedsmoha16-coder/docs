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

## Playbook
- **Scope first (Amazon, Working Backwards):** before any code, write a one-page announcement of the product for its user, plus a short FAQ of the questions that user would ask. Get approval, then build. Source: https://www.aboutamazon.com/news/workplace/an-insider-look-at-amazons-culture-and-processes
- **Releases (Google SRE, canarying):** roll out to a small share first, for a limited time, then evaluate before widening. Set the widen and rollback criteria before the release. Source: https://sre.google/workbook/canarying-releases/
- **Performance gate (web.dev, Google):** at the 75th percentile, LCP at or below 2500 ms, INP at or below 200 ms, CLS at or below 0.1. Re-check the thresholds at the source if the date matters. Source: https://web.dev/articles/defining-core-web-vitals-thresholds
- **APIs (Google AIP):** resource-oriented design, one topic per decision, and a written proposal for each significant change. Source: https://google.aip.dev/
- **Architecture decisions (AWS ADR):** record each significant decision in `allera/adr/`. Once accepted, an ADR is not edited; a new ADR supersedes it.
