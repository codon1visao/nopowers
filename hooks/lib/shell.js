'use strict';

// Split a command line on && || ; | and newlines, outside quotes. Also splits on
// ( ) $( ) backtick and standalone { }, and recurses into $(...) / `...` bodies
// found inside double quotes. (A lone `&` is not a separator.)
function splitCommands(cmd) {
  if (typeof cmd !== 'string') return [];
  const out = [];
  let cur = '';
  let quote = null;
  const push = () => { if (cur.trim()) out.push(cur.trim()); cur = ''; };
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i];
    if (quote) {
      if (quote === '"' && c === '$' && cmd[i + 1] === '(') {
        let depth = 0;
        let j = i + 1;
        for (; j < cmd.length; j++) {
          if (cmd[j] === '(') depth++;
          else if (cmd[j] === ')' && --depth === 0) break;
        }
        out.push(...splitCommands(cmd.slice(i + 2, j)));
        cur += cmd.slice(i, j + 1);
        i = j;
        continue;
      }
      if (quote === '"' && c === '`') {
        let j = cmd.indexOf('`', i + 1);
        if (j < 0) j = cmd.length;
        out.push(...splitCommands(cmd.slice(i + 1, j)));
        cur += cmd.slice(i, j + 1);
        i = j;
        continue;
      }
      cur += c;
      if (c === '\\' && quote === '"' && i + 1 < cmd.length) cur += cmd[++i];
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '\\' && i + 1 < cmd.length) { cur += c + cmd[++i]; continue; }
    if (c === '"' || c === "'") { quote = c; cur += c; continue; }
    if (c === '\n' || c === ';' || c === '(' || c === ')' || c === '`') { push(); continue; }
    if (c === '$' && cmd[i + 1] === '(') { push(); i++; continue; }
    if ((c === '{' || c === '}') && (i === 0 || /\s|;/.test(cmd[i - 1])) && (i + 1 >= cmd.length || /\s|;/.test(cmd[i + 1]))) { push(); continue; }
    if (c === '|') { push(); if (cmd[i + 1] === '|') i++; continue; }
    if (c === '&' && cmd[i + 1] === '&') { push(); i++; continue; }
    cur += c;
  }
  push();
  return out;
}

// Shell-like tokenizer: quotes are stripped, a quoted run stays inside one token.
function tokenize(segment) {
  if (typeof segment !== 'string') return [];
  const tokens = [];
  let cur = '';
  let has = false;
  let quote = null;
  for (let i = 0; i < segment.length; i++) {
    const c = segment[i];
    if (quote) {
      if (c === quote) quote = null;
      else if (c === '\\' && quote === '"' && i + 1 < segment.length) cur += segment[++i];
      else cur += c;
      continue;
    }
    if (c === '"' || c === "'") { quote = c; has = true; continue; }
    if (c === '\\' && i + 1 < segment.length) { cur += segment[++i]; has = true; continue; }
    if (/\s/.test(c)) {
      if (has) { tokens.push(cur); cur = ''; has = false; }
      continue;
    }
    cur += c;
    has = true;
  }
  if (has) tokens.push(cur);
  return tokens;
}

const ASSIGN = /^[A-Za-z_][A-Za-z0-9_]*=/;
const SHELLS = new Set(['bash', 'sh', 'zsh']);
const base = (t) => t.split('/').pop();

// Strip leading sudo / env / VAR=val; expand `bash -c "script"` recursively.
function unwrap(tokens, depth = 0) {
  let t = tokens.slice();
  for (let guard = 0; t.length && guard < 50; guard++) {
    const w = base(t[0]);
    if (ASSIGN.test(t[0])) { t.shift(); continue; }
    if (w === 'sudo') {
      t.shift();
      while (t.length && t[0].startsWith('-')) {
        const f = t.shift();
        if (f === '-u' || f === '-g' || f === '-h' || f === '-p') t.shift();
      }
      continue;
    }
    if (w === 'env') {
      t.shift();
      while (t.length && (t[0].startsWith('-') || ASSIGN.test(t[0]))) t.shift();
      continue;
    }
    break;
  }
  if (!t.length) return [];
  if (SHELLS.has(base(t[0])) && depth < 5) {
    const i = t.findIndex((x, idx) => idx > 0 && /^-[a-z]*c$/.test(x));
    if (i > 0 && typeof t[i + 1] === 'string') {
      const out = [];
      for (const seg of splitCommands(t[i + 1])) out.push(...unwrap(tokenize(seg), depth + 1));
      return out;
    }
  }
  return [t];
}

module.exports = { splitCommands, tokenize, unwrap };
