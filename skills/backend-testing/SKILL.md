---
name: backend-testing
description: Backend QA for a nopowers run. Runs every backend test case as a NestJS e2e test (supertest, app booted in-process) and saves each request and response, secrets redacted, as JSON evidence. Used with qa-verify.
---

# backend-testing

How to test the backend cases for `qa-verify`: NestJS e2e tests with supertest in `test/*.e2e-spec.ts`, Nest's default e2e setup. `qa-verify` sets the rules, statuses and the table; this skill says how to run the cases and capture the evidence.

## 1. Find the app and the e2e setup

- The backend package: the one with `@nestjs/core` in its dependencies (check `package.json` workspaces in a monorepo). Run everything there.
- Reuse what exists: `test/jest-e2e.json`, the `test:e2e` script, existing `*.e2e-spec.ts` files and their helpers (login, seeding, cleanup). Copy their style, including how they import supertest.
- Missing `supertest`: `npm install -D supertest @types/supertest`. Missing e2e config: create Nest's default `test/jest-e2e.json` (`"testRegex": ".e2e-spec.ts$"`, `ts-jest` transform, `testEnvironment: node`). List the changes under Files written.
- Read `src/main.ts` for what the app sets up before it listens: global prefix, pipes, filters, interceptors, versioning, cookie parser. The test app needs the same, or it answers differently from the real one.

## 2. Boot the app in-process

Build the real `AppModule` with `Test.createTestingModule`, apply what `main.ts` applies, then `app.init()`. If the project has a shared setup function that `main.ts` calls, call it instead of copying.

```ts
// test/orders.e2e-spec.ts
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../src/app.module';
import { call } from './evidence';

describe('orders (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api'); // same as main.ts
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true })); // same as main.ts
    await app.init();
  });

  afterAll(() => app.close());

  it('TC-3 GET /orders/:id for a missing order returns 404', async () => {
    const res = await call(app, 'TC-3', { method: 'get', url: '/api/orders/999' });
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Order not found');
  });
});
```

- The database and other services are the real ones from the project's test setup (compose file, `.env.test` loaded by the runner, seed scripts). Do not override providers to make a case pass. Only an external third-party service with no test instance (payments, email) may be overridden; say which under Notes.
- Auth: get tokens or cookies through the real login endpoint with seed or test-created users. No way to log in → those cases are BLOCKED.
- Each test creates the data it needs (through the API or the project's seed helpers) and does not depend on test order.

## 3. Evidence helper

Every request in a case goes through `call`. It sends the request, then saves `evidence/<case-id>.json` with the request and the response before any assertion runs, so failing cases keep their evidence too. It must redact secrets: `authorization`, `cookie`, `set-cookie`, tokens, passwords, API keys, in headers and bodies.

```ts
// test/evidence.ts
import * as fs from 'node:fs';
import * as path from 'node:path';
import { INestApplication } from '@nestjs/common';
import request from 'supertest'; // no esModuleInterop (Nest <= 10): import * as request from 'supertest'

const DIR = process.env.EVIDENCE_DIR ?? path.join(__dirname, '..', 'test-results', 'evidence');
const SECRET = /authorization|cookie|token|secret|password|api[-_]?key/i;

const redact = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(redact)
  : v && typeof v === 'object'
    ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, SECRET.test(k) ? '[REDACTED]' : redact(x)]))
    : v;

type Req = { method: 'get' | 'post' | 'put' | 'patch' | 'delete'; url: string; headers?: Record<string, string>; body?: object };
const saved = new Map<string, unknown[]>();

export async function call(app: INestApplication, caseId: string, req: Req) {
  let r = request(app.getHttpServer())[req.method](req.url);
  for (const [k, v] of Object.entries(req.headers ?? {})) r = r.set(k, v);
  const res = req.body === undefined ? await r : await r.send(req.body);
  const entry = {
    request: { method: req.method.toUpperCase(), url: req.url, headers: redact(req.headers ?? {}), body: redact(req.body ?? null) },
    response: { status: res.status, headers: redact(res.headers), body: redact(res.type === 'application/json' ? res.body : res.text) },
    capturedAt: new Date().toISOString(),
  };
  const all = [...(saved.get(caseId) ?? []), entry]; // a case with setup calls keeps all of them, in order
  saved.set(caseId, all);
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(path.join(DIR, `${caseId}.json`), JSON.stringify(all.length === 1 ? entry : all, null, 2));
  return res;
}
```

Calls made only to set up (log in, create a fixture) may use a plain `request(...)` instead; the case's own request must go through `call`.

## 4. Run

From the backend package, with evidence going to the run folder (absolute path), one worker so cases sharing the database do not collide:

```
EVIDENCE_DIR=<run-folder>/evidence npx jest --config test/jest-e2e.json --runInBand test/orders.e2e-spec.ts
```

Use the `test:e2e` script instead when it exists (`npm run test:e2e -- --runInBand test/orders.e2e-spec.ts`). Save the full output to `evidence/jest-e2e-<N>.txt`. Every case must produce `evidence/<case-id>.json`; a missing file means the capture failed: fix and run again.

Database or app does not start (connection refused, missing env var, failed migration) → the cases that need it are BLOCKED, with the output.

## 5. Rows

One row per case:

- Steps: the request, `GET /api/orders/999 (auth: seed user)`.
- Actual: the response status and the body fields the Expected names: `404, message "Order not found"`. On FAIL, what came back instead.
- Viewport and User agent: empty.
- Evidence: `[json](evidence/TC-3.json)`.
- Before writing the table, open each JSON and check that no secret value is left in it. Found one → fix `redact`, run again.
