'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { install, BASH_DENY_PATTERNS } = require('../kiro/install');
const { BASH_RULES } = require('../hooks/rules/bash');

function mk(guards) {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'np-kiro-'));
  if (guards) {
    fs.mkdirSync(path.join(project, '.nopowers'));
    fs.writeFileSync(path.join(project, '.nopowers', 'guards.json'), JSON.stringify(guards));
  }
  return { project, target: path.join(project, '.kiro') };
}
function snapshot(dir) {
  const out = {};
  (function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p); else out[path.relative(dir, p)] = fs.readFileSync(p, 'utf8');
    }
  })(dir);
  return out;
}
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

test('writes all expected files', () => {
  const { project, target } = mk();
  const { written } = install({ target, projectDir: project, global: false });
  for (const rel of [
    'skills/using-nopowers/SKILL.md', 'skills/tdd/SKILL.md',
    'nopowers/hooks/guard.js', 'nopowers/hooks/lib/overrides.js', 'nopowers/hooks/rules/bash.js',
    'nopowers/workflows', 'steering/nopowers.md', 'hooks/nopowers-guard.json', 'agents/nopowers.json',
  ]) assert.ok(fs.existsSync(path.join(target, rel)), rel);
  assert.ok(written.length > 10);
  assert.ok(written.includes(path.join(target, 'agents', 'nopowers.json')));
});

test('steering has always frontmatter and workflows folder under target', () => {
  const { project, target } = mk();
  install({ target, projectDir: project, global: false });
  const s = fs.readFileSync(path.join(target, 'steering', 'nopowers.md'), 'utf8');
  assert.ok(s.startsWith('---\ninclusion: always\n---\n'));
  assert.ok(s.includes(`Workflows folder: ${path.join(target, 'nopowers', 'workflows')}`));
});

test('hook file uses absolute quoted guard command', () => {
  const { project, target } = mk();
  install({ target, projectDir: project, global: false });
  const h = readJson(path.join(target, 'hooks', 'nopowers-guard.json'));
  const cmd = `node "${path.join(target, 'nopowers', 'hooks', 'guard.js')}" --platform kiro`;
  assert.deepEqual(h.hooks.map((x) => x.matcher).sort(), ['read', 'shell', 'write']);
  for (const x of h.hooks) {
    assert.equal(x.trigger, 'PreToolUse');
    assert.equal(x.action.command, cmd);
  }
});

test('agent config has 2.x hooks, toolsSettings and v3 permissions', () => {
  const { project, target } = mk();
  install({ target, projectDir: project, global: false });
  const a = readJson(path.join(target, 'agents', 'nopowers.json'));
  assert.equal(a.name, 'nopowers');
  assert.ok(a.hooks.preToolUse.every((h) => h.command.includes('guard.js" --platform kiro')));
  const blocks = BASH_RULES.filter((r) => r.decision === 'block');
  assert.ok(blocks.length >= 4);
  for (const r of blocks) assert.ok(BASH_DENY_PATTERNS[r.id], `pattern for ${r.id}`);
  assert.equal(a.toolsSettings.execute_bash.deniedCommands.length, blocks.length);
  assert.deepEqual(a.toolsSettings.shell.deniedCommands, a.toolsSettings.execute_bash.deniedCommands);
  for (const re of a.toolsSettings.execute_bash.deniedCommands) new RegExp(re);
  assert.ok(a.toolsSettings.fs_write.deniedPaths.includes('.nopowers/guards.json'));
  assert.ok(a.toolsSettings.fs_read.deniedPaths.includes('.env'));
  assert.ok(a.permissions.rules.every((r) => r.effect === 'deny'));
  const caps = new Set(a.permissions.rules.map((r) => r.capability));
  assert.deepEqual([...caps].sort(), ['fs_read', 'fs_write', 'shell']);
  const w = a.permissions.rules.find((r) => r.capability === 'fs_write');
  assert.deepEqual(w.exclude, ['.env.example']);
  assert.ok(a.resources.some((x) => x.startsWith('skill://')));
});

test('deny patterns match the intended commands', () => {
  const { project, target } = mk();
  install({ target, projectDir: project, global: false });
  const res = readJson(path.join(target, 'agents', 'nopowers.json')).toolsSettings.execute_bash.deniedCommands.map((r) => new RegExp(r));
  const denied = (c) => res.some((r) => r.test(c));
  assert.ok(denied('rm -rf /'));
  assert.ok(denied('rm -rf ~'));
  assert.ok(denied('git push origin main'));
  assert.ok(denied('git push origin HEAD:main'));
  assert.ok(denied('cat .env'));
  assert.ok(denied('psql -c "DROP DATABASE x"'));
  assert.ok(!denied('cat .env.example'));
  assert.ok(!denied('git push origin feature'));
  assert.ok(!denied('rm -rf ./build'));
});

test('overrides.disable removes rules; overrides.ask stays out of deny lists', () => {
  const { project, target } = mk({ disable: ['bash.push-main', 'files.env'], ask: ['bash.rm-root'] });
  install({ target, projectDir: project, global: false });
  const a = readJson(path.join(target, 'agents', 'nopowers.json'));
  const all = JSON.stringify(a.toolsSettings.execute_bash) + JSON.stringify(a.permissions.rules.filter((r) => r.capability === 'shell'));
  assert.ok(!all.includes('push'));
  assert.ok(!all.includes('rm -rf'));
  assert.ok(!(a.toolsSettings.fs_read?.deniedPaths || []).includes('.env'));
  assert.ok(!a.toolsSettings.fs_write.deniedPaths.includes('.env'));
  assert.ok(a.toolsSettings.fs_write.deniedPaths.includes('package-lock.json'));
});

test('idempotent and leaves other files alone', () => {
  const { project, target } = mk();
  fs.mkdirSync(path.join(target, 'steering'), { recursive: true });
  fs.writeFileSync(path.join(target, 'steering', 'mine.md'), 'mine');
  install({ target, projectDir: project, global: false });
  const one = snapshot(target);
  install({ target, projectDir: project, global: false });
  assert.deepEqual(snapshot(target), one);
  assert.equal(fs.readFileSync(path.join(target, 'steering', 'mine.md'), 'utf8'), 'mine');
});

test('global uses plain deny paths from home target', () => {
  const { project, target } = mk();
  install({ target, projectDir: project, global: true });
  assert.ok(fs.existsSync(path.join(target, 'agents', 'nopowers.json')));
});

test('fix round: static deny false positives and 2.x env paths', () => {
  const { project, target } = mk();
  install({ target, projectDir: project, global: false });
  const a = readJson(path.join(target, 'agents', 'nopowers.json'));
  const res = a.toolsSettings.execute_bash.deniedCommands.map((r) => new RegExp(r));
  const denied = (c) => res.some((r) => r.test(c));
  assert.ok(!denied('git push origin feature/main'));
  assert.ok(!denied('git push && git checkout main'));
  assert.ok(!denied('git push origin x; git switch main'));
  assert.ok(denied('git push origin main'));
  assert.ok(denied('git push origin +main'));
  assert.ok(denied('git push origin refs/heads/main'));
  assert.ok(denied('git -C /x push origin HEAD:master'));
  assert.ok(!denied('cp .env.example .env'));
  assert.ok(denied('cat .env'));
  for (const k of ['fs_write', 'write', 'fs_read', 'read']) {
    const p = a.toolsSettings[k].deniedPaths;
    assert.ok(!p.includes('.env.*') && !p.includes('.env.example'), k);
    assert.ok(p.includes('.env.local'), k);
  }
  assert.ok(a.permissions.rules.find((r) => r.capability === 'fs_write').match.includes('.env.*'));
});

test('reinstall removes stale skill files and manifest-listed stale skills, keeps user skills', () => {
  const { project, target } = mk();
  install({ target, projectDir: project, global: false });
  fs.writeFileSync(path.join(target, 'skills', 'tdd', 'stale.md'), 'x');
  fs.mkdirSync(path.join(target, 'skills', 'old-skill'));
  fs.writeFileSync(path.join(target, 'skills', 'old-skill', 'SKILL.md'), 'x');
  fs.mkdirSync(path.join(target, 'skills', 'mine'));
  fs.writeFileSync(path.join(target, 'skills', 'mine', 'SKILL.md'), 'mine');
  const mf = path.join(target, 'nopowers', 'installed-skills.json');
  fs.writeFileSync(mf, JSON.stringify([...readJson(mf), 'old-skill']));
  install({ target, projectDir: project, global: false });
  assert.ok(!fs.existsSync(path.join(target, 'skills', 'tdd', 'stale.md')));
  assert.ok(!fs.existsSync(path.join(target, 'skills', 'old-skill')));
  assert.equal(fs.readFileSync(path.join(target, 'skills', 'mine', 'SKILL.md'), 'utf8'), 'mine');
  assert.ok(fs.existsSync(path.join(target, 'skills', 'tdd', 'SKILL.md')));
});

// Final review fixes --------------------------------------------------------------------

const { spawnSync } = require('node:child_process');
const INSTALL = path.join(__dirname, '..', 'kiro', 'install.js');

test('same-named user skill dir not owned by nopowers -> abort, nothing deleted', () => {
  const { project, target } = mk();
  fs.mkdirSync(path.join(target, 'skills', 'tdd'), { recursive: true });
  fs.writeFileSync(path.join(target, 'skills', 'tdd', 'SKILL.md'), 'mine');
  assert.throws(() => install({ target, projectDir: project, global: false }), (e) => {
    assert.equal(e.code, 'NOPOWERS_SKILL_CONFLICT');
    assert.match(e.message, /skills[\\/]tdd/);
    return true;
  });
  assert.equal(fs.readFileSync(path.join(target, 'skills', 'tdd', 'SKILL.md'), 'utf8'), 'mine');
  assert.ok(!fs.existsSync(path.join(target, 'agents', 'nopowers.json')));
});

test('conflict + force -> overwritten; reinstall over own manifest -> no conflict', () => {
  const { project, target } = mk();
  fs.mkdirSync(path.join(target, 'skills', 'tdd'), { recursive: true });
  fs.writeFileSync(path.join(target, 'skills', 'tdd', 'SKILL.md'), 'mine');
  install({ target, projectDir: project, global: false, force: true });
  assert.notEqual(fs.readFileSync(path.join(target, 'skills', 'tdd', 'SKILL.md'), 'utf8'), 'mine');
  assert.doesNotThrow(() => install({ target, projectDir: project, global: false }));
});

test('CLI: conflict exits non-zero listing the dirs; --force installs', () => {
  const { project, target } = mk();
  fs.mkdirSync(path.join(target, 'skills', 'breakdown'), { recursive: true });
  fs.writeFileSync(path.join(target, 'skills', 'breakdown', 'SKILL.md'), 'mine');
  const r = spawnSync('node', [INSTALL, '--project', project], { encoding: 'utf8' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /skills[\\/]breakdown/);
  assert.match(r.stderr, /--force/);
  assert.equal(fs.readFileSync(path.join(target, 'skills', 'breakdown', 'SKILL.md'), 'utf8'), 'mine');
  const f = spawnSync('node', [INSTALL, '--project', project, '--force'], { encoding: 'utf8' });
  assert.equal(f.status, 0, f.stderr);
});

test('v3 shell deny rule excludes the .env.example forms', () => {
  const { project, target } = mk();
  install({ target, projectDir: project, global: false });
  const sh = readJson(path.join(target, 'agents', 'nopowers.json')).permissions.rules.find((r) => r.capability === 'shell');
  assert.ok(sh.match.includes('cat .env.*'));
  for (const x of ['cat .env.example', 'source .env.example', 'cat */.env.example']) assert.ok((sh.exclude || []).includes(x), x);
});

test('CLI --global ignores cwd overrides unless --project is given', () => {
  const { project } = mk({ disable: ['bash.push-main'] });
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'np-home-'));
  const env = { ...process.env, HOME: home, USERPROFILE: home };
  const agent = () => JSON.stringify(readJson(path.join(home, '.kiro', 'agents', 'nopowers.json')).toolsSettings.execute_bash);
  let r = spawnSync('node', [INSTALL, '--global'], { cwd: project, env, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(agent().includes('push'));
  r = spawnSync('node', [INSTALL, '--global', '--project', project], { cwd: project, env, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!agent().includes('push'));
});

test('profile: lite by default, full on request, bad value rejected', () => {
  const { project, target } = mk();
  install({ target, projectDir: project, global: false });
  const steering = () => fs.readFileSync(path.join(target, 'steering', 'nopowers.md'), 'utf8');
  assert.ok(steering().includes('\nProfile: lite\n'));
  install({ target, projectDir: project, global: false, profile: 'full' });
  assert.ok(steering().includes('\nProfile: full\n'));
  assert.throws(() => install({ target, projectDir: project, global: false, profile: 'cheap' }), /unknown profile/);
});

test('CLI: --profile full is written; a bad --profile exits non-zero', () => {
  const { project, target } = mk();
  const ok = spawnSync('node', [INSTALL, '--project', project, '--profile', 'full'], { encoding: 'utf8' });
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /profile: full/);
  assert.ok(fs.readFileSync(path.join(target, 'steering', 'nopowers.md'), 'utf8').includes('\nProfile: full\n'));
  const bad = spawnSync('node', [INSTALL, '--project', project, '--profile', 'x'], { encoding: 'utf8' });
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /--profile must be/);
});
