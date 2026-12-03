---
name: prose-review
description: "Use for \"prose review\", \"review the writing\", or before finishing a change that adds or edits docs, READMEs, JSDoc, comments, commit messages, or a PR title or body. A second agent checks the new prose against the writing-standards rules and the Writing section of AGENTS.md."
---

# Prose review

Run the review pass of the `writing-standards` skill, as its step 3 describes. A separate reviewer agent reads the prose a change adds or edits and checks it against the skill's rules. It edits no files, and it reads code only to find the actor in a comment. The author decides which rewrites to take.

Portable adds three things to that pass:

- Give the reviewer the whole `## Writing` section of `AGENTS.md` with `words.md` and `rulebook.md`, including the "Two voices" part and the table of Portable's own rows.
- Skip tables generated between `<!-- ...:start -->` and `<!-- ...:end -->` markers, and the `api.md` reports, which `pnpm api` writes.
- Before you hand the prose to the reviewer, run the structure linter on each Markdown file the change edits: `node repo-defaults/skills/writing-standards/linter/lint.mjs <file>`. Rewrite the flagged sentences until the score is under the limit.

When a finding shows a pattern that no row of the table covers, add a row to the table in `AGENTS.md` with the original sentence and the rewrite.
