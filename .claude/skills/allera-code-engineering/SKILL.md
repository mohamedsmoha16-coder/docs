---
name: allera-code-engineering
description: "Write, fix, refactor, review, and test code inside a repository with minimal, verified diffs. Use for any coding task - features, bug fixes, refactors, tests, code review, architecture changes, or understanding an unfamiliar codebase. Triggers: كود، برمج، صلّح، bug، refactor، implement، test، review."
---

# Code engineering

## When to use
Any change to source code, tests, build configuration, or repository structure.

## Steps
1. **Map the repo first.** Read the README and the build/test scripts. Locate symbols with search (grep/glob), not by reading whole large files. For an unfamiliar repo, write a short map of the relevant definitions and their callers before editing. This is the repo-map step Aider uses.
2. **Reproduce.** Run the failing test or command and capture its output. For a new feature, write the failing test first when practical.
3. **Plan the smallest change.** Name the files you will touch and why.
4. **Snapshot.** Confirm `git status` is clean, or copy the files you will edit into the scratchpad before changing them.
5. **Edit precisely.** Match the surrounding style, formatting, and lint rules. Do not reformat unrelated code.
6. **Run the checks:** type check, lint, unit tests, then the reproduction from step 2. Everything must pass, or the failure must be explained.
7. **Review the diff** with `git diff`. Look for unrelated edits, leftover debug output, and secrets.
8. **Commit only when asked.** Write the commit message in English, explaining why. Push only to the branch the session specifies.

## Undo path
- Before committing: `git checkout -- <file>` only for files this task changed, after confirming with `git diff`.
- After committing: `git revert <sha>`. Do not rewrite shared history.

## Verify
- The reproduction now passes, and the full test suite passes.
- `git diff --stat` shows only the files named in the plan.

## Anti-patterns
- Editing before reproducing.
- Large rewrites when a small change is enough.
- Claiming a fix without running the reproduction.

## Playbook (Google Engineering Practices, official)
- Review the design first: does the change do what was intended, and does it serve the user? Flag over-engineering and code the system does not use yet.
- Split a change that is too large to understand into smaller ones.
- Mark optional style comments with "Nit:" so they are clearly not mandatory.
- Call out good practice, not only defects.
- Testing: prefer hermetic tests that carry their own setup and teardown, and run larger end-to-end tests deliberately because they are slower.
- Source: https://google.github.io/eng-practices/review/reviewer/looking-for.html
