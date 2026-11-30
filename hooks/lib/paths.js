'use strict';

const norm = (p) => String(p).replace(/\\/g, '/');

const path = require('path');

const isAbs = (s) => s.startsWith('/') || /^[A-Za-z]:\//.test(s);

// Relative POSIX path of p against cwd, with ., .. and // normalized and leading "./" stripped.
// Handles backslashes and C:\ paths. A leading "../" (outside cwd) is left intact.
function toRel(p, cwd) {
  const s = path.posix.normalize(norm(p));
  const c = path.posix.normalize(norm(cwd || '')).replace(/\/+$/, '');
  let out = s;
  if (isAbs(s) && c) {
    const win = /^[A-Za-z]:/.test(s) && /^[A-Za-z]:/.test(c);
    const a = win ? s.toLowerCase() : s;
    const b = win ? c.toLowerCase() : c;
    if (a === b) out = '';
    else if (a.startsWith(b + '/')) out = s.slice(c.length + 1);
    else if (s.startsWith('/') && c.startsWith('/')) out = path.posix.relative(c, s);
  }
  out = out.replace(/^(\.\/)+/, '');
  return out === '.' ? '' : out;
}

// Glob -> RegExp: `**` any depth, `*` within a segment, `?` one non-slash char.
function globToRegExp(glob) {
  const g = norm(glob);
  let re = '';
  for (let i = 0; i < g.length; i++) {
    const ch = g[i];
    if (ch === '*') {
      if (g[i + 1] === '*') {
        i++;
        if (g[i + 1] === '/') { i++; re += '(?:.*/)?'; } else re += '.*';
      } else re += '[^/]*';
    } else if (ch === '?') re += '[^/]';
    else re += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp('^' + re + '$');
}

module.exports = { toRel, globToRegExp };
