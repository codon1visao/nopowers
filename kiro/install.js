#!/usr/bin/env node
'use strict';

// Kiro installer: Kiro has no plugin system, so copy nopowers into a project's
// `.kiro/` (or `~/.kiro/` with --global).
//
//   node kiro/install.js [--global] [--project <dir>] [--force] [--profile lite|full]
//
// --profile (default lite): lite skips e2e and the evidence report; full runs the whole workflow.
//
// A skill folder of the same name that an earlier nopowers install did not write (not in
// nopowers/installed-skills.json) is never replaced: the install aborts listing the folders,
// unless --force. With --global, .nopowers/guards.json is read only from an explicit --project.
//
// Writes (only these nopowers-owned paths; nothing else in .kiro/ is touched):
//   <target>/skills/<name>/**           every skill
//   <target>/nopowers/hooks/**          guard + lib + rules (copy)
//   <target>/nopowers/workflows/**      workflows (copy)
//   <target>/steering/nopowers.md       `inclusion: always` + bootstrap (replaces a session-start hook)
//   <target>/hooks/nopowers-guard.json  hooks v3 (IDE 1.x / CLI V3) -> guard.js
//   <target>/agents/nopowers.json       custom agent: 2.x hooks + toolsSettings AND v3 permissions.rules
//
// Kiro hooks do not fire inside subagents, so the agent's deny permissions are the backstop.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildBootstrap } = require('../hooks/session-start');
const { loadOverrides } = require('../hooks/lib/overrides');
const { BASH_RULES } = require('../hooks/rules/bash');

const REPO_ROOT = path.resolve(__dirname, '..');

// Static deny forms for every `block` bash rule. Keyed by rule id; the guard hook stays the
// precise evaluator (these are coarser). cp/mv of .env are left to the hook (cp .env.example .env is legit setup). `regex` is for CLI 2.x toolsSettings.deniedCommands,
// `globs` for v3/IDE permissions.rules shell `match` (glob semantics unverified, see platforms.md 4.6).
const ENV_FILE = '(?:^|[\\s/<"\'])\\.env(?!\\.example(?:\\s|$))(?:\\.[^\\s/"\']*)?["\']?(?:\\s|$)';
const BASH_DENY_PATTERNS = {
  'bash.rm-root': {
    regex: '^rm\\s+(?:-\\S+\\s+)+(?:/|/\\*|~/?\\*?|\\$\\{?HOME\\}?/?\\*?)(?:\\s|$)',
    globs: ['rm -rf /', 'rm -rf /*', 'rm -rf ~', 'rm -rf ~/', 'rm -rf ~/*', 'rm -fr /', 'rm -fr /*', 'rm -fr ~', 'rm -fr ~/*'],
  },
  'bash.push-main': {
    // One command segment only ([^;&|]*); refspec token must be exactly main/master, +main, <src>:main or refs/heads/main.
    regex: '^git(?:\\s+-\\S+(?:\\s+[^-\\s]\\S*)?)*\\s+push\\s(?:[^;&|]*\\s)?(?:\\+|[^\\s;&|]*:|refs/heads/)?(?:main|master)(?:\\s|$)',
    globs: ['git push * main', 'git push * master', 'git push * HEAD:main', 'git push * HEAD:master'],
  },
  'bash.drop-db': {
    regex: '[Dd][Rr][Oo][Pp]\\s+(?:[Dd][Aa][Tt][Aa][Bb][Aa][Ss][Ee]|[Ss][Cc][Hh][Ee][Mm][Aa])|schema:drop',
    globs: ['*drop database*', '*DROP DATABASE*', '*drop schema*', '*DROP SCHEMA*', '*schema:drop*'],
  },
  'bash.read-env': {
    regex: '^(?:cat|less|more|head|tail|grep|rg|awk|sed|source|\\.|xxd|od|strings|bat)(?:\\s.*)?' + ENV_FILE,
    globs: ['cat .env', 'cat .env.*', 'cat */.env', 'source .env', 'source .env.*', '. .env'],
    // v3 rules take an `exclude` list (platforms.md 4.6): keep `cat .env.example` usable.
    exclude: ['cat .env.example', 'cat */.env.example', 'source .env.example', '. .env.example'],
  },
};

// File-guard denies (paths relative to the project). Dynamic rules (files.migration, files.protect)
// depend on git state / project globs, so they are enforced by the guard hook only.
const FILE_DENY_PATTERNS = {
  'files.lockfile': { ops: ['write'], paths: ['package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lock', 'bun.lockb'] },
  'files.build-output': { ops: ['write'], paths: ['dist/**', '.next/**', 'build/**', 'coverage/**', 'node_modules/**'] },
  'files.env': { ops: ['read', 'write'], paths: ['.env', '.env.*'], exclude: ['.env.example'] },
  'files.guards-config': { ops: ['write'], paths: ['.nopowers/guards.json'] },
};

const ENV_SUFFIXES = ['local', 'development', 'production', 'test', 'staging'];

function copyDir(src, dest, written) {
  fs.mkdirSync(dest, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name);
    const d = path.join(dest, e.name);
    if (e.isDirectory()) copyDir(s, d, written);
    else if (e.isFile()) { fs.copyFileSync(s, d); written.push(d); }
  }
}

function writeFile(file, content, written) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  written.push(file);
}

function buildAgent({ guardCommand, overrides, global }) {
  const disable = new Set([...overrides.disable, ...overrides.ask]);
  // Rules in overrides.ask are kept OUT of the static deny lists: a static deny is absolute,
  // while the guard hook turns ask into a block with an "ask the user to run it" message.
  const blocks = BASH_RULES.filter((r) => r.decision === 'block' && !disable.has(r.id) && BASH_DENY_PATTERNS[r.id]);
  const regexes = blocks.map((r) => BASH_DENY_PATTERNS[r.id].regex);
  const globs = blocks.flatMap((r) => BASH_DENY_PATTERNS[r.id].globs);
  const globExclude = blocks.flatMap((r) => BASH_DENY_PATTERNS[r.id].exclude || []);

  const files = Object.entries(FILE_DENY_PATTERNS).filter(([id]) => !disable.has(id));
  const pathsFor = (op) => [...new Set(files.filter(([, f]) => f.ops.includes(op)).flatMap(([, f]) => f.paths))];
  const excludeFor = (op) => [...new Set(files.filter(([, f]) => f.ops.includes(op)).flatMap(([, f]) => f.exclude || []))];

  const hookEntry = (matcher) => ({ command: guardCommand, matcher });
  const toolsSettings = {};
  const permRules = [];
  if (regexes.length) {
    for (const k of ['execute_bash', 'shell']) toolsSettings[k] = { deniedCommands: regexes };
    const shellRule = { capability: 'shell', match: globs, effect: 'deny' };
    if (globExclude.length) shellRule.exclude = globExclude;
    permRules.push(shellRule);
  }
  for (const [op, cap, aliases] of [['write', 'fs_write', ['fs_write', 'write']], ['read', 'fs_read', ['fs_read', 'read']]]) {
    const paths = pathsFor(op);
    if (!paths.length) continue;
    // CLI 2.x deniedPaths has no `exclude`, so `.env.*` would also block .env.example:
    // in the 2.x form only, expand it to explicit suffixes.
    const paths2x = paths.flatMap((x) => (x === '.env.*' ? ENV_SUFFIXES.map((e) => `.env.${e}`) : [x]));
    for (const k of aliases) toolsSettings[k] = { deniedPaths: paths2x };
    const rule = { capability: cap, match: paths, effect: 'deny' };
    const ex = excludeFor(op);
    if (ex.length) rule.exclude = ex;
    permRules.push(rule);
  }

  return {
    name: 'nopowers',
    description: 'nopowers guards: denies destructive commands and protected files (backstop for subagents, where hooks do not fire).',
    tools: ['*'],
    includeMcpJson: true,
    resources: [`skill://${global ? '~/.kiro' : '.kiro'}/skills/*/SKILL.md`],
    hooks: { preToolUse: ['execute_bash', 'fs_write', 'fs_read'].map(hookEntry) },
    toolsSettings,
    permissions: { rules: permRules },
  };
}

function readManifest(file) {
  try {
    const prev = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(prev) ? prev.filter((n) => typeof n === 'string' && /^[\w-]+$/.test(n)) : [];
  } catch (_e) { return []; } // no or bad manifest: nothing is owned
}

// `projectDir` is where .nopowers/guards.json is read; null -> no overrides.
const PROFILES = ['lite', 'full'];

function install({ target, projectDir, global: isGlobal = false, force = false, profile = 'lite' }) {
  if (!PROFILES.includes(profile)) throw new Error(`unknown profile "${profile}" (use ${PROFILES.join(' or ')})`);
  const written = [];
  const tgt = path.resolve(target);
  const nopowersDir = path.join(tgt, 'nopowers');
  const skillsSrc = path.join(REPO_ROOT, 'skills');
  const shipped = fs.readdirSync(skillsSrc, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);

  // Owned-skills manifest. A same-named folder nopowers did not write is the user's: never delete it.
  const manifest = path.join(nopowersDir, 'installed-skills.json');
  const prev = readManifest(manifest);
  const conflicts = shipped.map((n) => path.join(tgt, 'skills', n)).filter((d, i) => fs.existsSync(d) && !prev.includes(shipped[i]));
  if (conflicts.length && !force) {
    const e = new Error(`these skill folders already exist and were not installed by nopowers:\n  ${conflicts.join('\n  ')}\n`
      + 'Rename or remove them, or re-run with --force to replace them.');
    e.code = 'NOPOWERS_SKILL_CONFLICT';
    e.conflicts = conflicts;
    throw e;
  }

  // skills (nopowers-owned folders only)
  for (const name of shipped) {
    const dest = path.join(tgt, 'skills', name);
    fs.rmSync(dest, { recursive: true, force: true }); // drop stale files; owned (or --force) dirs only
    copyDir(path.join(skillsSrc, name), dest, written);
  }
  // Remove dirs shipped by an earlier version but not this one. Never wipe skills/.
  for (const n of prev) {
    if (!shipped.includes(n)) fs.rmSync(path.join(tgt, 'skills', n), { recursive: true, force: true });
  }
  writeFile(manifest, JSON.stringify(shipped.slice().sort(), null, 2) + '\n', written);

  // hooks + workflows copies: replace wholesale so removed files do not linger
  for (const sub of ['hooks', 'workflows']) {
    fs.rmSync(path.join(nopowersDir, sub), { recursive: true, force: true });
    copyDir(path.join(REPO_ROOT, sub), path.join(nopowersDir, sub), written);
  }

  // steering: always-included bootstrap (content read from the source repo; workflows from target)
  const bootstrap = buildBootstrap('kiro', REPO_ROOT, { workflowsDir: path.join(nopowersDir, 'workflows'), profile });
  const template = fs.readFileSync(path.join(__dirname, 'steering', 'nopowers.md'), 'utf8');
  writeFile(path.join(tgt, 'steering', 'nopowers.md'), template.replace('{{BOOTSTRAP}}', () => bootstrap), written);

  // hooks v3
  const guardCommand = `node "${path.join(nopowersDir, 'hooks', 'guard.js')}" --platform kiro`;
  const hookFile = {
    version: 'v1',
    hooks: ['shell', 'write', 'read'].map((matcher) => ({
      name: `nopowers guard ${matcher}`,
      trigger: 'PreToolUse',
      matcher,
      enabled: true,
      action: { type: 'command', command: guardCommand, timeout: 10 },
      timeout: 10,
    })),
  };
  writeFile(path.join(tgt, 'hooks', 'nopowers-guard.json'), JSON.stringify(hookFile, null, 2) + '\n', written);

  // agent
  const { overrides } = projectDir === null ? { overrides: emptyOverrides() } : loadOverrides(projectDir || process.cwd());
  const agent = buildAgent({ guardCommand, overrides, global: isGlobal });
  writeFile(path.join(tgt, 'agents', 'nopowers.json'), JSON.stringify(agent, null, 2) + '\n', written);

  return { written };
}

const emptyOverrides = () => ({ disable: new Set(), ask: new Set(), protect: [] });

function main(argv) {
  const isGlobal = argv.includes('--global');
  const force = argv.includes('--force');
  const fi = argv.indexOf('--profile');
  const profile = fi >= 0 ? argv[fi + 1] : 'lite';
  if (!PROFILES.includes(profile)) {
    process.stderr.write(`nopowers: --profile must be ${PROFILES.join(' or ')}\n`);
    return 1;
  }
  const pi = argv.indexOf('--project');
  const explicit = pi >= 0 && argv[pi + 1] ? path.resolve(argv[pi + 1]) : null;
  const projectDir = explicit || path.resolve(process.cwd());
  const target = isGlobal ? path.join(os.homedir(), '.kiro') : path.join(projectDir, '.kiro');
  // --global: the cwd's guards.json is not applied to every project; only an explicit --project.
  const overridesDir = isGlobal && !explicit ? null : projectDir;
  try {
    const { written } = install({ target, projectDir: overridesDir, global: isGlobal, force, profile });
    process.stdout.write(`nopowers: installed ${written.length} files into ${target} (profile: ${profile})\n`);
    return 0;
  } catch (e) {
    if (e && e.code !== 'NOPOWERS_SKILL_CONFLICT') throw e;
    process.stderr.write(`nopowers: install aborted, nothing written. ${e.message}\n`);
    return 1;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));

module.exports = { install, BASH_DENY_PATTERNS, FILE_DENY_PATTERNS };
