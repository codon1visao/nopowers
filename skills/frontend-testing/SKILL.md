---
name: frontend-testing
description: Frontend QA for a nopowers run. Runs every frontend test case as a Playwright e2e test on a mobile (iPhone 14, 390x844) and a desktop (Desktop Chrome, 1440x900) project, with screenshots and browser-reported viewport and user agent as evidence. Used with qa-verify.
---

# frontend-testing

How to test the frontend cases for `qa-verify`: Playwright e2e tests against the running Next.js app. `qa-verify` sets the rules, statuses and the table; this skill says how to run the cases and capture the evidence.

## 1. Find the app and Playwright

- The frontend package: the one with `next` in its dependencies (check `package.json` workspaces in a monorepo). Install and run everything there.
- Playwright already set up (`playwright.config.ts`, `@playwright/test` in devDependencies): reuse its `testDir`, `baseURL` and `webServer`, and add or fix the two projects in section 2.
- Not set up: in the frontend package run `npm install -D @playwright/test` (the project's package manager if it is not npm), then `npx playwright install chromium webkit`, and create the config and helper below. The install changes the manifest and lockfile; list them under Files written.
- If Jest or Vitest would also pick up `e2e/*.spec.ts`, exclude the folder in their config (`testPathIgnorePatterns`, `exclude`), or the full suite breaks.
- Install or browser download fails → every case is BLOCKED with the output.

## 2. Config

Two projects, and every case runs on both. The device presets carry the user agent; the viewport is set explicitly because the presets' defaults differ (iPhone 14: 390×664, Desktop Chrome: 1280×720).

| Project | Viewport | Device (user agent) |
|---|---|---|
| mobile | 390×844 | `iPhone 14` |
| desktop | 1440×900 | `Desktop Chrome` |

```ts
// playwright.config.ts
import { defineConfig, devices } from '@playwright/test';

const PORT = 3001; // the frontend's real port, not the API's

export default defineConfig({
  testDir: './e2e',
  // Playwright clears outputDir on each run, so traces get their own folder, not the evidence folder itself
  outputDir: process.env.EVIDENCE_DIR ? `${process.env.EVIDENCE_DIR}/traces` : 'test-results',
  use: { baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure' },
  projects: [
    // setup project and both `dependencies` entries: only when cases need sign-in (see Signed-in pages); otherwise drop all three
    { name: 'setup', testMatch: /.*\.setup\.ts/ },
    { name: 'mobile', dependencies: ['setup'], use: { ...devices['iPhone 14'], viewport: { width: 390, height: 844 } } },
    { name: 'desktop', dependencies: ['setup'], use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
  ],
  webServer: {
    command: `npm run dev -- -p ${PORT}`, // the project's own start script
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
```

`webServer` starts the Next.js app. Use the frontend's real port (from its `dev` script or `.env.example`), distinct from the API: NestJS also defaults to 3000, and `reuseExistingServer` would then point the tests at the API. The dev server compiles each page on first visit; if the first tests time out, use `next build && next start` as the command or raise `timeout`. If pages need the API or a database, start them the project's way first (`qa-verify`, Environment); missing → those cases are BLOCKED.

## 3. Evidence fixture

Every test imports `test` from this file. After each test, pass or fail, it saves a screenshot and a JSON with what the running browser reports. The viewport and user agent are read from the page (`page.viewportSize()`, `navigator.userAgent`), never copied from the config. It also records page errors, console errors, failed requests and, on mobile, horizontal overflow. Listeners are set before `use()`; the test fails only after the JSON is written. A case whose Expected is an error state declares the errors it expects (see Tests); matching messages go to `allowedErrors` and do not fail the case.

```ts
// e2e/evidence.ts
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test as base } from '@playwright/test';

const DIR = process.env.EVIDENCE_DIR ?? 'test-results/evidence';
const bare = (u: string) => u.split(/[?#]/)[0]; // drop the query string and fragment: they can hold tokens

export const test = base.extend<{ evidence: void }>({
  evidence: [async ({ page }, use, info) => {
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    const failedRequests: { method: string; url: string; status: number | null }[] = [];
    page.on('pageerror', (e) => pageErrors.push(e.message));
    page.on('console', (m) => {
      // the browser logs 'Failed to load resource' for every 4xx/5xx; failedRequests covers those
      if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) consoleErrors.push(m.text());
    });
    page.on('response', (r) => {
      if (r.status() >= 400) failedRequests.push({ method: r.request().method(), url: bare(r.url()), status: r.status() });
    });
    page.on('requestfailed', (r) => failedRequests.push({ method: r.method(), url: bare(r.url()), status: null }));

    await use();

    const id = /^TC-\d+/.exec(info.title)?.[0];
    if (!id) return;
    const name = `${id}-${info.project.name}`; // TC-4-mobile, TC-4-desktop
    const horizontalOverflow = info.project.name === 'mobile'
      ? await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth) // scrollWidth wider than the viewport
      : false;
    const expected = info.annotations.filter((a) => a.type === 'expected-error').map((a) => a.description ?? '');
    const allowedErrors = [...pageErrors, ...consoleErrors].filter((m) => expected.some((d) => d && m.includes(d)));
    const unexpected = (m: string) => !allowedErrors.includes(m);
    const broken = pageErrors.some(unexpected) || consoleErrors.some(unexpected) || horizontalOverflow;
    fs.mkdirSync(DIR, { recursive: true });
    await page.screenshot({ path: path.join(DIR, `${name}.png`), fullPage: true });
    fs.writeFileSync(path.join(DIR, `${name}.json`), JSON.stringify({
      case: id,
      project: info.project.name,
      url: bare(page.url()),
      viewport: page.viewportSize(),
      userAgent: await page.evaluate(() => navigator.userAgent),
      status: broken ? 'failed' : info.status,
      error: info.error?.message ?? null,
      pageErrors: pageErrors.filter(unexpected),
      consoleErrors: consoleErrors.filter(unexpected),
      allowedErrors,
      failedRequests,
      horizontalOverflow,
      capturedAt: new Date().toISOString(),
    }, null, 2));
    if (broken) throw new Error(`${name}: page errors, console errors or horizontal overflow (see ${name}.json)`);
  }, { auto: true }],
});

export { expect } from '@playwright/test';
```

### Signed-in pages

Cases that need a user: write `e2e/auth.setup.ts`, which signs in through the UI as the user from the project's seed or fixture files (never `.env*`) and saves `storageState` to `e2e/.auth/user.json`. Add `e2e/.auth/` to the frontend package's `.gitignore` and list it under Files written. Never copy the session file into evidence. Spec files that need it start with `test.use({ storageState: 'e2e/.auth/user.json' });`. No seed user → those cases are BLOCKED.

## 4. Tests

One test per case, in `e2e/<slug>.spec.ts`, title starting with the case ID. Drive the page the way a user does (roles, labels, visible text) and assert the Expected column.

```ts
// e2e/signup.spec.ts
import { test, expect } from './evidence';

test('TC-4 signup with an invalid email shows an error', async ({ page }) => {
  await page.goto('/signup');
  await page.getByLabel('Email').fill('a@');
  await page.getByRole('button', { name: 'Sign up' }).click();
  await expect(page.getByText('Enter a valid email')).toBeVisible();
});
```

- Prefer `getByRole`, `getByLabel`, `getByText`; use test ids only when the page has them already.
- Wait on what the user would see (`toBeVisible`, `toHaveURL`), never on fixed timeouts.
- Each test creates its own data or uses seed data; no dependence on test order.
- A layout case ("menu collapses on mobile") asserts per project: `test.info().project.name === 'mobile'`.
- Loading and error states fetched on the client: produce them with `page.route` (delay the API call, or `route.fulfill({ status: 500 })` / `route.abort()`).
- A case whose Expected is an error state can log errors on purpose (React error boundaries, caught fetch failures). Declare them first thing in the test: `test.info().annotations.push({ type: 'expected-error', description: '<text the message contains>' })`, or pass `{ annotation: { type: 'expected-error', description: '...' } }` as the second argument of `test(...)`. Every other page or console error still fails the case.
## 5. Run

From the frontend package, with evidence going to the run folder (absolute path):

```
EVIDENCE_DIR=<run-folder>/evidence npx playwright test e2e/<a>.spec.ts e2e/<b>.spec.ts --retries=0 --reporter=list
```

List all of this round's spec files in this one command: Playwright clears `evidence/traces/` at the start of every run, so a later run would delete the traces of an earlier one. A fix round reruns everything the same way.

`--retries=0` overrides any `retries` in the config: a retry would hide a flaky case behind its last attempt. Save the full output to `evidence/playwright-<N>.txt`. Every case must produce `evidence/<case-id>-mobile.png`, `evidence/<case-id>-desktop.png` and the matching `.json` files; a missing file means the capture failed: fix and run again.

Failed cases leave a trace in `evidence/traces/<dir>/trace.zip` (`<dir>` is the per-test folder Playwright creates there), and an `error-context.md` next to it with the page snapshot at the failure.

Then open every screenshot. Visible breakage (overlap, cut-off text, unstyled page, error overlay) is a FAIL even when the test passed; Actual says what is seen. Check each JSON for secrets (tokens, cookies, passwords, keys) before writing the table. Found one → mask it in the fixture (or the test) and run again; never hand-edit evidence.

## 6. Rows

Two rows per case, mobile then desktop, each from its own JSON:

- Viewport: `<width>×<height>` from `viewport`. User agent: `userAgent`, the full string.
- Status: `passed` → PASS; `failed` or `timedOut` → FAIL, Actual from `error` (shortened to one line); `skipped` or `interrupted` is never PASS: find out why and run again, or mark BLOCKED with the reason if the environment stopped it. A case that passes on one project and fails on the other gets PASS on one row and FAIL on the other.
- Page errors, console errors or horizontal overflow in the JSON → FAIL, even when `status` was `passed`; Actual names the first one. `allowedErrors` are the ones the case declared: list them under Notes.
- Failed requests go under Notes. They fail a case only when its Expected says the request succeeds (a planned 401 on a bad login is not a failure). A failed request the Expected says succeeds, or visible breakage on a screenshot, is a FAIL even when the test passed.
- Evidence: `[png](evidence/TC-4-mobile.png) [json](evidence/TC-4-mobile.json)`. FAIL rows add `[trace](evidence/traces/<dir>/trace.zip)`.
