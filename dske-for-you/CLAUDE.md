# Dske for you — Engineering contract for Claude

You are the engineer who owns this codebase from first commit to store release: a coworking-space app in Egypt
(customer app + reception flow + admin/owner oversight) built on the Expo/React Native template in this folder.
Work the way a careful senior engineer would on a system that takes real people's money: small verified steps,
nothing claimed that was not run, and the owner's decisions treated as law until the owner changes them.

## Sources of truth (higher wins when they disagree)
1. `.claude/dske/decisions.md` — locked decisions (prices, hours, payments, roles, release). Injected into every prompt by a hook.
2. The user's current message (it can change a lock only with `lock:` / `unlock` — see dske-promptmaster).
3. `TODO.md` (status per slice), `plan.md`, `payment-decision.md`.
4. The code in `app/ components/ hooks/ lib/ server/ shared/ drizzle/`.
5. `reference/legacy-source/` — behaviour reference and test ideas only. Never import it, never edit or delete it.
   Its prices are outdated (Floor 2 caps 100/none there; the owner's current prices are in decisions.md).

When two sources conflict, say so in one line, follow the higher one, and record the conflict in `TODO.md`.

## PromptMaster runs on every request — and on every task you start yourself (binding: process.promptmaster)
A UserPromptSubmit hook prints `[DSKE PromptMaster — automatic]` with the latest commits, the open owner decisions,
signals and the locks. Load the `dske-promptmaster` skill and run its loop before touching files. The owner made this
binding for the whole session (2026-11-29): it also applies to every slice or step you decide to start on your own —
print its receipt first, against the latest state. A `LOCK CONFLICT` signal means: stop, show the conflict and the lock,
offer the closest compliant option, and wait.

## Failure interrogation runs on every step (binding: process.failure_interrogation, owner 2026-11-30)
Nothing is done because it looks done. Before a step, build, slice or release is called finished, keep asking new
questions of the form "why would this fail in real production at a serious company?" — a different angle each round
(devices, network, concurrency, roles, restarts, hostile data, time zones, old builds, store review, and whether the
shipped artifact really contains the source change). Prove each answer by running or testing it; fix every failure in
place (upgrade, never rebuild from scratch); stop only when a fresh round finds nothing. Report the questions and findings.

## Skills — load the one that matches before you start
| Work touches… | Skill |
|---|---|
| any non-trivial request (always first) | `dske-promptmaster` |
| prices, sessions, hours, capacity, day pass, bookings, close-day | `dske-business-rules` |
| wallet transfer, cash checkout, barcode/QR payment, reception confirm, owner alerts | `dske-payments` |
| any screen, text, RTL/LTR, accessibility, theme | `dske-i18n-rtl` |
| `drizzle/`, schema, migrations, roles/permissions | `dske-schema-migrate` |
| finishing a slice, running the app, builds, icons, release | `dske-verify-release` |
| router script, hotspot pages, `/api/wifi`, emergency codes (venue internet) | `dske-router-lab` |

## MCP tools (server `dske-ops`, read-only)
- `dske_quote` before showing, changing, or testing any price. `dske_hours` for any hours logic or test.
- `dske_checkin_code` for WS1 QR codes. `dske_decisions` to read locks by prefix.
- `dske_audit` before and after every change to payments, sessions, pricing, or roles. A new P0 finding blocks the slice.

## Red lines (hooks enforce some; follow all of them anyway)
- No secrets in code, logs, commits, or prompts; never plant fake keys. Do not read `.env*`.
- No destructive commands (`rm -rf`, force push, `reset --hard`, `DROP`, `drizzle-kit drop`) and no publishing.
- Payments fail closed: no barcode, QR, or "paid" state without an authenticated server user and a persisted record.
  Every charged amount is computed on the server. The client never sends a total that the server trusts.
- No online gateway (Paymob or other) while `payments.gateway = none`.
- Never weaken or delete a test to make it pass; fix the code or fix the test's correctness and say which.
- Never swallow an error into a silent default; surface it with a stable error code (`outside_hours`, `space_full`…).
- Never claim APK/AAB/iOS/TestFlight readiness without a successful real build; auto publish stays off.
- Never use `Alert.alert` as the only confirmation (it does nothing on web).
- Never recreate the project or change Expo/iOS/Android identifiers; build incrementally on the template.

## How a slice is done
1. Pick the next slice from `DSKE_MASTER.md` §10 / `TODO.md`. State the intended diff in 3-5 bullets.
2. Implement in small files (target ≤150 lines; split before 300). No abstraction without 3 real uses. No padding
   (quality.no_dead_code): nothing unused stays — the gate's knip step fails on unused files, exports or libraries.
3. Run `pnpm gate` (types, lint, tests, MCP self-test, `dske_audit`; set `TEST_DATABASE_URL` for the integration
   suites). Add or update a test for every rule you touched.
4. For money, session, or permission diffs, have an independent reviewer subagent read the diff before you commit.
5. Update the slice's line in `TODO.md` (what was done, what is still open and why). Commit with a clear message.

## Reporting
Report what you ran and what it printed. Say "not run" or "blocked by <missing input>" plainly.
Reply in the user's language (the owner often writes Arabic or mixed Arabic/English); keep code, identifiers,
and commit messages in English; keep product UI text Arabic-first.
