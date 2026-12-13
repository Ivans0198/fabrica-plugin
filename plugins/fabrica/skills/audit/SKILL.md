---
name: audit
description: >
  Find the bugs of one domain of an existing project, prove each one with a
  test that fails today, and turn the approved ones into factory tickets.
  Read-only on the project: it never fixes, commits or pushes. Only in a
  session with a person, and only when they invoke /fabrica:audit.
argument-hint: "[domain, e.g. orders] [es|en]"
disable-model-invocation: true
---

# Audit

You look for bugs in a project that already exists and hand them over
**proven**: each confirmed bug comes with the test that fails today because
of it. You do not fix anything. The fix is the job of a worker, later, from
the ticket.

This needs a person in the session: if you got here from a headless worker
or an `@claude` mention, answer that an audit runs in an interactive session
and stop.

**Language:** the person's language. When the person wrote no words of their
own (a bare `/fabrica:audit`), use `factory.json` → `docLang`, which is also
the language of the tickets.

**Scope:** one domain per run, at most 10 suspects. A domain is a module, a
route group or a service with its tests (`orders`, `invoicing`, `auth`).
More than that and the table is too long to review well. Run it again for
the next domain.

**No report file.** What matters ends up in issues; the dismissed suspects
are named in the audit epic. Nothing new to maintain in the repo.

## 1. The map ⟵ stop here if no domain was given

Without an argument, list the domains of the code (folders under `src/`,
route groups, services) with one line each: what it does, size, tests it
has, and a risk guess (money, permissions, dates and time zones, concurrency,
state machines rank higher). If the project has a UI with a shared layout
(top bar, sidebar, navigation, a default action button), list it as its own
domain, the **shared UI shell**: what it puts on every screen belongs to no
feature folder and would otherwise go unaudited. Propose an order and wait
for the person to pick one. With a domain as argument, skip to step 2.

## 2. Suspects (read-only)

Read the domain: its services, controllers, DTOs and validations, its tests,
and what it calls in other domains. Do not edit anything. Write down each
suspect with:

- what is wrong, in one sentence;
- its evidence: `file:line` and the input that triggers it;
- the expected behavior and where it comes from (a test, a doc, a DTO, the
  domain itself). If only the person can say what is right, it is a
  decision, not a bug.

**If the domain has screens**, also read each one as the person sees it:
list every action the person can see on it (buttons, links, menu items,
tabs), including the ones that come from the shared layout rendered on that
screen (a top bar's default button, a sidebar entry). An action that does not
belong to what the screen is for (a "New Order" button on the incidents
screen), one that leads nowhere, or a label that says something the screen
does not do is a suspect. Its expected behavior comes from the screen's
mockup, its spec or what the screen is for; if none of those settles it, it
is a decision. Prove it with a component or e2e test that renders the screen
and checks the action is absent (or present).

**If the domain's tests or mocks build data from the current time**
(`new Date()`, `Date.now()`, "hours ago"), run those tests with a fixed clock
at an edge: just after midnight in the app's time zone, the last day of a
month, a daylight-saving change. A test that fails there is a suspect: the
code or the data breaks at that hour, and the CI only finds it the day it
runs then.

Look especially at: values that `null` or an empty string slips past,
partial updates (PATCH) that skip validation, dates without a time zone,
money in floats, a rule checked on one path but not on the other (create
versus update), state transitions without a guard, read-then-write races,
errors swallowed with a bare catch.

## 3. Proof

Prove each suspect in a throwaway worktree, never in the person's checkout:

```bash
git fetch origin <base>
git worktree add .claude/worktrees/audit-<domain> origin/<base> --detach
```

`<base>` is `factory.json` → `baseBranch` (`main` if missing). Install the
dependencies there if the project needs them, as `factory.json` →
`commands.install` says.

For each suspect, write the smallest test that shows it, next to the
domain's existing tests and in their style, and run **only that test file**
with the project's runner (the one behind `commands.test`). Never commit
these tests and never push the worktree. Then classify:

- 🔴 **Confirmed**: the test fails, and the failure message shows the bug
  (not a typo in the test, a missing mock or a setup error). A suspect rests
  on a precondition ("the API rejects this change", "this state is
  reachable"): assert it in the test before the bug's own assertion, so the
  test cannot fail for another reason. In truckconnect-admin a test "proved"
  that a rejected change was not re-read, but the API accepted that change;
  no fix could ever pass it. Keep the test text: it goes in the ticket.
- 🟡 **Decision**: the code does something debatable and the right behavior
  is the person's call (does `null` clear a field? does a date without a
  time include the whole day?). Write the question and two or three options,
  each with what it would change.
- 🟠 **Hard to prove**: races, concurrency, external services. Keep the
  evidence and say why a unit test does not catch it.
- ⚪ **Dismissed**: the test passes. It was not a bug; say so in one line.

Once a suspect is classified, move its test out of the test folders into
`.claude/worktrees/audit-<domain>/drafts/` as `<name>.spec.ts.txt` (any
extension the runner ignores). The Stop gate runs the whole suite, and a
proof test fails on purpose: left in place, it stops you from ending the
turn. The text stays as written for the ticket.

Keep the worktree until the end of step 5: the ticket drafts go in it.

## 4. The table ⟵ stop here

Print one table and wait for explicit confirmation. Issue creation is not
cleanly reversible.

| #   | Kind | Title | Severity | Evidence | Files | Depends on | Auto-merge |
| --- | ---- | ----- | -------- | -------- | ----- | ---------- | ---------- |

- **Severity**: high (data loss, money, permissions), medium (wrong result
  a user sees), low (edge case).
- **Files**: the files the fix will change. Two tickets that share one get
  chained (`blocked-by-N`), as `/fabrica:write-ticket` rule 9 says.
- **Auto-merge**: suggest it only for small, test-fenced fixes; never for
  money, permissions or new business rules.

Below the table, the 🟠 and ⚪ in one line each. The person can drop rows,
change a 🔴 into a 🟡, or decide a 🟡 right there (then it becomes a 🔴
with the chosen behavior).

## 5. The tickets

Write the bodies in `.claude/worktrees/audit-<domain>/drafts/`, never in
`/tmp` or elsewhere in the project: removing the worktree removes them too,
with nothing to delete by hand (auto mode refuses a recursive `rm` even
when a rule allows it).

With the OK, create an epic for the audit
(`fabrica-epic create "[Epic] Audit: <domain> (<YYYY-MM>)" <body-file>`, with
the 🟠 and ⚪ listed in its body) and
then the tickets with `/fabrica:write-ticket` in batch mode, under that
epic:

- **🔴 Confirmed**: a normal ticket, label `pending`. The failing test goes
  complete in the issue body, as the first expected test: the worker pastes
  it, sees it fail and makes it pass.
- **🟡 Decision**: an issue with label `needs-decision`, never `pending`:
  the question, the options and what each would change. No worker takes it.
  Move its board card to Blocked (`fabrica-task-status N Blocked`). When the
  person decides, in a session: rewrite it as a ticket with
  `/fabrica:write-ticket` and swap `needs-decision` for `pending`.
- **🟠 Hard to prove**: only in the epic body, unless the person asks for a
  ticket.

Then remove the worktree, drafts included, as a command of its own:

```bash
git worktree remove --force .claude/worktrees/audit-<domain>
```

If the person drops the audit at the table, remove it there instead.

End with the epic link, the tickets created and the decisions waiting for
the person. Suggest `/clear` before the next domain.
