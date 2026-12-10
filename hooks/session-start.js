#!/usr/bin/env node
'use strict';

// Session-start bootstrap: injects the entry skill (+ platform reference) as context.
// Usable as a module (buildBootstrap) and as a CLI: node session-start.js --platform <p>

const fs = require('node:fs');
const path = require('node:path');

function readIfExists(file) {
  try { return fs.readFileSync(file, 'utf8'); } catch (_e) { return ''; }
}

function buildBootstrap(platform, pluginRoot, opts = {}) {
  const root = path.resolve(pluginRoot);
  const workflows = (opts && opts.workflowsDir) || path.join(root, 'workflows');
  const skillDir = path.join(root, 'skills', 'using-nopowers');
  const entry = readIfExists(path.join(skillDir, 'SKILL.md'));
  const ref = /^[\w-]+$/.test(String(platform)) ? readIfExists(path.join(skillDir, 'references', `${platform}.md`)) : '';
  const parts = ['<nopowers-bootstrap>', `Plugin root: ${root}`, `Workflows folder: ${workflows}`];
  if (opts && opts.profile) parts.push(`Profile: ${opts.profile}`);
  if (entry) parts.push(entry.replace(/\s+$/, ''));
  if (ref) parts.push(ref.replace(/\s+$/, ''));
  parts.push('</nopowers-bootstrap>');
  return parts.join('\n') + '\n';
}

function format(platform, text) {
  if (platform === 'cursor') return JSON.stringify({ additional_context: text });
  if (platform === 'claude' || platform === 'codex') {
    return JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: text } });
  }
  return text; // kiro and unknown: plain stdout text
}

function main(argv) {
  const i = argv.indexOf('--platform');
  const platform = i >= 0 ? argv[i + 1] : 'claude';
  const root = path.resolve(__dirname, '..');
  process.stdout.write(format(platform, buildBootstrap(platform, root)) + '\n');
}

module.exports = { buildBootstrap };

if (require.main === module) {
  try { main(process.argv.slice(2)); } catch (e) { process.stderr.write(`nopowers session-start: ${e && e.message}\n`); }
  process.exitCode = 0;
}
