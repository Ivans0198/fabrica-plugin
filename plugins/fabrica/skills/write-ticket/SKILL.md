---
name: write-ticket
description: >
  Write an executable GitHub issue/ticket with acceptance criteria, expected
  tests, edge cases and factory labels. Use for loose issues, incidents and
  bugs, and as the body template for the issues of /fabrica:issues. The
  stories of a Spec Kit feature are created by /fabrica:issues, not here.
  Supports Spanish and English.
argument-hint: "[short description of the feature/bug] [es|en]"
---

# Write Ticket

You are writing a ticket that an **autonomous agent** will implement without
asking questions. The bar: could someone implement this correctly with ZERO
follow-up? If not, the ticket is not done.

**Language:** use the language requested; if none, match the language of the
user's request. Templates: `template.es.md` and `template.en.md` in this
directory. Follow the structure exactly.

## Rules for a factory-grade ticket

1. **Title**: imperative + specific. Bad: "Login improvements". Good:
   "Bloquear cuenta tras 5 intentos fallidos de login en 15 min".
2. **Acceptance criteria in Given/When/Then**: each criterion independently
   verifiable and translatable into a test, one behavior each. If you cannot
   write it as Given/When/Then, you do not understand the requirement yet:
   ask the user BEFORE creating the ticket.
3. **Expected tests listed explicitly**: the implementer writes these FIRST
   (TDD). Include the edge cases: empty, null, huge input, concurrency,
   failure of external dependency.
4. **Scope fence**: an explicit "out of scope" list. This is what prevents
   an autonomous agent from wandering.
5. **UI tasks** must reference the mockup file if one exists, or state
   "no mockup: heuristic review against design-system.md", and list which
   screens/viewports the ui-reviewer must check. Look in **`docs/mockups/`**
   before assuming there is none. That is where bootstrap files any design
   the human handed over, one image per screen. A mockup that exists but goes
   uncited downgrades the review from Mode A (compare against the design) to
   Mode B (heuristic), which is the weaker of the two.
6. **Labels** (create with `gh label create` if missing):
   - State: `pending` (always at creation)
   - Priority: `priority:high|medium|low`
   - Size: `size:S|M|L` (S ≤ 2h, M ≤ 1 day, L: split it; never create an L
     without proposing the split)
   - Dependencies: `blocked-by-N` per blocking issue
7. **One ticket = one deliverable.** If the description contains "and" twice,
   propose splitting.
8. **A bug is reproduced first.** Its first expected test is the one that
   fails today because of the bug; the fix makes it pass.
9. **Name the files it changes**, and chain tickets that share one. Two
   tickets that change the same file and can run in parallel each merge
   fine alone, but the second PR collides with the first. Before creating,
   compare the files against the other tickets of the batch and against the
   open `pending` issues and open PRs (`gh pr list --json files`); when two
   share a file, the later one gets `blocked-by-N` on the earlier one, and
   the table says why. `/fabrica:issues` does this check with
   `fabrica-create-issues`; here it is yours.

10. **Look for a duplicate.** Search the open issues with two or three
    words of the title and the main file:
    `gh issue list --state open --search "<words>" --json number,title,labels`.
    If one looks like the same bug or request, show it to the user before
    creating: they close one, or the new one gets `blocked-by-N` (admin #45
    and #48 were the same bug, and their two PRs collided).

**Where this skill stops.** A feature with several stories is planned with
`/fabrica:spec`, `/fabrica:plan` and `/fabrica:tasks`, and its issues are
created by `/fabrica:issues`, which chains them and checks them against
`tasks.md`. Do not create a spec's stories by hand here; their bodies do use
the template below.

## Output

By default, show the ticket for confirmation, then create it:

```bash
gh issue create --title "..." --label "pending,priority:medium,size:S" \
  --body-file - <<'EOF'
<the body>
EOF
```

The body goes through stdin, never through a file: a temporary file or one in
the project is one more thing to delete, and auto mode refuses a recursive
`rm`. Rewriting an existing issue (a decided `needs-decision`) works the
same way: `gh issue edit N --body-file - <<'EOF'`.

## Batch mode (several loose tickets at once)

**Review gate: never skip it.** Before creating anything, print a summary
table (epic | ticket count | ticket titles + sizes + files + dependencies +
suggested auto-merge with one-line rationale) and wait for explicit
confirmation. Issue creation is not cleanly reversible.

Suggest auto-merge with these criteria: YES only for mechanical, test-fenced
work; NO for auth, permissions, payments, deletions, new business logic. Apply the `auto-merge` label ONLY
to tickets the human explicitly confirmed. Their gate confirmation ratifies
the suggested set, and any veto ("not #3") overrides the suggestion.

Also suggest the `ui-review` label (same ratify-at-gate mechanism) for
tickets whose deliverable is user-facing UI where visual judgment matters:
new screens, layout changes, design-system work. Skip it for backend, data,
config, or trivial UI tweaks already fenced by visual regression tests.
This label only has effect when `factory.json` → `review.uiReview`
is `"label"` (the default): it marks which tickets earn the (token-costly)
screenshot review by the ui-reviewer agent.

Pre-create every label the batch uses (`gh issue create` hard-fails on a
missing label and would abort the batch halfway):

```bash
for l in epic auto-merge ui-review pending needs-decision "size:S" "size:M" "size:L" \
         "priority:high" "priority:medium" "priority:low"; do
  gh label create "$l" 2>/dev/null || true
done
```

### Epics as native sub-issues

When the tickets come grouped (phases, milestones), create each group as an epic (a parent issue) and link its
tickets as native sub-issues, which gives rollup progress bars and lets the
board group by "Parent issue":

```bash
# 1. Create the epic (parent)
gh issue create --title "[Epic] <group title>" --body "<group summary>" --label "epic"

# 2. Create each ticket normally, then link it as a sub-issue.
#    GOTCHA: the endpoint wants the numeric DATABASE id, not the issue
#    number and not the GraphQL node id. Fetch it explicitly:
DB_ID=$(gh api "repos/$REPO/issues/$CHILD_NUMBER" --jq .id)
gh api --method POST "repos/$REPO/issues/$PARENT_NUMBER/sub_issues" -F "sub_issue_id=$DB_ID"
```

### Board (optional)

If `.plan/project.json` exists, add each created issue to the board:
`fabrica-task-status <N> "Todo"`. If it doesn't exist, skip silently,
because labels remain the source of truth for the factory queue either way.

After the batch, report: epics created, tickets created (with numbers), the
dependency graph, and the board URL if applicable.

### Then stop: creating is not starting

Your job ends when the issues exist. Close with the handoff, never with work:

> 9 tickets creados (#4–#12) bajo el épico #3. **No voy a empezar a
> trabajarlos.** Para arrancar la fábrica: `/fabrica:backlog`,
> o etiqueta un issue `ready-for-dev` para que lo trabaje la nube.

`pending` labels you just applied are a queue, not a dispatch. See "Autonomy
boundary" in `CLAUDE.md`.
