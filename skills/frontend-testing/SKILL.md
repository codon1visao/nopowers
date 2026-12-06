---
name: frontend-testing
description: Web QA for a nopowers run. Runs every web test case as a Playwright e2e test on a mobile (iPhone 14, 390x844) and a desktop (Desktop Chrome, 1440x900) project, with screenshots and browser-reported viewport and user agent as evidence. Used with qa-verify.
---

# frontend-testing

How to run the `web` cases for `qa-verify`: Playwright e2e against the running app (Next.js by default; same approach for any web framework). `qa-verify` owns the rules and the table.

## 1. Find the app and Playwright

- The frontend package: the one with `next` (or another web framework) in its dependencies; check workspaces in a monorepo. Work there.
- Playwright already set up (`playwright.config.ts`, `@playwright/test` in devDependencies): reuse its `testDir`, `baseURL` and `webServer`, and add or fix the two projects in section 2.
- Not set up: `npm install -D @playwright/test` (the project's package manager), `npx playwright install chromium webkit`, then the config and fixture below. List manifest and lockfile under Files written.
- Exclude `e2e/` from Jest/Vitest (`testPathIgnorePatterns`, `exclude`) or the unit suite breaks.
- Install or browser download fails → every case is BLOCKED with the output.

## 2. Config

Every case runs on both projects. Presets carry the user agent; the viewport is set explicitly (preset defaults differ: 390×664, 1280×720).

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

`webServer` starts the app on its real port (from the `dev` script or `.env.example`), distinct from the API: NestJS also defaults to 3000 and `reuseExistingServer` would hit it. First tests time out on dev compiles → use `next build && next start` or raise `timeout`. API or DB needed and missing → those cases are BLOCKED.

## 3. Evidence fixture

Every test imports `test` from here. After each test, pass or fail, it saves a screenshot and a JSON of what the browser reports: viewport and user agent read from the page (`page.viewportSize()`, `navigator.userAgent`), page and console errors, failed requests, and mobile horizontal overflow. The test fails only after the JSON is written. Errors a case declares as expected go to `allowedErrors`.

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

`e2e/auth.setup.ts` signs in through the UI as a seed/fixture user (never `.env*`) and saves `storageState` to `e2e/.auth/user.json`; add `e2e/.auth/` to `.gitignore`; never copy it into evidence. Specs that need it: `test.use({ storageState: 'e2e/.auth/user.json' });`. No seed user → BLOCKED.

## 4. Tests

One test per case in `e2e/<slug>.spec.ts`, title starting with the case ID; follow the case's Steps as a user would and assert Expected.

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

- `getByRole` / `getByLabel` / `getByText`; test ids only if present. Wait on what users see (`toBeVisible`, `toHaveURL`), never fixed timeouts.
- Own or seed data; no order dependence. Layout cases branch on `test.info().project.name === 'mobile'`.
- Client-side loading/error states: `page.route` (delay, `route.fulfill({ status: 500 })`, `route.abort()`).
- Errors an error-state case logs on purpose: declare first with `test.info().annotations.push({ type: 'expected-error', description: '<text in the message>' })`. Any other error still fails.

## 5. Run

From the frontend package, with evidence going to the run folder (absolute path):

```
EVIDENCE_DIR=<run-folder>/evidence npx playwright test e2e/<a>.spec.ts e2e/<b>.spec.ts --retries=0 --reporter=list
```

All of the round's spec files go in this one command: Playwright clears `evidence/traces/` per run. `--retries=0` keeps flaky cases visible. Save output to `evidence/playwright-<N>.txt`. Each case must produce `-mobile.png`, `-desktop.png` and their `.json`; missing → fix and rerun. Failures leave `evidence/traces/<dir>/trace.zip` and an `error-context.md` beside it.

Then open every screenshot: visible breakage (overlap, cut-off text, unstyled page, error overlay) is FAIL even if the test passed. Check each JSON for secrets; found → mask in the fixture and rerun, never hand-edit.

## 6. Rows and environment

- Environment: one line per project from its first JSON: `web · mobile: iPhone 14 preset, 390×844, <userAgent>` (full string).
- Two rows per case, mobile then desktop, Surface `web · mobile` / `web · desktop`, each from its own JSON.
- Status: `passed` → PASS; `failed`/`timedOut` → `FAIL: <error, one line>`; `skipped`/`interrupted` is never PASS: rerun or BLOCKED with the reason.
- Page errors, console errors or horizontal overflow in the JSON → FAIL even if `status` was `passed`. `allowedErrors` go under Notes.
- Failed requests go under Notes; they fail a case only when its Expected says the request succeeds.
- Image: `[TC-4-mobile.png](evidence/TC-4-mobile.png)`; FAIL rows add `[trace](evidence/traces/<dir>/trace.zip)` under Notes.
