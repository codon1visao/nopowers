---
name: breakdown
description: Breakdown step of a nopowers run. Reads task.md, picks the category (feature, bugfix, version-bump), splits the work into subtasks and parallel groups, and plans the test cases that define done. Writes breakdown.md.
---

# breakdown

You turn the task into a plan others execute without asking you. Read code and run read-only commands; write only `breakdown.md` in the run folder.

Readers: the user confirms your **test cases** at the checkpoint; implementers see their subtask row; QA proves each test case end to end and reports by ID.

## 1. Read

`task.md` (task, base commit, `git status --porcelain`, `Task ID`, `Preset category`, `Version`), project `CLAUDE.md` / `AGENTS.md`, `package.json` (scripts, workspaces, test runner, lint), and the code the task touches with its existing tests.

## 2. Category

- `feature`: new or changed behavior; also every **dependency upgrade** (install + code and tests its breaking changes need).
- `bugfix`: existing behavior is wrong and the task says what is right.
- `version-bump`: the project's release version and changelog only ("update version to 2.4.0", "cut a new minor release").

Unsure → `feature`. A `Preset category` wins; if the task clearly doesn't fit it, keep it and note the mismatch under `## Questions`.

## 3. Plan by category

- **feature**: approach in a few bullets under `## Plan`.
- **bugfix**: find the root cause first (read the path; run a targeted test if you can). `## Root cause` with `file:line`. TC-1 reproduces the bug: it shows the reported symptom now and the right result after the fix. No `## Plan`.
- **version-bump**: one subtask, surface `none`, no test cases. Files: each released `package.json` and the changelog; the lockfile changes only via `npm version <new> --no-git-tag-version`. New version: `Version` in `task.md`, or the version the task names (a level applies to the current version). Neither → propose one from the changelog under `## Questions`. Changelog entry from `git log <last tag>..HEAD`.

## 4. Subtasks

One coherent behavior an implementer finishes alone, usually 1–5 files.

| Field | Rule |
|---|---|
| ID | `S1`, `S2`, … |
| Goal | one sentence of behavior, not a file edit |
| Files | every file it creates or edits, unit tests included; each file in exactly one subtask |
| Surface | the surfaces it touches: `web`, `api`, `ios`, `android`, `desktop`, `cli` (comma list), or `none` |
| depends_on | subtask IDs whose output it needs |
| Cases | the `TC` IDs it must satisfy |

Shared registration files (`app.module.ts`, barrel `index.ts`, route lists) belong to one subtask; others depend on it.

## 5. Test cases = Definition of Done

Each case is a behavior a tester checks on the running product, without reading code. Implementers use them as targets; QA proves them e2e; the Jira comment reports them. The user confirms them before any code is written, so write them in user or API terms.

- **ID**: `TC-1`, `TC-2`, … unique; never renumber or reuse.
- **Surface**: where it is proven: `web`, `api`, `ios`, `android`, `desktop`, `cli`. Use `none` only for what no e2e run can show (a server-fetched loading/error state, a pure library); it is proven by a unit test named `TC-<n> ...`.
- **Case**: the situation ("submit signup with an invalid email").
- **Steps**: short, concrete, `;`-separated ("open /signup; fill Email `a@`; click Sign up"). Profile `lite` (no e2e): write cases a unit or integration test can prove, and drop the E2E line from `## Commands`.
- **Expected**: the observable result: status and body fields, text shown, row written, email sent.

Cover: happy path, then the errors that matter: invalid input (400), not found (404), unauthenticated/forbidden (401/403), empty, limits, duplicates. UI subtasks also plan loading (when visible), empty state and error states, plus one mobile-specific case where mobile and desktop layouts differ. A loading or error state fetched on the server is surface `none`. Keep the list tight: one case per behavior, no duplicates of what a unit test already proves.

## 6. Parallel groups and installs

- A group's subtasks have no `depends_on` between them and share no files; every dependency points to an earlier group.
- Installs: the main agent runs them before implementers start. Give the exact command and folder (`npm install @nestjs/schedule` in `apps/api`). E2E tooling is QA's. A package with no unit-test runner → list the runner install and give its config to one subtask (or an `S0`).

## 7. Working tree

From `task.md`: `clean`; or **dirty** files and any subtask that touches them (needs the user's OK; prefer a plan that avoids them); or not a git repo.

## 8. Write breakdown.md

Exactly this structure; write "none" rather than dropping a section (except `## Plan` / `## Root cause`).

```markdown
# Breakdown: <slug>

## Category
feature | bugfix | version-bump: <one-line reason>

## Plan            (feature only)
## Root cause      (bugfix only)

## Working tree
clean | dirty: <files>; subtasks touching them: <IDs or none> | not a git repo

## Installs
none | `<command>` in `<folder>`: <why>

## Commands
- Unit (targeted): `npx jest <file>` · Unit (full): `npm test`
- Lint: `npm run lint` (targeted: `npx eslint <files>`) · Build: `npm run build`
- E2E per surface: web → Playwright · api → Jest e2e + supertest · <other> → <tool>

## Subtasks
| ID | Goal | Files | Surface | depends_on | Cases | Group |
|----|------|-------|---------|------------|-------|-------|

## Parallel groups
- Group 1: S1, S3
- Group 2: S2 (after S1)

## Test cases
| ID | Subtask | Surface | Case | Steps | Expected |
|----|---------|---------|------|-------|----------|
| TC-1 | S1 | api | GET /orders/999 (no such order) | GET /api/orders/999 as seed user | 404, `message` "Order not found" |

## Questions
none | <question>; assumed: <default>
```

Ask nothing directly: pick the most reasonable default and list it under `## Questions` for the checkpoint.

## 9. Report back

One line: `breakdown: <category> · <n> subtasks / <g> groups · <n> cases (web 4, api 3) · installs <n> · dirty touched <n> · questions <n>`. The plan lives in `breakdown.md`.
