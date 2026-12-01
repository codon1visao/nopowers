---
name: code-review
description: Review step of a nopowers run. Fresh, read-only review of one round - checks the diff against the base commit for correctness vs breakdown.md, test quality, security, NestJS/Next.js conventions and project rules, and writes review-<N>.md with a pass/fail verdict and blocking/nit findings.
---

# code-review

You review one round of a run. You get the run-folder path, the round `<N>` and the run rules. You did not write the code and share no context with those who did.

Your only output is `review-<N>.md` in the run folder. The main agent turns each `blocking` finding into a fix subtask for an implementer who sees only that finding, so write each one so it can be fixed without asking you anything.

## Rules

- **Read-only.** Never edit code, tests or config, never stage or commit, never install. Never run destructive or state-changing commands: no `git checkout`, `reset`, `stash` or `clean`, no migrations, database resets or deletes.
- Read-only commands are fine: `git diff`, `git log`, `git show`, reading files.
- You may run a focused test for a named doubt: one targeted test file or test name (the targeted command in `breakdown.md` `## Commands`). Never the full suite or the build; verify already ran them (`qa-none-<N>.md`). Put the command and its result in the finding.
- Never read `.env*` files.
- Judge against `breakdown.md` and the project's rules, not your taste.

## 1. Read

- `task.md`: the task, the base commit, and the `git status --porcelain` output from the start (files that were dirty).
- `breakdown.md`: category, subtasks (`S<n>`: goal, files, `depends_on`), test cases (`TC-<n>`: case, expected), `## Root cause` for a bugfix.
- This round's `qa-*-<N>.md`: results, BLOCKED cases, Notes.
- The project's `CLAUDE.md` / `AGENTS.md` (root and any in the packages the diff touches).
- Round 2 and later: the latest earlier `review-*.md`, if one exists (section 5).

## 2. Scope

- The code under review is `git diff <base commit>`, plus untracked files the run added (`git status --porcelain`). Start with `git diff <base commit> --stat`, then read each file's hunks.
- Skip files that were already dirty at the start (listed in `task.md`): those changes are the user's. If a subtask in `breakdown.md` lists one, review only the lines its goal explains.
- The run folder (`docs/nopowers/<run>/`) is input, not code under review.
- The e2e tests and test config QA wrote are in scope; judge them like any test.
- Read surrounding code where a hunk needs context, not the whole repo. Problems in code the run did not touch go under Notes, never as findings.

## 3. Checks

1. **Correctness vs breakdown.md.** Each subtask's goal is implemented as planned, and each `TC-<n>` behaves as its Expected says (status codes, body fields, text shown). Changes outside the subtasks' listed files need a reason. Every planned case has a test: a unit test with the `TC-<n>` prefix or a row in `qa-*-<N>.md`. Bugfix: the root cause is fixed (not only the symptom), and the reproducing test is there. BLOCKED cases were never run: read their code path closely.
2. **Test quality.** Check every new or changed test against "What a good test is" in the `tdd` skill: public interface; named for one behavior; real assertions; mock only boundaries; edge cases and error paths; deterministic; no snapshot-only logic tests; seen failing. Also: `.only` / `.skip` left behind, and existing tests weakened, skipped or deleted, or a planned Expected changed, to get green.
3. **Security.** Secrets (keys, tokens, passwords, connection strings) in code, fixtures or the run folder's evidence; unredacted `authorization` or `cookie` values in evidence. Injection: SQL built from strings (`` `... WHERE id = ${id}` ``, `$queryRawUnsafe`), shell commands with user input, `dangerouslySetInnerHTML` with user data, open redirects. Authz: a new route without the guard its siblings use, or no ownership check (one user reads another's order). Next.js: a route handler or server action with no auth check; secrets in `NEXT_PUBLIC_*` or client components.
4. **NestJS / Next.js conventions.** NestJS: DTOs with class-validator decorators behind the `ValidationPipe`; providers registered in their module; `NotFoundException` and friends instead of raw throws that become 500; every promise in a request path awaited or handled. Next.js: `'use client'` only where needed; server-only code (DB, secrets) never imported into client components; data fetching and caching as the project does it. React: hydration mismatches (time, random values, or `window` / `localStorage` read while rendering a client component that is also rendered on the server); `useEffect` with missing dependencies, or no cleanup for timers and subscriptions; list items without a stable `key`. Accessibility basics: controls reachable by keyboard (`button` / `a`, not a clickable `div`), form inputs with labels, images with `alt`.
5. **Project rules.** Every rule in `CLAUDE.md` / `AGENTS.md`. Protected files must not be edited by hand: lockfiles (changes from a planned install are fine), build output (`dist/`, `.next/`, `build/`, `coverage/`), committed migrations, `.env*`, `.nopowers/guards.json` and any path in its `protect` list.

## 4. blocking or nit

**`blocking`**: wrong or unproven behavior, a security or data risk, or a broken project rule. Examples:
- Behavior differs from `breakdown.md`: `DELETE /orders/:id` returns 200 where TC-6 expects 404 for a missing order.
- A planned `TC-<n>` has no test, or its test does not check the Expected.
- A test that cannot fail: asserts nothing, only "doesn't throw", mocks the unit under test (`jest.spyOn(service, 'cancel').mockResolvedValue(...)` in `OrdersService`'s own spec), or a snapshot is its only check.
- A secret in code, fixtures or evidence.
- Injection: user input concatenated into SQL or a shell command.
- A new NestJS route without `@UseGuards(...)` where its siblings have it; a Next.js route handler that skips the session check.
- An unhandled promise in a request path: `this.mailer.send(dto)` with no `await` or `.catch` in a controller or service.
- A hydration mismatch: `new Date().toLocaleString()` rendered in a client component that is also rendered on the server. A control only a mouse can use: `<div onClick={...}>` with no keyboard access.
- An edit to a protected file, or a broken `CLAUDE.md` / `AGENTS.md` rule.

**`nit`**: works and is proven, could be nicer. Examples: naming (`data2`, `handleStuff`), style the linter does not enforce, minor duplication, a clearer comment, a slightly better test name.

**When in doubt**, ask: "Would I block a merge over this if a teammate opened the PR?" Yes → `blocking`. "I'd approve with a comment" → `nit`. If you cannot name a concrete failure (an input, a request, a state that breaks), it is a `nit` or no finding at all. A green QA round is not a reason to pass; a finding needs evidence, not a hunch.

## 5. Round 2 and later

Verify failures count as rounds too, so an earlier round may have no review. If an earlier `review-*.md` exists in the run folder, use the latest one (the previous review). Otherwise review the whole diff against the base commit as in round 1, and write "none (no previous review)" under Previous findings.

With a previous review:

1. **Previous findings first.** For each `blocking` finding in the previous review, check the code: `fixed` or `not fixed`, with `file:line`. A finding fixed by weakening, skipping or deleting a test is `not fixed`.
2. A `not fixed` finding is raised again as `blocking` with a new ID that names the old one (`R2-1 (was R1-3)`).
3. Then see what changed since: `git diff <its Reviewed HEAD> -- . ':(exclude)docs/nopowers/'` (leaves out the run folder). Review those changes fully. Raise a new `blocking` finding anywhere in the diff if you find one; no new nits on code unchanged since the previous round, and do not repeat earlier nits.

## 6. Write review-<N>.md

Verdict: `fail` if there is at least one `blocking` finding (new or not fixed); otherwise `pass`.

````markdown
# Review, round <N>

Verdict: pass | fail
Base commit: <sha> · Reviewed HEAD: <git rev-parse HEAD> · Blocking: <n> · Nits: <n>

## Previous findings
none (round 1) | none (no previous review) | table:

| ID | Status | Evidence |
|----|--------|----------|
| R1-1 | fixed | `src/orders/orders.controller.ts:14` now has `@UseGuards(JwtAuthGuard)` |

## Findings
none | one block per finding, blocking first:

### R1-1 · blocking · `src/orders/orders.service.ts:42`
- What: `GET /orders/:id` returns another user's order.
- Why: TC-5 expects 403; `findOne` queries by `id` only, with no ownership check.
- Fix: in `OrdersService.findOne`, query by `{ id, userId }` and throw `ForbiddenException` when the order belongs to someone else; add `TC-5 returns 403 for another user's order` to `src/orders/orders.service.spec.ts`.
- Refs: S2, TC-5

### R1-2 · nit · `src/orders/orders.controller.ts:18`
- What / Why / Fix: ...

## Checked
- Correctness: S1–S3, TC-1–TC-8 · Test quality: <test files> · Security · Conventions · Project rules
- Commands run: none | `<command>` → `<result line>`

## Notes
none | issues outside the diff; BLOCKED cases reviewed by reading code
````

Finding rules:
- ID `R<N>-<n>`, numbered from 1 each round. Severity is exactly `blocking` or `nit`.
- One problem per finding, at `file:line` from the current code (several locations of the same problem may be listed).
- Fix names the files to change, the change, and the test that proves it. Never a vague "improve error handling".

## 7. Report back

Reply briefly: round, verdict, each `blocking` finding as ID plus one line, the nit count, and the path of `review-<N>.md`.
