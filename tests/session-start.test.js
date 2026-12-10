'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { buildBootstrap } = require('../hooks/session-start');

const ROOT = path.resolve(__dirname, '..');
const run = (p) => spawnSync(process.execPath, [path.join(ROOT, 'hooks/session-start.js'), '--platform', p], { encoding: 'utf8' });

test('buildBootstrap wraps root, workflows folder and skill text', () => {
  const s = buildBootstrap('claude', ROOT);
  assert.ok(s.startsWith('<nopowers-bootstrap>\n'));
  assert.ok(s.trimEnd().endsWith('</nopowers-bootstrap>'));
  assert.ok(s.includes(`Plugin root: ${ROOT}\n`));
  assert.ok(s.includes(`Workflows folder: ${path.join(ROOT, 'workflows')}\n`));
  assert.ok(s.includes('name: using-nopowers'));
});

test('opts.workflowsDir overrides the workflows folder line', () => {
  const s = buildBootstrap('kiro', ROOT, { workflowsDir: '/x/y/workflows' });
  assert.ok(s.includes('Workflows folder: /x/y/workflows\n'));
  assert.ok(!s.includes(path.join(ROOT, 'workflows')));
});

test('missing platform reference file does not crash; present one is included', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nop-'));
  fs.mkdirSync(path.join(root, 'skills/using-nopowers/references'), { recursive: true });
  fs.writeFileSync(path.join(root, 'skills/using-nopowers/SKILL.md'), 'ENTRY');
  assert.ok(!buildBootstrap('codex', root).includes('REFCODEX'));
  fs.writeFileSync(path.join(root, 'skills/using-nopowers/references/codex.md'), 'REFCODEX');
  const s = buildBootstrap('codex', root);
  assert.ok(s.includes('ENTRY') && s.includes('REFCODEX'));
  fs.rmSync(root, { recursive: true });
});

test('missing entry skill does not crash', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nop-'));
  assert.ok(buildBootstrap('claude', root).includes('<nopowers-bootstrap>'));
  fs.rmSync(root, { recursive: true });
});

test('CLI claude: hookSpecificOutput.additionalContext only', () => {
  const r = run('claude');
  assert.equal(r.status, 0);
  const o = JSON.parse(r.stdout);
  assert.equal(o.hookSpecificOutput.hookEventName, 'SessionStart');
  assert.match(o.hookSpecificOutput.additionalContext, /<nopowers-bootstrap>/);
  assert.match(o.hookSpecificOutput.additionalContext, /Workflows folder:/);
  assert.equal(o.additional_context, undefined);
});

test('CLI codex: hookSpecificOutput form', () => {
  const o = JSON.parse(run('codex').stdout);
  assert.equal(o.hookSpecificOutput.hookEventName, 'SessionStart');
  assert.match(o.hookSpecificOutput.additionalContext, /<nopowers-bootstrap>/);
});

test('CLI cursor: top-level additional_context only', () => {
  const o = JSON.parse(run('cursor').stdout);
  assert.match(o.additional_context, /<nopowers-bootstrap>/);
  assert.equal(o.hookSpecificOutput, undefined);
});

test('CLI kiro: plain text', () => {
  const r = run('kiro');
  assert.match(r.stdout, /^<nopowers-bootstrap>/);
});

test('bootstrap carries a Profile line only when one is given (Kiro installer)', () => {
  const { buildBootstrap } = require('../hooks/session-start');
  const root = require('node:path').resolve(__dirname, '..');
  for (const p of ['claude', 'codex', 'cursor', 'kiro']) assert.ok(!/^Profile: /m.test(buildBootstrap(p, root)), p);
  assert.ok(buildBootstrap('kiro', root, { profile: 'lite' }).includes('\nProfile: lite\n'));
});
