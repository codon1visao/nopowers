'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { evaluateFile } = require('../hooks/lib/evaluate-file');
const { toRel, globToRegExp } = require('../hooks/lib/paths');
const { EMPTY_OVERRIDES } = require('../hooks/lib/decision');

const mk = (o = {}) => ({
  cwd: '/abs/proj',
  isTracked: () => false,
  exists: () => false,
  overrides: EMPTY_OVERRIDES,
  ...o,
});
const run = (paths, op, ctx) => evaluateFile({ paths: [].concat(paths), op }, mk(ctx));

// [path, op, expectedDecision, expectedRuleId]
const TABLE = [
  ['package-lock.json', 'write', 'block', 'files.lockfile'],
  ['apps/web/pnpm-lock.yaml', 'write', 'block', 'files.lockfile'],
  ['dist/main.js', 'write', 'block', 'files.build-output'],
  ['./.next/cache/x', 'write', 'block', 'files.build-output'],
  ['apps/api/node_modules/a.js', 'write', 'block', 'files.build-output'],
  ['.env', 'write', 'block', 'files.env'],
  ['.env.local', 'write', 'block', 'files.env'],
  ['.nopowers/guards.json', 'write', 'block', 'files.guards-config'],
  ['.env.example', 'write', 'allow'],
  ['src/distance.ts', 'write', 'allow'],
  ['src/app.module.ts', 'write', 'allow'],
  ['docs/build-notes.md', 'write', 'allow'],
  ['.env.production', 'read', 'block', 'files.env'],
  ['.env.example', 'read', 'allow'],
  ['package-lock.json', 'read', 'allow'],
  ['dist/main.js', 'read', 'allow'],
];
for (const [p, op, dec, id] of TABLE) {
  test(`${op} ${p} -> ${dec}`, () => {
    const d = run(p, op);
    assert.equal(d.decision, dec);
    if (id) assert.equal(d.ruleId, id);
  });
}

test('migration: tracked blocks', () => {
  const d = run('src/migrations/1700-init.ts', 'write', { isTracked: () => true });
  assert.equal(d.ruleId, 'files.migration');
  assert.equal(d.decision, 'block');
});
test('migration: untracked allows', () => {
  assert.equal(run('src/migrations/1800-add.ts', 'write', { isTracked: () => false, exists: () => true }).decision, 'allow');
});
test('migration: no git + exists blocks', () => {
  assert.equal(run('src/migrations/x.ts', 'write', { isTracked: () => null, exists: () => true }).decision, 'block');
});
test('migration: no git + missing allows', () => {
  assert.equal(run('src/migrations/x.ts', 'write', { isTracked: () => null, exists: () => false }).decision, 'allow');
});
test('migration: prisma tracked blocks; deep prefix', () => {
  assert.equal(run('prisma/migrations/2024_x/migration.sql', 'write', { isTracked: () => true }).decision, 'block');
  assert.equal(run('apps/api/src/migrations/a.ts', 'write', { isTracked: () => true }).decision, 'block');
});
test('absolute and windows paths', () => {
  assert.equal(run('/abs/proj/package-lock.json', 'write').ruleId, 'files.lockfile');
  const d = run('C:\\proj\\.env', 'write', { cwd: 'C:\\proj' });
  assert.equal(d.ruleId, 'files.env');
});
test('multi-path picks blocking path', () => {
  const d = run(['src/a.ts', 'yarn.lock'], 'write');
  assert.equal(d.decision, 'block');
  assert.equal(d.ruleId, 'files.lockfile');
});
test('files.protect globs', () => {
  const ov = { ...EMPTY_OVERRIDES, protect: ['secrets/**', '*.pem'] };
  assert.equal(run('secrets/a/b.txt', 'write', { overrides: ov }).ruleId, 'files.protect');
  assert.equal(run('x.pem', 'write', { overrides: ov }).ruleId, 'files.protect');
  assert.equal(run('src/x.ts', 'write', { overrides: ov }).decision, 'allow');
  assert.equal(run('secrets/a.txt', 'read', { overrides: ov }).decision, 'allow');
});
test('fails open on weird input', () => {
  for (const p of ['', undefined, null, 42]) assert.equal(run([p], 'write').decision, 'allow');
  assert.equal(evaluateFile(undefined, undefined).decision, 'allow');
  assert.equal(evaluateFile({ paths: 'x' }, {}).decision, 'allow');
  assert.equal(run('.env', 'write', { isTracked: () => { throw new Error('x'); } }).decision, 'block');
});
test('toRel', () => {
  assert.equal(toRel('./a/b', '/abs'), 'a/b');
  assert.equal(toRel('/abs/a/b', '/abs'), 'a/b');
  assert.equal(toRel('C:\\p\\a\\b', 'C:\\p'), 'a/b');
  assert.equal(toRel('a\\b', '/abs'), 'a/b');
});
test('globToRegExp', () => {
  assert.ok(globToRegExp('**/*.ts').test('a/b/c.ts'));
  assert.ok(globToRegExp('src/**').test('src/a/b'));
  assert.ok(globToRegExp('*.pem').test('x.pem'));
  assert.ok(!globToRegExp('*.pem').test('a/x.pem'));
  assert.ok(globToRegExp('a?c').test('abc'));
});

const BYPASS = [
  './.nopowers//guards.json', '.nopowers//guards.json', 'a/../.nopowers/guards.json',
  '.nopowers/../.nopowers/guards.json', 'src/../.nopowers/guards.json',
  '/abs/proj/../proj/.nopowers/guards.json', '.NoPowers/guards.json',
  '.ENV', '.Env.local', 'PACKAGE-LOCK.JSON', 'Dist/a.js', '.env.example.local', '/abs/proj/../x/.env',
];
for (const p of BYPASS) test(`bypass blocked: ${p}`, () => assert.equal(run(p, 'write').decision, 'block'));
test('allow: .envrc, .ENV.EXAMPLE', () => {
  assert.equal(run('.envrc', 'write').decision, 'allow');
  assert.equal(run('.ENV.EXAMPLE', 'write').decision, 'allow');
});
test('protect glob sees normalized path', () => {
  const ov = { ...EMPTY_OVERRIDES, protect: ['secrets/**'] };
  assert.equal(run('a/../secrets//x', 'write', { overrides: ov }).ruleId, 'files.protect');
});
test('toRel normalization', () => {
  assert.equal(toRel('/abs/proj/../proj/a', '/abs/proj'), 'a');
  assert.equal(toRel('../x', '/abs/proj'), '../x');
});
test('glob does not overmatch sibling prefix', () => {
  assert.ok(!globToRegExp('src/generated/**').test('src/generatedX/a.ts'));
  assert.ok(globToRegExp('src/generated/**').test('src/generated/a.ts'));
});

// Final review fixes ------------------------------------------------------------------

test('guards-config matched at any depth, case-insensitive', () => {
  for (const p of ['apps/api/.nopowers/guards.json', '../../.nopowers/guards.json', 'x/.NOPOWERS/Guards.JSON']) {
    assert.equal(run(p, 'write').ruleId, 'files.guards-config', p);
  }
  assert.equal(run('docs/nopowers/guards.json', 'write').decision, 'allow');
});

test('root: paths are made relative to the project root, not the session cwd', () => {
  const ctx = { cwd: '/abs/proj/apps/api', root: '/abs/proj' };
  assert.equal(run('/abs/proj/.nopowers/guards.json', 'write', ctx).ruleId, 'files.guards-config');
  assert.equal(run('../../.nopowers/guards.json', 'write', ctx).ruleId, 'files.guards-config');
  const ov = { ...EMPTY_OVERRIDES, protect: ['apps/api/src/generated/**'] };
  assert.equal(run('src/generated/a.ts', 'write', { ...ctx, overrides: ov }).ruleId, 'files.protect');
  assert.equal(run('/abs/proj/apps/api/src/generated/a.ts', 'write', { ...ctx, overrides: ov }).ruleId, 'files.protect');
  assert.equal(run('src/a.ts', 'write', { ...ctx, overrides: ov }).decision, 'allow');
  const seen = [];
  run('src/migrations/1-init.ts', 'write', { ...ctx, isTracked: (rel) => { seen.push(rel); return true; } });
  assert.deepEqual(seen, ['apps/api/src/migrations/1-init.ts']);
});

test('build-output: git-tracked source under coverage/ or build/ is allowed', () => {
  for (const p of ['apps/api/src/coverage/coverage.service.ts', 'scripts/build/run.ts', 'apps/web/src/app/Coverage/page.tsx']) {
    assert.equal(run(p, 'write', { isTracked: () => true }).decision, 'allow', p);
  }
});
test('build-output: untracked in a repo, or no git, still blocks', () => {
  assert.equal(run('dist/main.js', 'write', { isTracked: () => false }).ruleId, 'files.build-output');
  assert.equal(run('dist/main.js', 'write', { isTracked: () => null }).ruleId, 'files.build-output');
});

test('migration: existence at the merge-base decides when known', () => {
  const m = 'src/migrations/1800-add.ts';
  assert.equal(run(m, 'write', { isTracked: () => true, existsAtBase: () => false }).decision, 'allow');
  assert.equal(run(m, 'write', { isTracked: () => true, existsAtBase: () => true }).ruleId, 'files.migration');
  // no base resolvable -> fall back to ls-files / exists
  assert.equal(run(m, 'write', { isTracked: () => true, existsAtBase: () => null }).ruleId, 'files.migration');
  assert.equal(run(m, 'write', { isTracked: () => false, existsAtBase: () => null }).decision, 'allow');
});
