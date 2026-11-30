'use strict';

const RANK = { allow: 0, ask: 1, block: 2 };

const allow = () => ({ decision: 'allow' });
const ask = (ruleId, reason) => ({ decision: 'ask', ruleId, reason });
const block = (ruleId, reason) => ({ decision: 'block', ruleId, reason });

// Most severe wins (block > ask > allow); the first of equal severity wins.
function mostSevere(decisions) {
  let best = allow();
  for (const d of decisions || []) {
    if (d && RANK[d.decision] > RANK[best.decision]) best = d;
  }
  return best;
}

const EMPTY_OVERRIDES = Object.freeze({ disable: new Set(), ask: new Set(), protect: [] });

// Single place where per-project overrides apply (Task 4), shared by all evaluators:
// return null to skip a rule, or the decision kind to use ('block' | 'ask').
// Rules without a `decision` field (file rules) default to 'block'.
function effectiveDecision(rule, overrides) {
  const o = overrides || EMPTY_OVERRIDES;
  if (o.disable && o.disable.has(rule.id)) return null; // disable wins over ask
  const kind = rule.decision || 'block';
  if (kind === 'block' && o.ask && o.ask.has(rule.id)) return 'ask';
  return kind;
}

module.exports = { allow, ask, block, mostSevere, effectiveDecision, EMPTY_OVERRIDES };
