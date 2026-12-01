'use strict';

const { allow, ask, block, mostSevere, effectiveDecision } = require('./decision');
const { toRootRel } = require('./paths');
const { FILE_RULES } = require('../rules/files');

function evaluatePath(p, op, c) {
  if (typeof p !== 'string' || !p.trim()) return allow();
  const rel = toRootRel(p, c.cwd, c.root);
  if (!rel) return allow();
  const rc = {
    ...c,
    isTracked: typeof c.isTracked === 'function' ? c.isTracked : () => null,
    exists: typeof c.exists === 'function' ? c.exists : () => false,
    existsAtBase: typeof c.existsAtBase === 'function' ? c.existsAtBase : () => null,
  };
  const found = [];
  for (const rule of FILE_RULES) {
    if (!rule.ops.includes(op)) continue;
    const kind = effectiveDecision(rule, c.overrides);
    if (!kind) continue;
    try {
      if (rule.match(rel, rc)) found.push(kind === 'block' ? block(rule.id, rule.reason) : ask(rule.id, rule.reason));
    } catch (_e) { /* a failing rule never blocks */ }
  }
  return mostSevere(found);
}

function evaluateFile(input, ctx) {
  try {
    if (!input || !Array.isArray(input.paths)) return allow();
    const c = ctx || {};
    return mostSevere(input.paths.map((p) => evaluatePath(p, input.op, c)));
  } catch (_e) {
    return allow();
  }
}

module.exports = { evaluateFile };
