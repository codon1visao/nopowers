'use strict';

const fs = require('fs');
const path = require('path');
const { EMPTY_OVERRIDES } = require('./decision');
const { BASH_RULES } = require('../rules/bash');
const { FILE_RULES } = require('../rules/files');

const ALL_RULE_IDS = [...BASH_RULES, ...FILE_RULES].map((r) => r.id);

function emptyOverrides() {
  return { disable: new Set(), ask: new Set(), protect: [] };
}

function idList(raw, key, warnings) {
  const out = new Set();
  if (raw === undefined) return out;
  if (!Array.isArray(raw)) {
    warnings.push(`guards.json: "${key}" must be an array of rule ids; ignored.`);
    return out;
  }
  for (const id of raw) {
    if (typeof id === 'string' && ALL_RULE_IDS.includes(id)) out.add(id);
    else warnings.push(`guards.json: unknown rule id in "${key}": ${JSON.stringify(id)}; ignored.`);
  }
  return out;
}

// Never throws. Missing file -> empty; any problem -> empty for that field + warning.
function loadOverrides(cwd) {
  const warnings = [];
  const overrides = emptyOverrides();
  try {
    const file = path.join(String(cwd || '.'), '.nopowers', 'guards.json');
    if (!fs.existsSync(file)) return { overrides, warnings };
    let data;
    try {
      data = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    } catch (e) {
      warnings.push(`guards.json: could not read or parse (${e.message}); using defaults.`);
      return { overrides, warnings };
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      warnings.push('guards.json: top level must be an object; using defaults.');
      return { overrides, warnings };
    }
    overrides.disable = idList(data.disable, 'disable', warnings);
    overrides.ask = idList(data.ask, 'ask', warnings);
    if (data.protect !== undefined) {
      if (!Array.isArray(data.protect)) warnings.push('guards.json: "protect" must be an array of globs; ignored.');
      else {
        for (const g of data.protect) {
          if (typeof g === 'string' && g.trim()) overrides.protect.push(g);
          else warnings.push(`guards.json: invalid glob in "protect": ${JSON.stringify(g)}; ignored.`);
        }
      }
    }
  } catch (e) {
    warnings.push(`guards.json: unexpected error (${e.message}); using defaults.`);
    return { overrides: emptyOverrides(), warnings };
  }
  return { overrides, warnings };
}

module.exports = { loadOverrides, ALL_RULE_IDS, EMPTY_OVERRIDES };
