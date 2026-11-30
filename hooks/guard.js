#!/usr/bin/env node
'use strict';

// nopowers guard CLI. Usage: node guard.js --platform <claude|codex|cursor|kiro>
// Reads the platform's hook payload on stdin, evaluates it, answers in the platform's format.
// Fails open: any error, empty/non-JSON stdin or unknown tool -> stderr warning, no stdout, exit 0.
//
// Debugging: if env NOPOWERS_LOG_PAYLOAD is set to a file path, the raw stdin (as received,
// one line) is appended to that file before evaluating, so real payloads can be captured
// and fixtures corrected. Logging failures are ignored.

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { normalize, respond } = require('./lib/platforms');
const { evaluateBash } = require('./lib/evaluate-bash');
const { evaluateFile } = require('./lib/evaluate-file');
const { loadOverrides } = require('./lib/overrides');

const warn = (m) => process.stderr.write(`nopowers guard: ${m}\n`);

function git(args, cwd) {
  return spawnSync('git', args, { cwd, encoding: 'utf8', timeout: 2000 });
}

function currentBranch(cwd) {
  try {
    const r = git(['rev-parse', '--abbrev-ref', 'HEAD'], cwd);
    if (r.error || r.status !== 0) return null;
    return r.stdout.trim() || null;
  } catch (_e) { return null; }
}

// Project root: git top level (via --show-cdup, so a symlinked cwd keeps its spelling),
// else the nearest ancestor holding `.nopowers/`, else cwd.
function projectRoot(cwd) {
  try {
    const r = git(['rev-parse', '--show-cdup'], cwd);
    if (!r.error && r.status === 0) return path.resolve(cwd, r.stdout.trim() || '.');
  } catch (_e) { /* not git */ }
  try {
    for (let d = path.resolve(cwd); ; d = path.dirname(d)) {
      if (fs.existsSync(path.join(d, '.nopowers'))) return d;
      if (path.dirname(d) === d) break;
    }
  } catch (_e) { /* ignore */ }
  return cwd;
}

// Merge-base of HEAD with the default branch (origin/HEAD, main, master), resolved lazily once.
// Returns (rel) -> true/false (present at the base) or null (no base, or not git).
function makeExistsAtBase(root) {
  let base;
  const resolveBase = () => {
    if (base !== undefined) return base;
    base = null;
    for (const ref of ['origin/HEAD', 'main', 'master']) {
      try {
        const r = git(['merge-base', 'HEAD', ref], root);
        if (!r.error && r.status === 0 && r.stdout.trim()) { base = r.stdout.trim(); break; }
      } catch (_e) { /* try next */ }
    }
    return base;
  };
  return (rel) => {
    try {
      const b = resolveBase();
      if (!b || rel.startsWith('../')) return null;
      const r = git(['cat-file', '-e', `${b}:${rel}`], root);
      if (r.error) return null;
      return r.status === 0;
    } catch (_e) { return null; }
  };
}

function makeIsTracked(cwd) {
  return (rel) => {
    try {
      const r = git(['ls-files', '--error-unmatch', '--', rel], cwd);
      if (r.error) return null;
      if (r.status === 0) return true;
      if (r.status === 1 && /did not match/i.test(r.stderr || '')) return false;
      return null;
    } catch (_e) { return null; }
  };
}

function main() {
  const i = process.argv.indexOf('--platform');
  const platform = i >= 0 ? process.argv[i + 1] : undefined;
  if (!['claude', 'codex', 'cursor', 'kiro'].includes(platform)) {
    warn(`unknown or missing --platform (${platform}); allowing.`);
    return 0;
  }

  let raw = '';
  try { raw = fs.readFileSync(0, 'utf8'); } catch (_e) { /* no stdin */ }

  const logFile = process.env.NOPOWERS_LOG_PAYLOAD;
  if (logFile) {
    try { fs.appendFileSync(logFile, raw.replace(/\r?\n/g, ' ').trim() + '\n'); } catch (_e) { /* ignored */ }
  }

  if (!raw.trim()) { warn('empty stdin; allowing.'); return 0; }
  let payload;
  try { payload = JSON.parse(raw); } catch (_e) { warn('stdin is not valid JSON; allowing.'); return 0; }

  const n = normalize(platform, payload);
  if (n.kind === 'other') return 0;

  const root = projectRoot(n.cwd);
  const { overrides, warnings } = loadOverrides(root);
  for (const w of warnings) warn(w);

  let decision;
  if (n.kind === 'bash') {
    const branch = /\bgit\b[\s\S]*\bpush\b/.test(n.command) ? currentBranch(n.cwd) : null;
    decision = evaluateBash(n.command, { cwd: n.cwd, currentBranch: branch, overrides });
  } else {
    decision = evaluateFile(
      { paths: n.paths, op: n.op },
      {
        cwd: n.cwd,
        root,
        overrides,
        isTracked: makeIsTracked(root),
        existsAtBase: makeExistsAtBase(root),
        exists: (rel) => { try { return fs.existsSync(path.resolve(root, rel)); } catch (_e) { return false; } },
      },
    );
  }

  const r = respond(platform, decision, payload && payload.hook_event_name);
  if (r.stdout) process.stdout.write(r.stdout + '\n');
  if (r.stderr) process.stderr.write(r.stderr + '\n');
  return r.exitCode;
}

let code = 0;
try { code = main(); } catch (e) { warn(`error (${e && e.message}); allowing.`); code = 0; }
process.exitCode = code;
