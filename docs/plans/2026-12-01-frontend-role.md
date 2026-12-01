# Frontend Role and Evidence Bundle Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make frontend runs catch broken pages (runtime errors, mobile layout, signed-in pages, better failure context), plan and review frontend work better, and end every run with a Jira-ready evidence zip.

**Architecture:** Markdown-only changes to five skills and the task-flow workflow, pinned by required-string tests in `tests/content.test.js`. The evidence fixture code lives in `skills/frontend-testing/SKILL.md` as an example the QA agent copies into the target project.

**Tech Stack:** Markdown skills, zero-dependency Node tests (`node --test`).

**Spec:** `docs/specs/2026-12-01-frontend-role-design.md`

## Global Constraints

- Each `SKILL.md` ≤ 200 lines (frontend-testing is 124 now, qa-verify 104, breakdown 132, code-review 114, tdd 95).
- Skills and workflows name actions, not tool names (existing lint, `TOOL_NAMES` in the test).
- Evidence never goes in git; the zip lives in `evidence/` (already gitignored).
- Never in the zip: `traces/`, `e2e/.auth/`, any `storageState` file.
- Page error or console error → FAIL; failed request → FAIL only when Expected says so; mobile sideways scroll → FAIL.
- Exact names: `e2e/.auth/user.json`, `evidence/traces/`, `evidence/jira-comment.txt`, `evidence/<id or slug>-evidence.zip` (cleaned task ID when there is one, else the slug).
- Jira markup: thumbnails `!TC-4-mobile.png|thumbnail!`, attachment links `[^TC-4-mobile.json]`, header row `||ID||...||`.
- Not run in a live Jira or a live Next.js app: say so in README, never claim it.

## Review Focus

1. A case whose Expected is an error response (401 on a bad login) must not FAIL just because the browser logged a failed request. Pinned in Task 1 (`Failed to load resource`, `only when its Expected`).
2. The sign-in session file or a trace ending up in the zip leaks cookies to Jira. Pinned in Task 2 (`never in the zip` strings) and Task 1 (`e2e/.auth/`).
3. Evidence JSON for a FAIL caused only by console errors must say so in its `status`, so the table and the runner agree. Pinned in Task 1 (`consoleErrors`, `pageErrors`).
4. Cell text with `|` or `!` breaking the Jira table. Pinned in Task 2 (escape rule string).
5. A run with no ID still gets a zip name. Pinned in Task 2 (`<id or slug>`).

---

### Task 1: frontend-testing — errors, layout, sign-in, traces

**Files:**
- Modify: `skills/frontend-testing/SKILL.md` (§2 config, §3 fixture, §4 tests, §5 run, §6 rows)
- Test: `tests/content.test.js` (`REQUIRED['frontend-testing']`)

**Interfaces:**
- Produces: JSON fields `pageErrors`, `consoleErrors`, `failedRequests`, `horizontalOverflow`; trace folder `evidence/traces/`; session file `e2e/.auth/user.json`. Task 2 excludes those from the zip; Task 3's tdd fix round reads `error-context.md`.

- [ ] **Step 1: Write the failing test.** `REQUIRED['frontend-testing']` gains:

```js
'pageerror', 'pageErrors', 'consoleErrors', 'failedRequests', 'Failed to load resource', 'only when its Expected',
'horizontalOverflow', 'scrollWidth', 'open every screenshot',
'storageState', 'e2e/.auth/user.json', 'auth.setup.ts', "dependencies: ['setup']",
"trace: 'retain-on-failure'", 'evidence/traces/', 'error-context.md', 'query string',
```

- [ ] **Step 2: Run** `node --test tests/content.test.js` — Expected: FAIL naming the missing strings.

- [ ] **Step 3: Write the text.**
  - §2 config: `use` gains `trace: 'retain-on-failure'`; `outputDir` is `<EVIDENCE_DIR>/traces` when `EVIDENCE_DIR` is set (Playwright clears `outputDir` at each run, so it must be its own folder), else `test-results`. Optional `setup` project (`testMatch: /.*\.setup\.ts/`) that mobile and desktop list in `dependencies: ['setup']`, only when cases need sign-in.
  - §3 fixture: listen before `use()` for `pageerror`, `console` (type `error`, skipping texts starting `Failed to load resource`), `response` with status ≥ 400 and `requestfailed`. After `use()`: on the mobile project evaluate `document.documentElement.scrollWidth > window.innerWidth` → `horizontalOverflow`. Strip the query string from `url` and every request URL. Write `pageErrors`, `consoleErrors`, `failedRequests` (`{ method, url, status }`), `horizontalOverflow`; `status` is `'failed'` when any of page errors, console errors or overflow is present, else `info.status`; then, after writing, fail the test (throw) in that case so the runner agrees. Keep the code compact.
  - New short "Signed-in pages" subsection: `e2e/auth.setup.ts` signs in through the UI with the user from the project's seed or fixture files (never `.env*`), saves `storageState` to `e2e/.auth/user.json`; add `e2e/.auth/` to the frontend package's `.gitignore` (list it under Files written); never copy it to evidence. Files that need it: `test.use({ storageState: 'e2e/.auth/user.json' })`. No seed user → those cases BLOCKED.
  - §5/§6: after the run, open every screenshot; visible breakage (overlap, cut-off text, unstyled page, error overlay) → FAIL, Actual says what is seen. Rows: page/console errors or overflow → FAIL with Actual naming the first one; failed requests go under Notes and fail a case only when its Expected says the request succeeds. FAIL rows add `[trace](evidence/traces/<dir>/trace.zip)`. Before writing the table, check JSON for secrets as `backend-testing` does.

- [ ] **Step 4: Run** `npm test` — Expected: all pass (line limit included).

- [ ] **Step 5: Commit**

```bash
git add skills/frontend-testing/SKILL.md tests/content.test.js
git commit -m "feat(frontend-testing): catch runtime errors, mobile overflow, signed-in pages, traces"
```

### Task 2: Evidence bundle for Jira

**Files:**
- Modify: `skills/qa-verify/SKILL.md` (new `**Evidence bundle.**` paragraph in "For the main agent")
- Modify: `workflows/task-flow.md` (`**Final report.**`, `**⏸ Checkpoint end.**`)
- Modify: `README.md` (Usage: evidence line and a short `### Evidence for Jira`)
- Test: `tests/content.test.js` (`REQUIRED['qa-verify']`, `TASK_FLOW_REQUIRED`, README test)

**Interfaces:**
- Consumes: Task 1's `evidence/traces/` and `e2e/.auth/` names.

- [ ] **Step 1: Write the failing tests.**

```js
// REQUIRED['qa-verify'] gains:
'Evidence bundle', 'jira-comment.txt', '-evidence.zip', '<id or slug>', '|thumbnail!', '[^', '||ID||',
'never in the zip', 'traces/', 'e2e/.auth/', 'final round', 'escape'
// TASK_FLOW_REQUIRED gains:
'evidence bundle', '-evidence.zip'
// README test gains:
'### Evidence for Jira', 'jira-comment.txt', 'not tried in a live Jira'
```

- [ ] **Step 2: Run** `node --test tests/content.test.js` — Expected: FAIL.

- [ ] **Step 3: Write the text.**
  - qa-verify: after the report table rules. Main agent, with `report.md`: write `evidence/jira-comment.txt` in Jira wiki markup — `h3.` line with task ID (if any), summary and verified / partially verified; counts line; table `||ID||Case||Expected||Actual||Viewport||Status||Evidence||`, rows in report order, Evidence cell `!TC-4-mobile.png|thumbnail! [^TC-4-mobile.json]` (backend: `[^TC-3.json]`); escape `|`, `!`, `[`, `]`, `{`, `}`, `*`, `_` in cell text with `\`. Copy `report.md` into `evidence/`, then from inside `evidence/` zip flat into `<id or slug>-evidence.zip` (cleaned ID): the files the final round's rows link, the final round's runner, full-suite and build output, `report.md`, `jira-comment.txt` (`zip <name> <files>`; Windows `tar -a -cf <name> <files>`). Never in the zip: `traces/`, `e2e/.auth/`, any session file. Check the file list before zipping.
  - task-flow: Final report adds "then build the evidence bundle as `qa-verify` describes (gitignored, never committed)"; end checkpoint names the zip path and says to attach its files and paste `jira-comment.txt`.
  - README: Usage evidence line mentions the zip; `### Evidence for Jira`: what is in the zip, attach the files then paste the comment (thumbnails render once the files are attached), what is never in it and why, and "not tried in a live Jira; Jira Cloud's editor may need the markup inserted through its wiki-markup option".

- [ ] **Step 4: Run** `npm test` — Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add skills/qa-verify/SKILL.md workflows/task-flow.md README.md tests/content.test.js
git commit -m "feat: Jira-ready evidence bundle at the end of a run"
```

### Task 3: breakdown, code-review and tdd frontend guidance

**Files:**
- Modify: `skills/breakdown/SKILL.md` (§5 test cases)
- Modify: `skills/code-review/SKILL.md` (§3.4 conventions, §4 blocking examples)
- Modify: `skills/tdd/SKILL.md` (§5 item 4, §6 fix rounds)
- Test: `tests/content.test.js`

**Interfaces:**
- Consumes: Task 1's `error-context.md`, `evidence/traces/`.

- [ ] **Step 1: Write the failing tests.**

```js
// REQUIRED.breakdown gains:
'loading', 'empty state', 'mobile-specific'
// REQUIRED['code-review'] gains:
'hydration', 'useEffect', 'stable `key`', 'keyboard', '`alt`'
// REQUIRED.tdd gains:
'Server Components', 'user-event', 'next/navigation', 'FormData', 'error-context.md'
```

- [ ] **Step 2: Run** `node --test tests/content.test.js` — Expected: FAIL.

- [ ] **Step 3: Write the text.**
  - breakdown §5, one short paragraph: a frontend subtask plans cases for the states its UI shows — loading (when the user can see it), empty, error (the API fails or returns an error) — and one mobile-specific case where mobile and desktop layouts differ (menu collapses, table becomes cards).
  - code-review §3.4 Next.js: hydration mismatches (time, random values, `window` / `localStorage` read while rendering a server-rendered component); `useEffect` with missing dependencies or no cleanup for timers and subscriptions; list items without a stable `key`; accessibility basics (controls reachable by keyboard: `button` / `a`, not a clickable `div`; form inputs with labels; images with `alt`). §4 blocking examples gain a hydration mismatch and a control only a mouse can use.
  - tdd §5 item 4 Next.js: async Server Components are not rendered in unit tests; test the logic they call and leave the page to e2e. Client components: render, drive with `@testing-library/user-event`, query by role or label. `next/navigation` (`useRouter`, `usePathname`, `useSearchParams`) is a boundary: mock it. Server actions: call directly with a `FormData`.
  - tdd §6: for a failing frontend case, first read its evidence: screenshot, JSON (`pageErrors`, `consoleErrors`, `failedRequests`) and the `error-context.md` beside its trace under `evidence/traces/`.

- [ ] **Step 4: Run** `npm test` — Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add skills/breakdown/SKILL.md skills/code-review/SKILL.md skills/tdd/SKILL.md tests/content.test.js
git commit -m "feat: frontend guidance in breakdown, code-review and tdd"
```
