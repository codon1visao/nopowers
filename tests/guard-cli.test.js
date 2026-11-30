'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const GUARD = path.join(__dirname, '..', 'hooks', 'guard.js');
const run = (platform, input, env) =>
  spawnSync('node', [GUARD, '--platform', platform], { input, encoding: 'utf8', env: { ...process.env, ...env } });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'np-guard-'));
const cc = (tool_name, tool_input, cwd) => JSON.stringify({ hook_event_name: 'PreToolUse', cwd: cwd || tmp(), tool_name, tool_input });

test('claude Bash rm -rf / -> deny', () => {
  const r = run('claude', cc('Bash', { command: 'rm -rf /' }));
  assert.equal(r.status, 0);
  assert.equal(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, 'deny');
});

test('claude Read .env -> deny', () => {
  const cwd = tmp();
  const r = run('claude', cc('Read', { file_path: path.join(cwd, '.env') }, cwd));
  assert.equal(r.status, 0);
  assert.equal(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, 'deny');
});

test('claude Write src/a.ts -> silent allow', () => {
  const cwd = tmp();
  const r = run('claude', cc('Write', { file_path: path.join(cwd, 'src/a.ts'), content: 'x' }, cwd));
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
});

test('empty stdin -> exit 0 + stderr warning', () => {
  const r = run('claude', '');
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /nopowers/);
});

test('non-JSON stdin -> exit 0, empty stdout', () => {
  const r = run('claude', 'not json');
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /nopowers/);
});

test('unknown tool -> exit 0, empty stdout', () => {
  const r = run('claude', cc('Glob', { pattern: '*' }));
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
});

test('unknown platform -> fail open', () => {
  const r = run('nope', cc('Bash', { command: 'rm -rf /' }));
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
});

test('codex rm -rf / -> exit 2 with stderr', () => {
  const r = run('codex', cc('Bash', { command: 'rm -rf /' }));
  assert.equal(r.status, 2);
  assert.ok(r.stderr.length > 0);
});

test('codex apply_patch on package-lock.json -> blocked', () => {
  const cwd = tmp();
  fs.writeFileSync(path.join(cwd, 'package-lock.json'), '{}');
  const patch = '*** Begin Patch\n*** Update File: package-lock.json\n@@\n-a\n+b\n*** End Patch\n';
  const r = run('codex', cc('apply_patch', { command: patch }, cwd));
  assert.equal(r.status, 2);
});

test('cursor deny prints valid JSON', () => {
  const r = run('cursor', JSON.stringify({ hook_event_name: 'beforeShellExecution', command: 'rm -rf /', cwd: tmp() }));
  assert.equal(r.status, 0);
  assert.equal(JSON.parse(r.stdout).permission, 'deny');
});

test('cursor allow prints nothing', () => {
  const r = run('cursor', JSON.stringify({ hook_event_name: 'beforeShellExecution', command: 'ls', cwd: tmp() }));
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
});

test('overrides apply (disable rule)', () => {
  const cwd = tmp();
  fs.mkdirSync(path.join(cwd, '.nopowers'));
  fs.writeFileSync(path.join(cwd, '.nopowers', 'guards.json'), JSON.stringify({ disable: ['bash.rm-root'] }));
  const r = run('claude', cc('Bash', { command: 'rm -rf /' }, cwd));
  assert.equal(r.status, 0);
});

test('invalid guards.json warns on stderr but still evaluates', () => {
  const cwd = tmp();
  fs.mkdirSync(path.join(cwd, '.nopowers'));
  fs.writeFileSync(path.join(cwd, '.nopowers', 'guards.json'), '{bad');
  const r = run('claude', cc('Bash', { command: 'rm -rf /' }, cwd));
  assert.match(r.stderr, /guards\.json/);
  assert.equal(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, 'deny');
});

test('NOPOWERS_LOG_PAYLOAD appends raw stdin; failure ignored', () => {
  const log = path.join(tmp(), 'payload.log');
  const input = cc('Glob', { pattern: '*' });
  run('claude', input, { NOPOWERS_LOG_PAYLOAD: log });
  assert.equal(fs.readFileSync(log, 'utf8'), input + '\n');
  const r = run('claude', input, { NOPOWERS_LOG_PAYLOAD: path.join(tmp(), 'no/such/dir/x.log') });
  assert.equal(r.status, 0);
});

test('git push from main branch is evaluated with currentBranch', () => {
  const cwd = tmp();
  spawnSync('git', ['init', '-q', '-b', 'main'], { cwd });
  const r = run('claude', cc('Bash', { command: 'git push' }, cwd));
  assert.equal(r.status, 0);
});

// Final review fixes: real git repos ----------------------------------------------------

const GIT_ENV = {
  GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com',
  GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: os.devNull,
};
function g(cwd, ...args) {
  const r = spawnSync('git', ['-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout;
}
function put(root, rel, content = 'x') {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), content);
}
function repo(files = {}) {
  const root = tmp();
  g(root, 'init', '-q', '-b', 'main');
  for (const [rel, c] of Object.entries({ 'README.md': 'r', ...files })) put(root, rel, c);
  g(root, 'add', '-A');
  g(root, 'commit', '-q', '-m', 'init');
  return root;
}
const decisionOf = (r) => (r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.permissionDecision : 'allow');

test('subfolder cwd: root guards.json is loaded (git repo)', () => {
  const root = repo({ '.nopowers/guards.json': JSON.stringify({ disable: ['files.lockfile'] }), 'apps/api/src/a.ts': 'a' });
  const cwd = path.join(root, 'apps', 'api');
  const r = run('claude', cc('Write', { file_path: path.join(cwd, 'package-lock.json'), content: '{}' }, cwd));
  assert.equal(decisionOf(r), 'allow');
});

test('subfolder cwd: writing the root guards.json is denied', () => {
  const root = repo({ 'apps/api/src/a.ts': 'a' });
  const cwd = path.join(root, 'apps', 'api');
  assert.equal(decisionOf(run('claude', cc('Write', { file_path: path.join(root, '.nopowers', 'guards.json'), content: '{}' }, cwd))), 'deny');
  assert.equal(decisionOf(run('claude', cc('Write', { file_path: '../../.nopowers/guards.json', content: '{}' }, cwd))), 'deny');
});

test('subfolder cwd without git: walks up to the folder holding .nopowers/', () => {
  const root = tmp();
  put(root, '.nopowers/guards.json', JSON.stringify({ protect: ['apps/api/src/generated/**'] }));
  const cwd = path.join(root, 'apps', 'api');
  fs.mkdirSync(cwd, { recursive: true });
  assert.equal(decisionOf(run('claude', cc('Write', { file_path: 'src/generated/a.ts', content: 'x' }, cwd))), 'deny');
  assert.equal(decisionOf(run('claude', cc('Write', { file_path: 'src/a.ts', content: 'x' }, cwd))), 'allow');
});

test('git push origin HEAD / @ on main -> deny; on a feature branch -> allow', () => {
  const root = repo();
  for (const command of ['git push origin HEAD', 'git push -u origin HEAD', 'git push origin @']) {
    assert.equal(decisionOf(run('claude', cc('Bash', { command }, root))), 'deny', command);
  }
  g(root, 'checkout', '-q', '-b', 'feature/x');
  assert.equal(decisionOf(run('claude', cc('Bash', { command: 'git push -u origin HEAD' }, root))), 'allow');
});

test('migration created and committed on the feature branch stays editable; one on main is blocked', () => {
  const root = repo({ 'src/migrations/1700-init.ts': 'init' });
  g(root, 'checkout', '-q', '-b', 'nopowers/x');
  put(root, 'src/migrations/1800-add.ts', 'add');
  g(root, 'add', '-A');
  g(root, 'commit', '-q', '-m', 'S1');
  const w = (rel) => decisionOf(run('claude', cc('Write', { file_path: path.join(root, rel), content: 'y' }, root)));
  assert.equal(w('src/migrations/1800-add.ts'), 'allow');
  assert.equal(w('src/migrations/1700-init.ts'), 'deny');
});

test('build-output: tracked source under coverage/ and build/ allowed; untracked dist/ denied', () => {
  const root = repo({ 'apps/api/src/coverage/coverage.service.ts': 'c', 'scripts/build/run.ts': 'b' });
  const w = (rel) => decisionOf(run('claude', cc('Write', { file_path: path.join(root, rel), content: 'y' }, root)));
  assert.equal(w('apps/api/src/coverage/coverage.service.ts'), 'allow');
  assert.equal(w('scripts/build/run.ts'), 'allow');
  assert.equal(w('dist/main.js'), 'deny');
});

test('claude Grep on .env -> deny; Grep on a folder -> allow', () => {
  const cwd = tmp();
  assert.equal(decisionOf(run('claude', cc('Grep', { pattern: 'KEY', path: path.join(cwd, '.env') }, cwd))), 'deny');
  assert.equal(decisionOf(run('claude', cc('Grep', { pattern: 'KEY', path: path.join(cwd, 'src') }, cwd))), 'allow');
});
