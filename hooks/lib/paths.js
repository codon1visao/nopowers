'use strict';

const norm = (p) => String(p).replace(/\\/g, '/');

// Relative POSIX path of p against cwd; strips leading "./". Handles backslashes and C:\ paths.
function toRel(p, cwd) {
  let s = norm(p);
  const c = norm(cwd || '').replace(/\/+$/, '');
  if (c) {
    const win = /^[A-Za-z]:/.test(s) && /^[A-Za-z]:/.test(c);
    const a = win ? s.toLowerCase() : s;
    const b = win ? c.toLowerCase() : c;
    if (a === b) s = '';
    else if (a.startsWith(b + '/')) s = s.slice(c.length + 1);
  }
  s = s.replace(/^(\.\/)+/, '');
  return s;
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
