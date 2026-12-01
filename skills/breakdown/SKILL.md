---
name: breakdown
description: Breakdown step of a nopowers run. Reads task.md, picks the category (feature, bugfix, version-bump), splits the work into subtasks with planned test cases and parallel groups, and writes breakdown.md.
---

# breakdown

You turn the task into a plan that implementers and QA can work from without asking you anything. You get the run-folder path and the run rules. You read code and run read-only commands; you write one file, `breakdown.md` in the run folder. No code, no tests, no edits anywhere else.

The main agent shows `breakdown.md` to the user at the after-breakdown checkpoint, then dispatches one implementer per subtask. Implementers see only their subtask row, its test cases and the shared sections. QA tests against the test cases, not the code, and reports by case ID. Write for those readers.

## 1. Read

- `task.md`: the task, base commit, branch, `git status --porcelain` output, and any `Task ID`, `Preset category` and `Version`.
- The project's `CLAUDE.md` / `AGENTS.md`, `package.json` (scripts, workspaces, test runner: Jest or Vitest), and the code the task touches. Find the existing tests next to that code and how they are named (`*.spec.ts`, `*.test.tsx`).

## 2. Categorize

Pick exactly one:

- `feature`: new or changed behavior. Also every **dependency upgrade** ("bump next to 15", "upgrade @nestjs/core"): the install plus the code and tests its breaking changes need.
- `bugfix`: existing behavior is wrong and the task says what should happen instead.
- `version-bump`: the project's own release version and changelog only. Nothing else changes.

Can't tell → `feature`.

`task.md` has a `Preset category` (a command set it) → use it. If the task clearly doesn't fit (a `/task` that is really a bug), keep it and write the mismatch, with the category you would pick, under `## Questions`. Never switch on your own.

## 3. Plan by category

**feature.** Decide the approach in a few bullets (`## Plan`), then split it into subtasks (step 4).

**bugfix.** Locate the root cause before planning: read the code path, run the existing targeted test or a read-only command that shows the bug if you can. Write the root cause in `## Root cause` with `file:line`. Plan the fix as one subtask (or a few). Its first test case reproduces the bug: it fails on the current code with the reported symptom and passes after the fix. No `## Plan` section.

**version-bump.** One subtask, surface `none`, no test cases. List the files: the version field (`package.json`, plus each workspace package that is released with it) and the changelog. The lockfile's own version changes only through the package manager (`npm version <new> --no-git-tag-version`), never by hand. Take the new version from `Version` in `task.md`, or the version the task names: a level (`patch`, `minor`, `major`) is applied to the current version; an exact version is used as is. If neither exists, propose one from the changelog and semver and put it under `## Questions`. Changelog entry: from `git log <last tag>..HEAD`. Put the build and test commands under `## Commands`.

## 4. Subtasks

One subtask = one coherent behavior an implementer can finish and test alone, usually 1–5 files.

- **ID**: `S1`, `S2`, … in order.
- **Goal**: one sentence of behavior ("cancel an order and email the customer"), not "edit orders.service.ts".
- **Files**: every file it creates or edits, test files included. A file belongs to exactly one subtask.
- **surface**: `frontend` (Next.js pages, components, client code), `backend` (NestJS controllers, services, API), `both`, or `none` (config, scripts, shared libs with no UI or API change). QA runs one agent per surface present.
- **depends_on**: subtask IDs whose output this one needs (a type, a module export, an endpoint). Empty if none.
- **Tests**: the IDs of its planned test cases.

Shared registration files (`app.module.ts`, a barrel `index.ts`, a route list, a nav config) are a common collision. Give each to one subtask and make the others that need it depend on that subtask, or make a small subtask that owns it.

## 5. Test cases

Every feature and bugfix subtask has at least one. Each case is a behavior someone outside the code can check:

- **ID**: `TC-1`, `TC-2`, … unique across the whole breakdown. Never renumber or reuse an ID once written; QA and review report against them.
- **Surface**: `frontend` or `backend` (who checks it end to end), or `none` (unit-level only, no UI or API).
- **Case**: the situation, in user or API terms: "GET /orders/:id for a missing order", "submit the signup form with an invalid email".
- **Expected**: the observable result: status code and body fields, the text or element shown, the row written, the email sent.

Cover the happy path, then the edge cases and error paths that matter: empty input, invalid input (400), not found (404), unauthenticated / forbidden (401/403), limits and boundaries, duplicate submits. Implementers write a test for each listed case; anything you leave out goes untested.

A frontend subtask also plans cases for the states its UI shows: loading (when the user can see it), empty state, and error (the API fails or returns an error). A loading or error state the e2e run cannot produce (data fetched on the server) is planned as a surface `none` component test with `fetch` stubbed. Add one mobile-specific case where the mobile and desktop layouts differ (the menu collapses, a table becomes cards).

## 6. Parallel groups

Group subtasks so the main agent can dispatch each group in parallel:

- Subtasks in one group have no `depends_on` between them and share no files.
- Every `depends_on` points to an earlier group.
- Group 1 holds everything with an empty `depends_on`, unless two of them share a file (then fix the files, step 4).

## 7. Installs

New or upgraded packages are installed once by the main agent before any implementer starts; implementers never install. For each, give the exact command and the package folder: `npm install @nestjs/schedule` in `apps/api`, `npm install -D @testing-library/user-event` in `apps/web`. Leave e2e tooling to QA; list only what the subtasks' code and unit/integration tests need. None → write "none".

A package a subtask touches has no unit-test runner (common in a fresh Next.js app) → list its install under Installs (`npm i -D vitest @vitejs/plugin-react jsdom @testing-library/react` in `apps/web`) and give the runner config (`vitest.config.ts`, the `test` script) to one subtask, or to a small `S0` the others depend on.

## 8. Working tree

From the `git status --porcelain` output in `task.md`:

- Clean → write "clean".
- **dirty** → list the files, and name any subtask whose files include one. Those need the user's OK at the checkpoint; prefer a plan that avoids them.
- Not a git repo → say so.

## 9. Write breakdown.md

Use exactly this structure, in this order. Omit `## Plan` / `## Root cause` when the category doesn't use it; write "none" in an empty section rather than dropping it.

```markdown
# Breakdown: <slug>

## Category
feature | bugfix | version-bump: <one-line reason>

## Plan            (feature only)
- <approach bullets>

## Root cause      (bugfix only)
<what is wrong, file:line, why>

## Working tree
clean | dirty: <files>; subtasks touching them: <IDs or none> | not a git repo

## Installs
none | `<command>` in `<folder>`: <why>

## Commands
- Targeted test: `<e.g. npx jest <file>>` (or `npx vitest run <file>`)
- Full suite: `<e.g. npm test>`
- Build: `<e.g. npm run build>`

## Subtasks
| ID | Goal | Files | Surface | depends_on | Tests | Group |
|----|------|-------|---------|------------|-------|-------|
| S1 | ... | `src/orders/orders.service.ts`, `src/orders/orders.service.spec.ts` | backend | | TC-1, TC-2 | 1 |

## Parallel groups
- Group 1: S1, S3
- Group 2: S2 (after S1)

## Test cases
| ID | Subtask | Surface | Case | Expected |
|----|---------|---------|------|----------|
| TC-1 | S1 | backend | GET /orders/999 (no such order) | 404, body `{ "message": "Order not found" }` |

## Questions
none | <question, and the default you assumed>
```

Ask nothing directly. If something is unclear, choose the most reasonable default, plan with it, and record it under `## Questions` so the user can correct it at the checkpoint.

## 10. Report back

Reply briefly: category, number of subtasks and groups, installs, dirty files touched, and any questions. The details live in `breakdown.md`.
