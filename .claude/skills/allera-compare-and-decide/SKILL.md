---
name: allera-compare-and-decide
description: "Compare candidate tools, libraries, connectors, MCP servers, skills, repositories, or models, then pick the best using the recorded scoring method in allera/registry/METHOD.md. Use whenever the user asks to compare, choose, pick the best, or whenever a selection is required. Triggers: قارن، اختر، الأفضل، مقارنة، compare, choose, best, pick."
---

# Compare and decide

## When to use
Any selection between two or more candidates. Never choose by popularity, habit, or the first search result.

## Steps
1. **Define the task.** List hard requirements (must-have) and soft ones (nice-to-have).
2. **Gather candidates.** Aim for at least 3 where they exist. Include the official source for each candidate.
3. **Collect evidence** for each criterion in `allera/registry/METHOD.md` from at least 2 sources, or from one official source. Mark any unverified claim as "غير مؤكد".
4. **Apply the gates** (fit, license, security model, known owner). Any failure eliminates the candidate.
5. **Score** with the weights in METHOD.md. Unverified factors count at half their weight at most.
6. **Pick the top candidate.** If the top two are within 5 points, prefer the one already connected, then the lower-risk one, and say so.
7. **Record the decision** by appending a row to `allera/registry/decisions.md`: ID, date, task, candidates, scores, pick, reason, revisit date.
8. **Report:** the pick, the runner-up, three reasons, and what evidence would change the decision.

## Verify
- The scoring table is filled for every candidate, and each cell cites its source.
- `decisions.md` has the new row.

## Anti-patterns
- Ranking by star count alone.
- Scoring a claim from a vendor's marketing page as if it were verified.
- Picking an option without writing the reason down.
