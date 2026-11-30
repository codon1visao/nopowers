'use strict';

const base = (t) => (t || '').split('/').pop();
const RUNNERS = new Set(['npx', 'pnpm', 'yarn', 'npm', 'bunx', 'bun']);
const MAIN = new Set(['main', 'master']);

// Drop package-runner prefixes (npx, pnpm exec, yarn dlx ...) to reach the real tool.
function stripRunner(tokens) {
  let t = tokens.slice();
  while (t.length && RUNNERS.has(base(t[0])) && t.length > 1) {
    t = t.slice(1);
    while (t.length && (t[0].startsWith('-') || ['exec', 'dlx', 'run'].includes(t[0]))) t = t.slice(1);
    if (base(t[0] || '') === 'prisma' || !RUNNERS.has(base(t[0] || ''))) break;
  }
  return t;
}
const startsWith = (t, seq) => seq.every((s, i) => t[i] === s);
const positional = (tokens) => tokens.filter((x) => !x.startsWith('-'));

const ROOT_TARGETS = new Set(['/', '/*', '~', '~/', '~/*', '$HOME', '${HOME}', '$HOME/', '${HOME}/', '$HOME/*', '${HOME}/*']);

function rmRoot(tokens) {
  if (base(tokens[0]) !== 'rm') return false;
  const args = tokens.slice(1);
  let flag = false;
  for (const a of args) {
    if (a === '--recursive' || a === '--force') flag = true;
    else if (/^-[A-Za-z]+$/.test(a) && /[rRf]/.test(a)) flag = true;
  }
  return flag && args.some((a) => ROOT_TARGETS.has(a));
}

function gitPush(tokens) {
  if (base(tokens[0]) !== 'git') return null;
  const VAL = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path']);
  let i = 1;
  while (i < tokens.length && tokens[i].startsWith('-')) i += VAL.has(tokens[i]) ? 2 : 1;
  if (tokens[i] !== 'push') return null;
  return positional(tokens.slice(i + 1));
}

function pushMain(tokens, raw, ctx) {
  const pos = gitPush(tokens);
  if (!pos) return false;
  const refspecs = pos.slice(1);
  if (!refspecs.length) return !!ctx && MAIN.has(ctx.currentBranch);
  return refspecs.some((r) => {
    let dst = r.includes(':') ? r.slice(r.lastIndexOf(':') + 1) : r;
    dst = dst.replace(/^\+/, '').replace(/^refs\/heads\//, '');
    return MAIN.has(dst);
  });
}

const ENV_READERS = new Set(['cat', 'less', 'more', 'head', 'tail', 'grep', 'rg', 'awk', 'sed', 'source', '.', 'cp', 'xxd', 'od', 'strings', 'bat', 'mv']);
function isEnvFile(arg) {
  const b = arg.split('/').pop();
  return /^\.env(\..+)?$/.test(b) && b !== '.env.example';
}

function readEnv(tokens) {
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === '<' && tokens[i + 1] && isEnvFile(tokens[i + 1])) return true;
    if (/^<[^<]/.test(t) && isEnvFile(t.slice(1))) return true;
  }
  if (!ENV_READERS.has(base(tokens[0]))) return false;
  const c = base(tokens[0]);
  if (c === 'cp' || c === 'mv') return positional(tokens.slice(1)).slice(0, -1).some(isEnvFile);
  return tokens.slice(1).some(isEnvFile);
}

const BASH_RULES = [
  { id: 'bash.rm-root', decision: 'block', reason: 'Recursive/forced delete of the filesystem root or home directory.', match: (t) => rmRoot(t) },
  { id: 'bash.push-main', decision: 'block', reason: 'Pushing directly to main/master is not allowed. Use a feature branch and PR.', match: pushMain },
  {
    id: 'bash.drop-db', decision: 'block', reason: 'Dropping a database or schema is destructive.',
    match: (t, raw) => /drop\s+(database|schema)/i.test(raw || '') || t.some((x) => x.endsWith('schema:drop')),
  },
  { id: 'bash.read-env', decision: 'block', reason: 'Reading .env files would expose secrets.', match: (t) => readEnv(t) },
  { id: 'bash.ask.kubectl-delete', decision: 'ask', reason: 'kubectl delete removes cluster resources.', match: (t) => base(t[0]) === 'kubectl' && t.slice(1).includes('delete') },
  { id: 'bash.ask.helm-uninstall', decision: 'ask', reason: 'helm uninstall removes a release.', match: (t) => base(t[0]) === 'helm' && t.slice(1).includes('uninstall') },
  { id: 'bash.ask.git-reset-hard', decision: 'ask', reason: 'git reset --hard discards uncommitted work.', match: (t) => base(t[0]) === 'git' && t.includes('reset') && t.includes('--hard') },
  { id: 'bash.ask.prisma-migrate-reset', decision: 'ask', reason: 'prisma migrate reset wipes the database.', match: (t) => startsWith(stripRunner(t).map(base0), ['prisma', 'migrate', 'reset']) },
  { id: 'bash.ask.prisma-force-reset', decision: 'ask', reason: 'prisma db push --force-reset wipes the database.', match: (t) => startsWith(stripRunner(t).map(base0), ['prisma', 'db', 'push']) && t.includes('--force-reset') },
  { id: 'bash.ask.migration-revert', decision: 'ask', reason: 'Reverting a migration may lose data.', match: (t) => t.some((x) => x.endsWith('migration:revert')) },
  {
    id: 'bash.ask.publish', decision: 'ask', reason: 'Publishing a package is irreversible.',
    match: (t) => {
      const c = base(t[0]);
      if (!['npm', 'pnpm', 'yarn'].includes(c)) return false;
      const p = positional(t.slice(1));
      return p[0] === 'publish' || (c === 'yarn' && p[0] === 'npm' && p[1] === 'publish');
    },
  },
];

function base0(x, i) { return i === 0 ? base(x) : x; }

module.exports = { BASH_RULES };
