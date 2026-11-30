'use strict';

const { allow, ask, block, mostSevere } = require('./decision');
const { splitCommands, tokenize, unwrap } = require('./shell');
const { BASH_RULES } = require('../rules/bash');

// Single place where per-project overrides will apply (Task 4):
// return null to skip a rule, or the decision kind to use ('block' | 'ask').
function effectiveDecision(rule, _overrides) {
  return rule.decision;
}

function evaluateBash(command, ctx) {
  try {
    if (typeof command !== 'string' || !command.trim()) return allow();
    const c = ctx || {};
    const segments = [];
    for (const seg of splitCommands(command)) segments.push(...unwrap(tokenize(seg)));
    const found = [];
    for (const rule of BASH_RULES) {
      const kind = effectiveDecision(rule, c.overrides);
      if (!kind) continue;
      for (const tokens of segments) {
        if (rule.match(tokens, command, c)) {
          found.push(kind === 'block' ? block(rule.id, rule.reason) : ask(rule.id, rule.reason));
          break;
        }
      }
    }
    return mostSevere(found);
  } catch (_e) {
    return allow();
  }
}

module.exports = { evaluateBash };
