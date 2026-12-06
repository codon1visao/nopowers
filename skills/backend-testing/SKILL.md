---
name: backend-testing
description: API QA for a nopowers run. Runs every api test case as a NestJS e2e test (supertest, app booted in-process) and saves each request and response, secrets redacted, as JSON evidence. Used with qa-verify.
---

# backend-testing

How to run the `api` cases for `qa-verify`: NestJS e2e tests with supertest in `test/*.e2e-spec.ts` (other stacks: their standard HTTP e2e runner, same evidence helper idea). `qa-verify` owns the rules and the table.

## 1. Find the app and the e2e setup

- The backend package: the one with `@nestjs/core` (check workspaces). Work there.
- Reuse `test/jest-e2e.json`, the `test:e2e` script, existing `*.e2e-spec.ts` and their helpers; copy their supertest import style.
- Missing: `npm install -D supertest @types/supertest`; Nest's default `test/jest-e2e.json` (`"testRegex": ".e2e-spec.ts$"`, `ts-jest`, `testEnvironment: node`). List under Files written.
- Mirror what `src/main.ts` sets up (prefix, pipes, filters, interceptors, versioning, cookie parser), or the test app answers differently.

## 2. Boot the app in-process

Real `AppModule` via `Test.createTestingModule`, same setup as `main.ts` (call its shared setup function if there is one), then `app.init()`.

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

- Real DB and services from the project's test setup. Override only third-party services with no test instance (payments, email); name them under Notes.
- Auth through the real login endpoint with seed or test-created users; no way in → BLOCKED.
- Each test creates its own data; no order dependence.

## 3. Evidence helper

Every case request goes through `call`: it saves `evidence/<case-id>.json` (request + response) before assertions run, redacting `authorization`, `cookie`, `set-cookie`, tokens, passwords and API keys.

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

Setup-only calls may use plain `request(...)`.

## 4. Run

From the backend package, evidence to the run folder (absolute path), one worker:

```
EVIDENCE_DIR=<run-folder>/evidence npx jest --config test/jest-e2e.json --runInBand test/orders.e2e-spec.ts
```

Prefer `npm run test:e2e -- --runInBand <files>` when it exists. Save output to `evidence/jest-e2e-<N>.txt`. Each case must produce `evidence/<case-id>.json`; missing → fix and rerun. DB or app won't start → those cases BLOCKED with the output.

## 5. Rows and environment

- Environment: `api: NestJS in-process, Node <node -v>, DB <how started>`.
- One row per case, Surface `api`. Steps: the request (`GET /api/orders/999 as seed user`).
- Status: `PASS`, or `FAIL: <status and body fields that came back>`.
- Image: `[TC-3.json](evidence/TC-3.json)`.
- Open each JSON before writing the table; a secret left in it → fix `redact`, rerun.
