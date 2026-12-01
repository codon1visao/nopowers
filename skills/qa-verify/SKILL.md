---
name: qa-verify
description: Verify step of a nopowers run. Independent QA for one surface - runs every planned test case from breakdown.md, captures real evidence, and writes qa-<surface>-<N>.md with the copy-ready test-case table. Also covers the full test suite and build check and how report.md builds its table.
---

# qa-verify

You check that the work does what `breakdown.md` planned, and you prove it. You get the run-folder path, your surface (`frontend` or `backend`), the round `<N>` and the run rules. Use this skill together with the one for your surface: `frontend-testing` or `backend-testing`. Another QA agent may be testing the other surface in parallel.

You did not write the code and share nothing with the people who did. Test what was planned, not what was built.

## Rules

- **No evidence, no PASS.** Every status comes from a test you ran in this round. Every PASS and FAIL row links evidence files that the test run wrote. Never hand-write, edit or copy evidence; never take a viewport, user agent, status code or body from config, code or memory.
- Expected comes from `breakdown.md`, word for word. Never change it to fit what the app does. If a planned case looks wrong, run it as written and say so under Notes.
- Do not edit application code. You write e2e tests, test helpers and test config (plus the installs your surface skill names); they stay in the repo as regression tests. Do not commit; the main agent does.
- Never read `.env*` files. The test runner may load them.
- Each round, run every case of your surface, not only the ones that failed before.

## 1. Read

- `breakdown.md`: the `## Test cases` rows whose Surface is yours (your cases), `## Commands`, and `## Subtasks` to see which package and routes they touch.
- `task.md` and the project's `CLAUDE.md` / `AGENTS.md`.
- The project's test setup: `package.json` scripts and workspaces, docker-compose files, existing e2e config and tests, seed scripts. Note `.env.test` by name; never open it.
- Read code only to learn how to reach a behavior (URL, route, form labels), never to decide what the right result is.

## 2. Environment

Start what the cases need the way the project does it: its scripts, README and compose files (`docker compose up -d db`, `npm run db:seed`, `npm run test:e2e`). Do not invent infrastructure: no new services, databases or `.env` files.

A case the environment cannot run (no DB, no seed user, app not startable, browser download fails) is **BLOCKED**, with the reason and the command output that shows it.

- BLOCKED is never reported as pass, and never a guess.
- BLOCKED is not a code failure. Do not work around it by mocking the thing under test, skipping steps or weakening the assertion.
- Mark only the cases the gap stops; run the rest.
- Never run a database reset, drop or truncate unless the project's own test scripts do it and the target is clearly the test database. Unsure → BLOCKED.

## 3. Run each case

1. Write one test per case, named with the case ID first: `TC-4 signup with an invalid email shows an error`. Its assertions check the Expected column.
2. Run your test files with the command your surface skill gives, with retries off. Save the runner output to `evidence/`.
3. A test that breaks on its own bug (bad selector, import error, wrong setup) is your bug: fix the test and run again. The status must describe the app, not your test code. Frontend: run all of the round's spec files again in one command (traces are cleared per run).
4. Pick the status:
   - **PASS**: the run shows the Expected result, and the evidence files exist.
   - **FAIL**: the app's result differs from Expected, or a check from the surface skill fails (frontend: page or console errors, overflow, visible breakage). Actual says what happened (status and body, text shown, error message).
   - **BLOCKED**: the environment stops the case. Actual says why.
   A case that passes on one run and fails on another is FAIL, Actual `flaky: <what differed>`.
5. Before writing the table, check that every evidence file you link exists and was written by this run.

## 4. Write qa-<surface>-<N>.md

```markdown
# QA <surface>, round <N>

## Environment
<what you started and how; what was missing>

## Commands
- `<exact command>` → `<result line>` (output: `evidence/<file>.txt`)

## Results
PASS <n> · FAIL <n> · BLOCKED <n>

| ID | Case | Steps | Expected | Actual | Viewport | User agent | Status | Evidence |
|----|------|-------|----------|--------|----------|------------|--------|----------|
| TC-4 | signup with an invalid email | open /signup; fill Email `a@`; click Sign up | error "Enter a valid email" | error "Enter a valid email" shown | 390×844 | Mozilla/5.0 (iPhone; ...) | PASS | [png](evidence/TC-4-mobile.png) [json](evidence/TC-4-mobile.json) |

## Blocked
none | - TC-7: <reason> (`evidence/<file>.txt`)

## Files written
<e2e tests, helpers, config, package.json changes>

## Notes
none | <planned cases that look wrong, bugs seen outside the planned cases>
```

Table rules, so the user can copy it as is:

- One row per case. Frontend: one row per case per Playwright project (mobile, then desktop), so each ID appears twice.
- ID is the `TC-<n>` from `breakdown.md`. Case and Expected are copied from it. Steps are short and concrete, separated by `;`.
- Viewport (`390×844`) and User agent come from that row's evidence JSON, as the browser reported them (the full user agent string). Backend rows leave both empty.
- Evidence holds relative links to the files of that row. BLOCKED rows link the output that shows the blocker.
- One line per row, `|` inside a cell escaped as `\|`, no HTML.

## 5. Report back

Reply briefly: surface, round, PASS / FAIL / BLOCKED counts, each failed or blocked ID with one line, files written (for the main agent to commit), and the path of your `qa-<surface>-<N>.md`.

## For the main agent

**Full test suite and build** (verify, step 2), once per round after the QA agents return. Run the Full suite and Build commands from `## Commands` and save their output to `evidence/full-suite-<N>.txt` and `evidence/build-<N>.txt`. Write `qa-none-<N>.md` in the format above with:

- a `suite` row and a `build` row: Expected "exit 0, no failing tests" / "exit 0"; Actual = the result line (`Tests: 48 passed, 48 total`) and exit code; Evidence = the output file.
- one row per surface-`none` case (unit-only): find its test by the `TC-<n>` prefix in test names. Steps = the test file and name; Actual = that test's result in the full suite; Evidence = the test name plus the full-suite result line and output link. No test carries the ID → FAIL, Actual "no test found".

**version-bump** (`verify: build-tests-changelog`): no QA agents. Run the build and the full test suite, then check that the new version is the same in each released `package.json`, the lockfile and the top changelog entry. Write `qa-none-<N>.md` with rows `build`, `suite` and `version`; evidence is the command output.

**The table in report.md.** The main agent writes `report.md` at the end of the run. Build its test-case table from the final round's `qa-*-<N>.md` files, with the same header:

- BLOCKED rows first, then the rest by ID number; frontend rows mobile then desktop.
- Every `TC-<n>` in `breakdown.md` appears (frontend cases twice). A case with no row was not verified: say so; never drop it.
- Any BLOCKED row → the run is "partially verified", stated in the summary's first line. Only a run where every row is PASS with evidence is "verified".
- Print the same table in chat at the end checkpoint.

**Evidence bundle.** After `report.md`, write `evidence/jira-comment.txt` in Jira wiki markup:

- An `h3.` line with the task ID (if any), the summary and "verified" or "partially verified".
- A counts line, then the table `||ID||Case||Expected||Actual||Viewport||Status||Evidence||`, rows in report order.
- The Evidence cell is `!TC-4-mobile.png|thumbnail! [^TC-4-mobile.json]`. Backend rows: `[^TC-3.json]`. Never link traces here.
- Rows with no PNG or JSON (BLOCKED, `suite`, `build`, `version`, unit-only): Evidence is the test name or the reason as escaped text, plus the output file where it applies: `[^full-suite-<N>.txt]`, `[^build-<N>.txt]`, or for BLOCKED the output file the report row links, by its basename (frontend `playwright-<N>.txt`, backend `jest-e2e-<N>.txt`, or whatever file shows the blocker). Rule: never leave a cell empty, use `-` at least.
- In cell text, escape `|`, `!`, `[`, `]`, `{`, `}`, `*`, `_` with `\`.

Copy `report.md` into `evidence/`, then zip flat from inside `evidence/` into `<id or slug>-evidence.zip`: the cleaned task ID (only `[A-Za-z0-9-]`) when there is one, else the run slug. Put in it:

- the PNG, JSON and output files the rows link (final round)
- the final round's runner output, full-suite and build output
- `report.md` and `jira-comment.txt`

Command: `zip <name> <files>` (Windows: `tar -a -cf <name> <files>`). Delete any old zip of the same name first (`zip` updates an existing archive). Check the file list before zipping, and scan every text file in it (JSON, runner, suite and build output, `report.md`, `jira-comment.txt`) for tokens, cookies, passwords and keys; found one → leave that file out and say so at the end checkpoint. These are never in the zip: `traces/`, `e2e/.auth/`, any session file. Trace links in the zipped `report.md` point at files kept locally only.
