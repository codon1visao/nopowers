'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const read = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
const pkg = read('package.json');
const PLUGINS = ['.claude-plugin/plugin.json', '.codex-plugin/plugin.json', '.cursor-plugin/plugin.json'];
const MARKETS = ['.claude-plugin/marketplace.json', '.agents/plugins/marketplace.json', '.cursor-plugin/marketplace.json'];
const HOOKS = ['hooks/claude.json', 'hooks/codex.json', 'hooks/cursor.json'];

test('all manifests parse', () => {
  for (const f of [...PLUGINS, ...MARKETS, ...HOOKS]) assert.doesNotThrow(() => read(f), f);
});

test('plugin manifests share name and version with package.json', () => {
  for (const f of PLUGINS) {
    const m = read(f);
    assert.equal(m.name, 'nopowers', f);
    assert.equal(m.version, pkg.version, f);
  }
});

test('marketplaces list the nopowers plugin; claude marketplace is named nopowers', () => {
  assert.equal(read('.claude-plugin/marketplace.json').name, 'nopowers');
  for (const f of MARKETS) {
    const m = read(f);
    assert.ok(m.plugins.some((p) => p.name === 'nopowers'), f);
    if (m.plugins[0].version) assert.equal(m.plugins[0].version, pkg.version, f);
  }
});

test('paths referenced by plugin manifests exist', () => {
  for (const f of PLUGINS) {
    const m = read(f);
    for (const k of ['skills', 'hooks', 'commands']) {
      if (typeof m[k] === 'string') assert.ok(fs.existsSync(path.join(ROOT, m[k])), `${f}: ${k} -> ${m[k]}`);
    }
  }
  assert.ok(fs.existsSync(path.join(ROOT, 'skills/using-nopowers/SKILL.md')));
  assert.equal(read('.cursor-plugin/plugin.json').commands, './commands/');
});

test('marketplace local sources exist', () => {
  for (const f of MARKETS) {
    for (const p of read(f).plugins) {
      const src = typeof p.source === 'string' ? p.source : p.source.path || p.source.url;
      assert.ok(fs.existsSync(path.join(ROOT, src)), `${f}: ${src}`);
    }
  }
});

test('hook scripts referenced by hook files exist after substituting root variable', () => {
  const walk = (o, out) => {
    if (Array.isArray(o)) o.forEach((x) => walk(x, out));
    else if (o && typeof o === 'object') {
      if (typeof o.command === 'string') out.push(o.command);
      Object.values(o).forEach((x) => walk(x, out));
    }
    return out;
  };
  for (const f of HOOKS) {
    const cmds = walk(read(f), []);
    assert.ok(cmds.length >= 3, f);
    for (const c of cmds) {
      assert.ok(!/failClosed/.test(c));
      const sub = c.replace(/\$\{?(?:CLAUDE_PLUGIN_ROOT|PLUGIN_ROOT|CURSOR_PLUGIN_ROOT)\}?/g, ROOT);
      const m = sub.match(/(\S*hooks\/[\w-]+\.js)/);
      assert.ok(m, c);
      assert.ok(fs.existsSync(m[1].replace(/^"/, '')), `${f}: ${m[1]}`);
    }
  }
});

test('claude read matcher includes Grep', () => {
  const m = read('hooks/claude.json').hooks.PreToolUse.map((h) => h.matcher);
  assert.ok(m.some((x) => x.split('|').includes('Grep') && x.split('|').includes('Read')), JSON.stringify(m));
});

test('hook wiring details', () => {
  assert.equal(read('.claude-plugin/plugin.json').hooks, './hooks/claude.json');
  const codex = JSON.stringify(read('hooks/codex.json'));
  assert.match(codex, /apply_patch/);
  const cur = read('hooks/cursor.json');
  assert.equal(cur.version, 1);
  assert.ok(JSON.stringify(cur).indexOf('failClosed') === -1);
  assert.ok(cur.hooks.beforeShellExecution && cur.hooks.beforeReadFile && cur.hooks.sessionStart);
  for (const h of cur.hooks.preToolUse) assert.ok(!/Shell/.test(h.matcher));
  for (const ev of Object.values(cur.hooks)) for (const h of ev) assert.match(h.command, /^sh -c 'node "\$CURSOR_PLUGIN_ROOT\/hooks\/[\w-]+\.js" --platform cursor'$/);
});
