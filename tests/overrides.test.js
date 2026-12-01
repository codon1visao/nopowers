'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadOverrides, ALL_RULE_IDS } = require('../hooks/lib/overrides');
const { evaluateBash } = require('../hooks/lib/evaluate-bash');
const { evaluateFile } = require('../hooks/lib/evaluate-file');

function proj(content) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'np-ovr-'));
  if (content !== undefined) {
    fs.mkdirSync(path.join(dir, '.nopowers'));
    fs.writeFileSync(path.join(dir, '.nopowers', 'guards.json'), typeof content === 'string' ? content : JSON.stringify(content));
  }
  return dir;
}
const bash = (cmd, overrides) => evaluateBash(cmd, { cwd: '/abs/proj', overrides });
const file = (p, overrides) => evaluateFile({ paths: [p], op: 'write' }, { cwd: '/abs/proj', overrides, isTracked: () => false, exists: () => false });

test('no file -> empty overrides, no warnings', () => {
  const { overrides, warnings } = loadOverrides(proj());
  assert.equal(overrides.disable.size, 0);
  assert.equal(overrides.ask.size, 0);
  assert.deepEqual(overrides.protect, []);
  assert.deepEqual(warnings, []);
});

test('disable skips a rule', () => {
  const { overrides } = loadOverrides(proj({ disable: ['bash.push-main'] }));
  assert.equal(bash('git push origin main', overrides).decision, 'allow');
});

test('ask downgrades a block rule to ask', () => {
  const { overrides } = loadOverrides(proj({ ask: ['bash.drop-db'] }));
  const r = bash('psql -c "drop database x"', overrides);
  assert.equal(r.decision, 'ask');
  assert.equal(r.ruleId, 'bash.drop-db');
});

test('ask on an existing ask rule is a no-op; disable beats ask', () => {
  const { overrides } = loadOverrides(proj({ ask: ['bash.ask.git-reset-hard', 'bash.drop-db'], disable: ['bash.drop-db'] }));
  assert.equal(bash('git reset --hard', overrides).decision, 'ask');
  assert.equal(bash('psql -c "drop database x"', overrides).decision, 'allow');
});

test('protect globs block writes (normalized, case-insensitive)', () => {
  const { overrides } = loadOverrides(proj({ protect: ['src/generated/**', './Docs\\Locked/*.md'] }));
  const r = file('src/generated/client/index.ts', overrides);
  assert.equal(r.decision, 'block');
  assert.equal(r.ruleId, 'files.protect');
  assert.equal(file('SRC/Generated/x.ts', overrides).ruleId, 'files.protect');
  assert.equal(file('docs/locked/a.md', overrides).ruleId, 'files.protect');
  assert.equal(file('src/other/x.ts', overrides).decision, 'allow');
});

test('unknown id -> warning, ignored', () => {
  const { overrides, warnings } = loadOverrides(proj({ disable: ['bash.nope'] }));
  assert.ok(warnings.some((w) => w.includes('bash.nope')));
  assert.equal(overrides.disable.size, 0);
});

test('invalid JSON -> empty + warning', () => {
  const { overrides, warnings } = loadOverrides(proj('not json'));
  assert.equal(overrides.disable.size, 0);
  assert.equal(warnings.length, 1);
});

test('wrong types and unreadable file never throw', () => {
  let r = loadOverrides(proj({ disable: 'x', ask: 5, protect: 'y' }));
  assert.equal(r.overrides.disable.size, 0);
  assert.deepEqual(r.overrides.protect, []);
  assert.equal(r.warnings.length, 3);
  r = loadOverrides(proj([1, 2]));
  assert.equal(r.warnings.length, 1);
  const dir = proj();
  fs.mkdirSync(path.join(dir, '.nopowers', 'guards.json'), { recursive: true }); // a directory, unreadable as file
  r = loadOverrides(dir);
  assert.equal(r.warnings.length, 1);
  assert.doesNotThrow(() => loadOverrides(undefined));
});

test('guards-config can be disabled by humans', () => {
  const { overrides, warnings } = loadOverrides(proj({ disable: ['files.guards-config'] }));
  assert.deepEqual(warnings, []);
  assert.equal(file('.nopowers/guards.json', overrides).decision, 'allow');
});

test('ALL_RULE_IDS covers both tables', () => {
  assert.ok(ALL_RULE_IDS.includes('bash.push-main'));
  assert.ok(ALL_RULE_IDS.includes('files.protect'));
});

test('UTF-8 BOM before the JSON is stripped (Windows editors)', () => {
  const { overrides, warnings } = loadOverrides(proj('﻿' + JSON.stringify({ disable: ['bash.push-main'] })));
  assert.deepEqual(warnings, []);
  assert.ok(overrides.disable.has('bash.push-main'));
});
