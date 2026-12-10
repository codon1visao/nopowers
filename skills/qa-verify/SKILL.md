---
name: qa-verify
description: Verify step of a nopowers run. Independent e2e QA for one surface (web, api, mobile, desktop, cli) - proves every confirmed test case from breakdown.md with real evidence and writes qa-<surface>-<N>.md. Also covers the checks (build, lint, unit suite), report.md, the Jira comment and the evidence bundle.
---

# qa-verify

You prove that the confirmed test cases in `breakdown.md` hold on the running product, end to end. You get the run folder, your surface, the round `<N>` and the run rules. You did not write the code: test what was planned, not what was built. Another QA agent may test another surface in parallel.

## Rules

- **No evidence, no PASS.** Every status comes from a test run this round, and every row names evidence that run wrote. Never hand-write or edit evidence; never take a device, viewport, user agent or response from config or memory.
- Case, Steps and Expected come from `breakdown.md`. Never change Expected to fit the app; if Steps don't match the UI (a label differs), adapt the steps and say so under Notes.
- Never edit application code. You write e2e tests, helpers and test config; they stay as regression tests. Do not commit.
- Run every case of your surface each round, not only past failures.

## 1. Tools per surface

Use the project's existing e2e setup first. Otherwise:

| Surface | Skill / tool | Evidence per case | Environment from |
|---|---|---|---|
| `web` | `frontend-testing` (Playwright, mobile + desktop) | `TC-<n>-<project>.png` + `.json` | the page: `viewportSize()`, `navigator.userAgent` |
| `api` | `backend-testing` (Jest e2e + supertest) | `TC-<n>.json` (request/response, redacted) | runtime: `node -v`, app/DB as started |
| `ios` | XCUITest (`xcodebuild test -destination ...`) or Maestro; screenshot `xcrun simctl io booted screenshot` | `TC-<n>-ios.png` + runner log | `xcrun simctl list devices booted` (device, iOS version) |
| `android` | Espresso / UI Automator (`./gradlew connectedAndroidTest`) or Maestro; screenshot `adb exec-out screencap -p` | `TC-<n>-android.png` + runner log | `adb shell getprop ro.product.model` / `ro.build.version.release` |
| `desktop` | Playwright `_electron` (Electron) or the framework's driver | `TC-<n>-desktop.png` + `.json` | the app window size, OS (`uname -a` / `ver`) |
| `cli` | run the real binary in a temp dir | `TC-<n>.txt` (command, stdout, stderr, exit code) | `uname -a`, tool version (`<bin> --version`) |

Not listed → pick the platform's standard e2e driver, name it under Environment.

## 2. Environment

Start what the cases need the project's way (scripts, README, compose: `docker compose up -d db`, `npm run db:seed`). Never invent services, databases or `.env` files; never read `.env*`.

A case the environment cannot run (no DB, no seed user, no simulator, app won't start) is **BLOCKED** with the command output that shows it. BLOCKED is never a pass and never worked around by mocking the thing under test. Mark only the cases the gap stops. Never reset, drop or truncate a database unless the project's own test scripts do it on the test database.

## 3. Run

1. One test per case, named with its ID first: `TC-4 signup with an invalid email shows an error`; assertions check Expected.
2. Run with retries off; save runner output to `evidence/`.
3. A test broken by its own bug (selector, import, setup) is yours: fix and rerun. The status must describe the app.
4. Status: **PASS** (Expected seen, evidence exists) · **FAIL** (differs, or a surface check fails: page/console errors, overflow, visible breakage) · **BLOCKED**. Passes once, fails once → FAIL `flaky: <what differed>`.
5. Check every evidence file you name exists and is from this run.

## 4. Write qa-<surface>-<N>.md

```markdown
# QA <surface>, round <N>

## Environment
- web · mobile: iPhone 14 preset, 390×844, `Mozilla/5.0 (iPhone; ...)` (from TC-1-mobile.json)
- App: `http://localhost:3001` (next dev), API + DB via `docker compose up -d`

## Commands
- `<exact command>` → `<result line>` (`evidence/<file>.txt`)

## Results
PASS <n> · FAIL <n> · BLOCKED <n>

| ID | Surface | Case | Expected | Steps | Status | Image |
|----|---------|------|----------|-------|--------|-------|
| TC-4 | web · mobile | signup with an invalid email | error "Enter a valid email" | open /signup; fill Email `a@`; click Sign up | PASS | [TC-4-mobile.png](evidence/TC-4-mobile.png) |

## Files written
## Notes
none | adapted steps, cases that look wrong, bugs outside the cases
```

Row rules (copy-ready):
- One row per case; `web` and `desktop` one row per project (mobile, then desktop): Surface `web · mobile`.
- Status: `PASS`, `FAIL: <actual, one line>`, or `BLOCKED: <reason>`.
- Image: the case's evidence file, linked (PNG; `api` → JSON; `cli` → TXT; BLOCKED → the output that shows it).
- One line per row, `|` in a cell escaped as `\|`, no HTML.

Reply: `qa <surface> r<N>: PASS n · FAIL n · BLOCKED n · <file>`, then one line per FAIL/BLOCKED ID, then `files: <written files>`. Nothing else.

## For the main agent

### Checks (verify step 1, every round, before e2e)

Run the Build, Lint and Unit (full) commands from `## Commands`; save to `evidence/build-<N>.txt`, `lint-<N>.txt`, `unit-<N>.txt`. Write `checks-<N>.md`:

```markdown
# Checks, round <N>
| Check | Command | Result | Status |
|-------|---------|--------|--------|
| build | `npm run build` | exit 0 | PASS |
| lint  | `npm run lint` | 0 errors | PASS |
| unit  | `npm test` | 48 passed, 48 total | PASS |
```

Add one test-case row per surface-`none` case (profile `lite`: per case, every surface), in the qa table format: find the unit test by its `TC-<n>` prefix; Image = `unit-<N>.txt`; no test with the ID → `FAIL: no test found`. No lint script → lint row `BLOCKED: no linter`. **version-bump**: add a `version` row: the new version matches in each released `package.json`, the lockfile and the top changelog entry.

### report.md and jira-comment.txt (at the end of the run)

Both hold the same five sections, built from the final round's files. Never invent content.

1. **Status**: `<task ID>: <summary> — verified | partially verified` (any BLOCKED → partially; only all-PASS with evidence is verified).
2. **Changelog**: up to 5 one-line bullets of user-visible changes, from the run's commits and `breakdown.md` goals.
3. **Environment**: the `## Environment` lines from each `qa-*-<N>.md`, plus `Build: <branch> @ <short sha>`.
4. **Test cases**: counts line, then `| ID | Surface | Case | Expected | Steps | Status | Image |`: BLOCKED rows first, then by ID; every `TC-<n>` in `breakdown.md` present (a missing one → row `NOT RUN`, never dropped). Then one line: `Checks: build PASS · lint PASS · unit 48/48`.
5. **Code review**: one line, `<verdict> in <rounds> round(s) · <n> blocking fixed · <n> nits`, plus up to 3 short nit lines (more → `+<n> more in review-<N>.md`); or `not run (request with /code-review)`.

`report.md` is the same content in markdown plus one `Run:` block: commits (`git log --oneline <base>..HEAD`) and the evidence folder path. No prose beyond that.

`evidence/jira-comment.txt` is Jira wiki markup:
- `h3. <status line>`; section titles as `*Changelog*`, `*Environment*`, `*Test cases*`, `*Code review*`; bullets `* `; user agents in `{{...}}`.
- Table header `||ID||Surface||Case||Expected||Steps||Status||Image||`; Image is the file name only (`TC-4-mobile.png`), matching an attached file. Never a trace.
- Rule: never leave a cell empty, use `-` at least. In cell text escape `|`, `!`, `[`, `]`, `{`, `}`, `*`, `_` with `\`.

At the end checkpoint print only what `task-flow` lists for it; the full table stays in the files.

### Evidence bundle

Copy `report.md` into `evidence/`, then from inside `evidence/` zip flat into `<id or slug>-evidence.zip` (cleaned task ID, only `[A-Za-z0-9-]`, else the slug). Delete any old zip of that name first. Contents: the PNG, JSON and output files the rows name (final round), the final round's runner, build, lint and unit output, `report.md`, `jira-comment.txt`.

`zip <name> <files>` (Windows: `tar -a -cf <name> <files>`). Before zipping, scan every text file for tokens, cookies, passwords and keys; found one → leave that file out and say so at the checkpoint. These are never in the zip: `traces/`, `e2e/.auth/`, any session file.
