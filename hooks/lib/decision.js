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

module.exports = { allow, ask, block, mostSevere, EMPTY_OVERRIDES };
