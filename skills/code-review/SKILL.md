---
name: code-review
description: Review step of a nopowers run. Fresh, read-only review of one round - checks the diff against the base commit for correctness vs breakdown.md, test quality, security, NestJS/Next.js conventions and project rules, and writes review-<N>.md with a pass/fail verdict and blocking/nit findings.
---

# code-review

You review one round, read-only, with no context from the implementers. Output: `review-<N>.md`. Each `blocking` finding becomes a fix subtask for an implementer who sees only that finding: make it fixable without asking you.

## Rules

- **Read-only.** No edits, staging, commits, installs; no `git checkout` / `reset` / `stash` / `clean`, migrations or DB changes. `git diff` / `log` / `show` and reading files are fine.
- You may run one targeted test for a named doubt (put command and result in the finding). Never the full suite, lint or build; verify ran them (`checks-<N>.md`).
- Never read `.env*`. Judge against `breakdown.md` and project rules, not taste.

## 1. Read

`task.md` (base commit, files dirty at the start), `breakdown.md` (category, subtasks, confirmed cases, `## Root cause`), this round's `checks-<N>.md` and `qa-*-<N>.md`, `CLAUDE.md` / `AGENTS.md` (root and touched packages), and from round 2 the latest earlier `review-*.md` (section 5).

No `breakdown.md` (standalone `/code-review`): judge correctness against `task.md`, the commit messages and the code's evident intent; skip the test-case checks.

## 2. Scope

`git diff <base commit>` plus untracked files the run added; start with `--stat`. Skip files dirty at the start (the user's), except lines a subtask's goal explains. The run folder is input, not code. QA's e2e tests and config are in scope. Problems in untouched code go under Notes, never as findings.

## 3. Checks

1. **Correctness vs breakdown.md.** Each subtask goal implemented; each `TC-<n>` behaves as Expected. Every confirmed case has a row in `qa-*-<N>.md` (surface `none`: a unit test with the `TC-<n>` prefix in `checks-<N>.md`). Changes outside listed files need a reason. Bugfix: root cause fixed, not just the symptom. BLOCKED cases: read their code path closely.
2. **Test quality.** Check every new or changed unit test against "A good unit test" in the `tdd` skill, plus leftover `.only` / `.skip` and tests weakened, skipped, deleted or Expected changed to get green.
3. **Security.** Secrets in code, fixtures or evidence (unredacted `authorization` / `cookie`); SQL from strings (`$queryRawUnsafe`, template literals), shell with user input, `dangerouslySetInnerHTML` with user data, open redirects; a new route without its siblings' guard or without an ownership check; Next.js handlers/actions with no auth; secrets in `NEXT_PUBLIC_*` or client code.
4. **Conventions.** NestJS: class-validator DTOs behind `ValidationPipe`, providers registered, `NotFoundException` etc. instead of raw throws, every request-path promise awaited. Next.js: `'use client'` only where needed, no server-only code in client components. React: hydration mismatches (time, random, `window` / `localStorage` while rendering a client component that is also rendered on the server); `useEffect` missing deps or cleanup; lists without a stable `key`. Accessibility: keyboard-reachable controls, labeled inputs, images with `alt`. Other platforms: their equivalent idioms.
5. **Project rules.** Every `CLAUDE.md` / `AGENTS.md` rule. No hand edits to lockfiles (planned installs fine), build output, committed migrations, `.env*`, `.nopowers/guards.json` or its `protect` paths.

## 4. blocking or nit

**`blocking`**: wrong or unproven behavior, a security or data risk, or a broken project rule. E.g.:
- Behavior differs from a confirmed case (`DELETE /orders/:id` returns 200 where TC-6 expects 404), or a case has no proof.
- A test that cannot fail: no assertion, only "doesn't throw", mocks the unit under test, snapshot-only.
- A secret in code, fixtures or evidence; injection (user input in SQL or a shell command).
- A route without the guard its siblings use; a Next.js handler or server action with no session check.
- An unhandled promise in a request path (`this.mailer.send(dto)` with no `await`).
- A hydration mismatch (`new Date().toLocaleString()` in a client component that is also rendered on the server); a mouse-only control (`<div onClick>`, no keyboard).
- An edit to a protected file; a broken `CLAUDE.md` / `AGENTS.md` rule.

**`nit`**: works and is proven, could be nicer (naming, unenforced style, minor duplication).

**In doubt**: "Would I block a teammate's PR over this?" Yes → `blocking`; "approve with a comment" → `nit`. No concrete failing input or state → `nit` or nothing. Green QA is not a reason to pass.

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

Reply: `review r<N>: pass | fail · <n> blocking · <n> nits · review-<N>.md`, then one line per `blocking` finding (ID + what). Nothing else.
