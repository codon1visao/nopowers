'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { normalize, respond, ASK_MESSAGE } = require('../hooks/lib/platforms');
const { block, ask, allow } = require('../hooks/lib/decision');

const fx = (n) => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', n + '.json'), 'utf8'));

const CASES = [
  ['claude', 'claude-bash', { kind: 'bash', command: 'git push origin HEAD:main', cwd: '/Users/me/proj' }],
  ['claude', 'claude-write', { kind: 'file', op: 'write', paths: ['/Users/me/proj/package-lock.json'], cwd: '/Users/me/proj' }],
  ['claude', 'claude-edit', { kind: 'file', op: 'write', paths: ['/Users/me/proj/src/app.ts'], cwd: '/Users/me/proj' }],
  ['claude', 'claude-multiedit', { kind: 'file', op: 'write', paths: ['/Users/me/proj/src/app.ts'], cwd: '/Users/me/proj' }],
  ['claude', 'claude-read', { kind: 'file', op: 'read', paths: ['/Users/me/proj/.env'], cwd: '/Users/me/proj' }],
  ['claude', 'claude-notebookedit', { kind: 'file', op: 'write', paths: ['/Users/me/proj/nb.ipynb'], cwd: '/Users/me/proj' }],
  ['codex', 'codex-bash', { kind: 'bash', command: 'git push origin HEAD:main', cwd: '/Users/me/proj' }],
  ['codex', 'codex-apply-patch', { kind: 'file', op: 'write', paths: ['package-lock.json'], cwd: '/Users/me/proj' }],
  ['codex', 'codex-apply-patch-patchfield', { kind: 'file', op: 'write', paths: ['src/new.ts', 'dist/old.js', 'a.txt', '.env'], cwd: '/Users/me/proj' }],
  ['cursor', 'cursor-beforeShellExecution', { kind: 'bash', command: 'git push origin HEAD:main', cwd: '/Users/me/proj' }],
  ['cursor', 'cursor-beforeReadFile', { kind: 'file', op: 'read', paths: ['/Users/me/proj/.env'], cwd: '/Users/me/proj' }],
  ['cursor', 'cursor-preToolUse-shell', { kind: 'bash', command: 'npm install', cwd: '/project' }],
  ['cursor', 'cursor-preToolUse-write', { kind: 'file', op: 'write', paths: ['/project/package-lock.json'], cwd: '/project' }],
  ['kiro', 'kiro-shell', { kind: 'bash', command: 'git push origin HEAD:main', cwd: '/Users/me/proj' }],
  ['kiro', 'kiro-write', { kind: 'file', op: 'write', paths: ['/Users/me/proj/package-lock.json'], cwd: '/Users/me/proj' }],
  ['kiro', 'kiro-read', { kind: 'file', op: 'read', paths: ['/Users/me/proj/.env'], cwd: '/Users/me/proj' }],
];

for (const [platform, name, expected] of CASES) {
  test(`normalize ${name}`, () => assert.deepEqual(normalize(platform, fx(name)), expected));
}

test('normalize: unknown tool / junk -> other', () => {
  assert.deepEqual(normalize('claude', { tool_name: 'Glob', tool_input: {} }), { kind: 'other' });
  assert.deepEqual(normalize('claude', { cwd: '/p', tool_name: 'Grep', tool_input: { pattern: 'K', path: '/p/.env' } }), { kind: 'file', op: 'read', paths: ['/p/.env'], cwd: '/p' });
  assert.deepEqual(normalize('claude', { cwd: '/p', tool_name: 'Grep', tool_input: { pattern: 'K' } }), { kind: 'other' });
  assert.deepEqual(normalize('kiro', { tool_name: 'mcp_x_y', tool_input: {} }), { kind: 'other' });
  assert.deepEqual(normalize('codex', null), { kind: 'other' });
  assert.deepEqual(normalize('codex', { tool_name: 'apply_patch', tool_input: {} }), { kind: 'other' });
  assert.deepEqual(normalize('claude', { tool_name: 'Bash', tool_input: {} }), { kind: 'other' });
});

test('normalize: cwd falls back to workspace_roots[0] then process.cwd()', () => {
  assert.equal(normalize('cursor', { hook_event_name: 'beforeShellExecution', command: 'ls', workspace_roots: ['/w'] }).cwd, '/w');
  assert.equal(normalize('claude', { tool_name: 'Bash', tool_input: { command: 'ls' } }).cwd, process.cwd());
});

test('normalize: kiro alias tool names and path variants', () => {
  const k = (tool_name, tool_input) => normalize('kiro', { tool_name, tool_input, cwd: '/p' });
  assert.equal(k('shell', { command: 'ls' }).kind, 'bash');
  assert.deepEqual(k('write', { file_path: '/p/a' }).paths, ['/p/a']);
  assert.deepEqual(k('read', { paths: ['/p/a', '/p/b'] }).paths, ['/p/a', '/p/b']);
  assert.equal(k('delete_file', { path: '/p/a' }).op, 'write');
});

const BLOCK = block('bash.rm-root', 'Destructive command blocked.');
const ASKD = ask('bash.kubectl', 'kubectl delete needs your confirmation.');

test('respond allow: empty everywhere', () => {
  for (const p of ['claude', 'codex', 'cursor', 'kiro']) {
    assert.deepEqual(respond(p, allow()), { stdout: '', stderr: '', exitCode: 0 });
  }
});

test('respond block: claude JSON deny, exit 0', () => {
  const r = respond('claude', BLOCK);
  assert.equal(r.exitCode, 0);
  const o = JSON.parse(r.stdout);
  assert.equal(o.hookSpecificOutput.hookEventName, 'PreToolUse');
  assert.equal(o.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(o.hookSpecificOutput.permissionDecisionReason, /Destructive command blocked/);
});

test('respond ask: claude ask JSON', () => {
  const o = JSON.parse(respond('claude', ASKD).stdout);
  assert.equal(o.hookSpecificOutput.permissionDecision, 'ask');
  assert.match(o.hookSpecificOutput.permissionDecisionReason, /kubectl delete/);
});

test('respond block/ask: cursor JSON permission, exit 0', () => {
  const b = respond('cursor', BLOCK);
  assert.equal(b.exitCode, 0);
  const bo = JSON.parse(b.stdout);
  assert.equal(bo.permission, 'deny');
  assert.ok(bo.user_message && bo.agent_message);
  const ao = JSON.parse(respond('cursor', ASKD).stdout);
  assert.equal(ao.permission, 'ask');
});

test('respond block: codex and kiro exit 2 + stderr reason, empty stdout', () => {
  for (const p of ['codex', 'kiro']) {
    const r = respond(p, BLOCK);
    assert.equal(r.exitCode, 2);
    assert.equal(r.stdout, '');
    assert.match(r.stderr, /Destructive command blocked/);
  }
});

test('respond ask on codex/kiro -> block with exact message', () => {
  assert.equal(ASK_MESSAGE, "This command needs the user's confirmation. Ask the user to run it themselves.");
  for (const p of ['codex', 'kiro']) {
    const r = respond(p, ASKD);
    assert.equal(r.exitCode, 2);
    assert.equal(r.stdout, '');
    assert.ok(r.stderr.includes(ASK_MESSAGE));
  }
});

test('respond ask on cursor preToolUse -> deny with ASK_MESSAGE (ask not enforced there)', () => {
  const r = respond('cursor', ASKD, 'preToolUse');
  const o = JSON.parse(r.stdout);
  assert.equal(o.permission, 'deny');
  assert.ok(o.user_message.includes(ASK_MESSAGE));
  assert.ok(o.agent_message.includes(ASK_MESSAGE));
  assert.equal(r.exitCode, 0);
  // other cursor events keep ask
  assert.equal(JSON.parse(respond('cursor', ASKD, 'beforeShellExecution').stdout).permission, 'ask');
});
