# Frontend role and evidence for Jira

Short design for a small change. Approved in chat on 2026-12-01 ("All 7", bundle, manual upload).

## Intent

Frontend runs today can pass while the page is broken: QA only checks each test's assertions, nobody looks at the screenshots, signed-in pages end up BLOCKED, and fix rounds get one line of error. The user also attaches evidence to their tracker (Jira) by hand, so the run should end with one bundle that is ready to attach, plus a comment to paste. Evidence stays out of git (already true: `docs/nopowers/*/evidence/` is gitignored).

## Changes

**frontend-testing**
1. **Hidden errors.** The evidence fixture records uncaught page errors, console errors (minus the browser's own "Failed to load resource" lines) and failed requests (status ≥ 400 or network failure) in each case's JSON. A page error or console error fails the case, in the runner and in the table. Failed requests are listed in the JSON and under Notes; they fail a case only when its Expected says so (a 401 on a bad login is expected).
2. **Layout.** On the mobile project the fixture records whether the page scrolls sideways (`scrollWidth > innerWidth`); it does → FAIL. The QA agent also opens every screenshot and marks visible breakage FAIL (overlap, cut-off text, unstyled page, an error overlay), saying what it saw in Actual.
3. **Signed-in pages.** When cases need a signed-in user, a `setup` project signs in once through the UI with the project's seed or fixture user and saves `storageState` to `e2e/.auth/user.json` (gitignored, never copied to evidence). Tests that need it use that state. No seed user → BLOCKED, as today.
4. **Traces.** `trace: 'retain-on-failure'`, with Playwright's output under `evidence/traces/`. FAIL rows link the trace. Fix implementers read the failing case's screenshot, JSON and the `error-context.md` Playwright writes beside the trace.
5. Evidence URLs drop their query strings; the QA agent checks the JSON for secrets as backend QA does.

**breakdown** 6. Frontend subtasks plan cases for the UI states they show (loading when visible, empty, error) and one mobile-specific case where the layout differs.

**code-review** 7. React / Next.js correctness: hydration mismatches (time, random values, `window` or `localStorage` read while rendering), `useEffect` dependencies and cleanup, list `key` props, basic accessibility (controls reachable by keyboard, form labels, image `alt`). A hydration mismatch and a control only a mouse can use are `blocking`.

**tdd** 8. Next.js unit tests: async Server Components are tested through the logic they call (the page itself is left to e2e); client components are rendered and driven with user-event, queried by role or label; `next/navigation` is a boundary and is mocked; server actions are called directly with a `FormData`.

**Evidence bundle (qa-verify, task-flow)** 9. With `report.md`, the main agent writes `evidence/jira-comment.txt` (Jira wiki markup: summary line, results table, screenshot thumbnails `!TC-4-mobile.png|thumbnail!`, JSON links `[^TC-4-mobile.json]`) and zips, flat, into `evidence/<id or slug>-evidence.zip`: the final round's linked screenshots and JSON, the final round's runner, full-suite and build output, `report.md` and `jira-comment.txt`. Never in the zip: `traces/` and `e2e/.auth/` (cookies and tokens). The end checkpoint names the zip. Upload is manual.

## Approaches

1. **Chosen: ready-to-attach bundle.** Works with any tracker, no credentials, nothing leaves the machine without the user.
2. Automatic upload through the Atlassian connector. Rejected by the user: Jira-only, needs sign-in, posts to an outside service each run.

## Left to the builder

Exact wording and code; zip commands per OS; line budgets (each SKILL.md ≤ 200 lines); tests in the existing `tests/content.test.js` style. Not verifiable here: how a live Jira (Cloud vs Data Center) renders the pasted markup — README says so.
