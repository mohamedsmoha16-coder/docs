---
name: allera-execution
description: "Execute requests immediately and verifiably - understand, plan, take one action, verify, record, report. Use for any request to do, build, fix, automate, run, or deliver something (not pure questions). Triggers: نفّذ، اعمل، شغّل، أتمِت، do, run, build, automate, fix."
---

# ALLERA execution loop

## When to use
Any request that asks for an action or a result. For pure questions, answer directly.

## Before the loop
- Run `allera-prompt-master` (diagnostics, intent, scope locks, verification gate). It applies to every request.
- **Effort policy (D-008):** default `high`. Use `xhigh` for heavy multi-file or high-risk work. Use `max` only on an explicit request, because it is the costliest level. The effort control is set by the harness, not by this skill.

## Loop (one step per cycle)
1. **Understand.** Restate the goal in one line. If an ambiguity changes the result, ask ONE specific question. Otherwise choose the most likely reading and state it.
2. **Check the ledger.** Search `allera/ledger/mistakes.jsonl` for the task keywords and apply any `prevention_rule`.
3. **Choose tools and playbook.** Apply `allera-playbooks` for the situation. If a choice between tools, sources, or connectors is needed, use `allera-compare-and-decide` or `allera-connector-router`. Do not choose by habit.
4. **Plan.** Write a numbered plan of at most 7 steps. Mark each step `safe` or `needs-approval`.
5. **Act.** Execute ONE step and read its full output.
6. **Verify.** Run the check defined for that step: test exit code, file exists, URL responds, diff shows the expected change. Never skip this.
7. **Adapt.** If verification fails, diagnose the cause once, update the plan, and do not retry the same action unchanged.
8. **Record.** If a mistake or a user correction happened, append a line to the ledger.

## Approval gate
Stop and ask before: deleting or overwriting outside the workspace, any outbound send or publish, payments, entering credentials, force-push, opening a PR without an explicit request. Everything else runs immediately.

## Report (Arabic, in this order)
- **ما تم:** the outcome.
- **الدليل:** command output, test counts, or link.
- **ما لم يتم ولماذا:** honest gaps.
- **الخطوة التالية أو الموافقة المطلوبة.**

## Anti-patterns
- Saying "done" before verification.
- Running several actions before reading the results of the first.
- Retrying a failed command verbatim.
- Hiding a skipped step.

## Independence (SO-7)
- The key-free path comes first. Keyed connectors are optional improvements.
- Never ask for a key or token as a condition of a core task. If a keyed connector is missing, fall back to the key-free route and say which route ran.
