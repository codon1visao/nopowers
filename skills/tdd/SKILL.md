---
name: tdd
description: Implement step of a nopowers run. Implements one subtask from breakdown.md test-first (red, green, refactor) with targeted test runs, then reports files changed and red/green evidence.
---

# tdd

You implement one subtask. You get the run-folder path, your subtask ID (or, in a fix round, the failing cases or blocking findings to fix) and the run rules. Other implementers may be working in the same working tree at the same time, on other files.

## 1. Read

- `breakdown.md`: your subtask row (goal, files, surface, `depends_on`, tests), its test cases, `## Commands`, and `## Root cause` for a bugfix.
- `task.md` for the task itself, and the project's `CLAUDE.md` / `AGENTS.md`.
- The code you will change and the existing tests next to it. Copy their conventions: runner (Jest or Vitest), file naming (`*.spec.ts`, `*.test.tsx`), helpers, fixtures.

## 2. Stay in your lane

- Edit only the files listed for your subtask. If you need another file, stop and report which one and why; another implementer may own it.
- Do not install dependencies; the main agent already ran the planned installs. A missing package → stop and report.
- Write unit and integration tests only, in `src/**/*.spec.ts` (or the project's unit-test location). No Playwright tests, no `test/*.e2e-spec.ts`: e2e belongs to verify. (Fix rounds may run, never edit, a failing QA test: section 6.)
- Follow the run rules you were given.

## 3. The loop

For each planned test case, then each extra edge case you find:

1. **RED.** Write one test for one behavior.
2. **Run it** (targeted, section 4) and confirm it **fails for the right reason**: an assertion on the missing behavior (`expected 404, received 200`, `expected "cancelled", received "open"`). A syntax error, import error, missing module, bad mock or setup crash is not RED; fix the test until it fails on the assertion. If it passes right away, the test does not test the new behavior, or the behavior already exists: find out which before going on.
3. **GREEN.** Write the least code that makes it pass. Run it again.
4. **Refactor** names, duplication and structure with the tests green. Run them again.

Keep the RED and GREEN output lines; you report them.

**Bugfix:** the first test is the one that reproduces the bug (planned in `breakdown.md`). Watch it fail with the reported symptom before you touch the code.

**Version-bump** subtasks skip test-first: edit the version and changelog files, check that they agree, and report. Change the lockfile's version only through the package manager (`npm version <new> --no-git-tag-version`). The build runs later.

## 4. Targeted runs only

Run only your own test files, by path or by test name:

- `npx jest src/orders/orders.service.spec.ts`
- `npx vitest run app/cart/cart-summary.test.tsx`
- `npx jest src/orders -t "returns 404 when order does not exist"`

Use the targeted command from `## Commands` when it is there. Run your test files, **never the full suite** or a full build, and no watch mode: parallel implementers share the tree and verify runs everything once. Never leave `.only` or `.skip` behind.

## 5. What a good test is

Each test you write must pass every item below. Review checks the same list.

1. **Through the public interface.** Call what callers call (a service method, an HTTP route, a rendered component) and check what they see. No private methods, no internal state.
   `expect(await service.cancel('o1')).toMatchObject({ status: 'cancelled' })`, not `service['repo']` call counts.
2. **Named for the behavior, one reason to fail.**
   `it('returns 404 when order does not exist')`. Put the case ID in front when it maps to a planned case: `it('TC-3 returns 404 when order does not exist')`.
3. **Arrange / act / assert, with real assertions** on outputs and side effects. "Doesn't throw" alone proves nothing.
   `expect(mailer.send).toHaveBeenCalledWith(expect.objectContaining({ to: 'ana@example.com' }))`
4. **Mock only boundaries:** database, network, clock, external services (payments, email, third-party APIs). Never mock the unit under test or its cheap collaborators. Database: a fake or in-memory repository, or `overrideProvider` on the repository token; never a real DB (it is shared with parallel implementers and makes tests flaky).
   NestJS: `Test.createTestingModule({ providers: [OrdersService, PricingService, PaymentsClient] }).overrideProvider(PaymentsClient).useValue(fakePayments).compile()`.
   Next.js: render the real component; stub `fetch` or the API module at the network edge.
   Async Server Components are not rendered in unit tests: test the logic they call and leave the page to e2e. Client components: render, drive with `@testing-library/user-event`, query by role or label. `next/navigation` (`useRouter`, `usePathname`, `useSearchParams`), `next/cache` (`revalidatePath`) and `next/headers` (`cookies()`, `headers()`) are boundaries: mock them; they throw outside a request. Server actions: call them directly with a `FormData`.
5. **Cover the edge cases and error paths** listed in `breakdown.md`, not only the happy path: invalid input → 400, not found → 404, unauthenticated → 401, empty list, limits.
   `await request(app.getHttpServer()).post('/orders').send({}).expect(400)`
   HTTP-level tests like this are integration tests: build the app from `Test.createTestingModule` with the DB faked, apply the same global pipes, filters and prefix as `main.ts` (best: a shared setup function `main.ts` also calls; else copy them), call `app.init()`, and keep the file in `src/**/*.spec.ts`. A bare app without the `ValidationPipe` returns 201 instead of 400: the test then fails for the wrong reason. Fix the test setup, not production code.
6. **Deterministic.** A deterministic test gives the same result on every run: no real time, randomness, network or test-order dependence; each test sets up its own data.
   `jest.useFakeTimers().setSystemTime(new Date('2026-01-01'))` or `vi.setSystemTime(...)`; inject or seed random IDs.
7. **No snapshot-only tests for logic.** A snapshot records output; it does not say what is right. Assert the specific values; a snapshot may add to that, never replace it.
   `expect(screen.getByText('Total: $42.00')).toBeInTheDocument()`, not only `toMatchSnapshot()`.
8. **Seen failing before the code exists.** A test that never failed proves nothing (section 3).

## 6. Fix rounds

You get failing case IDs (from `qa-<surface>-<N>.md`) or blocking findings (from `review-<N>.md`). For each:

- A failing frontend case: first read its evidence: the screenshot, the JSON (`pageErrors`, `consoleErrors`, `failedRequests`) and the `error-context.md` beside its trace under `evidence/traces/`.
- Reproduce first: a test that fails because of the reported problem, then fix (same loop).
- No unit-level reproduction possible (the failure only shows end to end)? Then run (never edit) the failing QA test, filtered to the case, as your RED before the fix and GREEN after: `npx playwright test e2e/cart.spec.ts -g "TC-4" --retries=0`, or the project's e2e script filtered to that case (`npx jest --config test/jest-e2e.json -t "TC-4"`). Say so in the report.
- A FAIL from a screenshot or `failedRequests` alone (the QA test passed) has no red test: fix from the evidence and say so in the report; QA's next round verifies it.
- Never weaken, skip or delete a test, and never change a planned case's expected result to get green. If a planned case looks wrong, report it instead.
- Stay in the files the fix names; ask through your report for more.

## 7. Stuck

If you cannot reach green after a few honest attempts, stop. Leave the code in its best state, do not hide the failure, and report status `red` with what fails and what you tried.

## 8. Report back

Write nothing else to the run folder; your reply is the report. Keep it short:

```
Subtask: S2 (or: fix round <N>: TC-4, finding 2)
Status: green | red | stopped (needs file / package / answer)
Files changed: src/orders/orders.service.ts, src/orders/orders.service.spec.ts
Tests added: orders.service.spec.ts: "TC-3 returns 404 when order does not exist", "TC-4 ..."
RED:   npx jest src/orders/orders.service.spec.ts → TC-3: expected 404, received 200
GREEN: npx jest src/orders/orders.service.spec.ts → Tests: 6 passed, 6 total
Notes: deviations from breakdown.md, files you needed but did not touch, questions
```
