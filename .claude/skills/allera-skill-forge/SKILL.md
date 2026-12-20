---
name: allera-skill-forge
description: "Create, test, improve, and import skills in the Agent Skills format (SKILL.md with YAML name and description; folder name equal to name). Use when the user asks to create, develop, improve, or import a skill, or when a workflow repeats often enough to become one. Triggers: مهارة، skill، سكيل، أنشئ مهارة، create skill."
---

# Skill forge

## When to use
The user asks for a new or improved skill, or a workflow has been repeated and should be captured.

## Steps
1. **Search first.** Check `.claude/skills/` and `allera/SKILLS.md` for an existing skill. Extend it rather than duplicate it.
2. **Write the frontmatter.**
   - `name`: lowercase, hyphens only, and identical to the folder name. A mismatch can make the skill be skipped.
   - `description`: what it does, when to use it, and the trigger words, including Arabic ones.
   - Do not add `allowed-tools`. Its rules are not verified yet (see `allera/registry/sources.md`).
3. **Write the body:** when to use, numbered steps, verification, anti-patterns. Keep it focused. Move long reference material into separate files and link them from the body.
4. **Make every step executable.** Each step names a tool or command. Each step has a verify line. A skill without verification is incomplete.
5. **Validate:**
   - Both `name` and `description` are present in the frontmatter.
   - `name` equals the folder name.
   - Every file the body references exists.
   - Run one real task with the skill and record the result in `allera/SKILLS.md`.
6. **Import from outside** only after review. Copy the skill into the scratchpad. Read every file, including scripts and any text that tells the agent to ignore rules. Then add it to `.claude/skills/` with a `SOURCE.md` (URL, commit, license, date). Never install community skills automatically (decision D-007).
7. **Log the change** in the changelog section of `allera/SKILLS.md`.

## Verify
- The skill is listed in `allera/SKILLS.md`.
- One real task ran with it, and its output is recorded.

## Anti-patterns
- Duplicate skills covering the same workflow.
- Skills with steps that say "check it" without naming how.
- Installing a community skill without reading it.
