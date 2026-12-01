'use strict';

const base = (t) => (t || '').split('/').pop();
const RUNNERS = new Set(['npx', 'pnpm', 'yarn', 'npm', 'bunx', 'bun']);
const MAIN = new Set(['main', 'master']);

// Arguments after `prisma`, whether run directly or through a package runner in any form
// (npx, pnpm exec, pnpm --filter api exec, pnpm -F api, yarn workspace api, npm -w api exec ...).
function prismaArgs(tokens) {
  if (base(tokens[0] || '') === 'prisma') return tokens.slice(1);
  if (!RUNNERS.has(base(tokens[0] || ''))) return null;
  const i = tokens.findIndex((x, idx) => idx > 0 && base(x) === 'prisma');
  return i > 0 ? tokens.slice(i + 1) : null;
}
// `a b` appear next to each other among the positional args.
function hasPair(args, a, b) {
  const p = positional(args || []);
  return p.some((x, i) => x === a && p[i + 1] === b);
}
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
    // HEAD / @ name the current branch: compare it (unknown branch -> allow, fail open).
    if (dst === 'HEAD' || dst === '@') return !!ctx && MAIN.has(ctx.currentBranch);
    return MAIN.has(dst);
  });
}

const ENV_READERS = new Set(['cat', 'less', 'more', 'head', 'tail', 'grep', 'rg', 'awk', 'sed', 'source', '.', 'cp', 'xxd', 'od', 'strings', 'bat', 'mv']);
function isEnvFile(arg) {
  const b = arg.split('/').pop().toLowerCase();
  return /^\.env(\..+)?$/.test(b) && b !== '.env.example';
}

// grep/rg: the first positional is the search pattern, not a file, unless the pattern
// comes from -e/-f/--regexp/--file (then every positional is a file, and so is -f's value).
function grepFiles(args) {
  const patternByFlag = args.some((a) => /^-[A-Za-z]*[ef]/.test(a) && !a.startsWith('--') || /^--(regexp|file)(=|$)/.test(a));
  const p = positional(args);
  return patternByFlag ? p : p.slice(1);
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
  if (c === 'grep' || c === 'rg') return grepFiles(tokens.slice(1)).some(isEnvFile);
  return tokens.slice(1).some(isEnvFile);
}

// drop-db is checked per segment. Segments that only print or search text (echo, printf,
// grep, rg, git commit messages) do not execute SQL and are skipped, except when the
// command line pipes into a database client (`echo "DROP DATABASE x" | psql`).
const TEXT_ONLY = new Set(['echo', 'printf', 'grep', 'rg']);
const DB_CLIENT = /\|\s*(?:sudo\s+(?:-\S+\s+)*)?(?:\S*\/)?(?:psql|mysql|mariadb|sqlite3|sqlcmd|mongo|mongosh|cockroach|clickhouse-client|duckdb)\b/;
function dropDb(tokens, raw) {
  const c = base(tokens[0] || '');
  if (tokens.some((x) => x.endsWith('schema:drop'))) return true;
  if (!/drop\s+(database|schema)/i.test(tokens.join(' '))) return false;
  if (c === 'git' && positional(tokens.slice(1))[0] === 'commit') return false;
  if (TEXT_ONLY.has(c)) return (c === 'echo' || c === 'printf') && DB_CLIENT.test(raw || '');
  return true;
}

const BASH_RULES = [
  { id: 'bash.rm-root', decision: 'block', reason: 'Recursive/forced delete of the filesystem root or home directory.', match: (t) => rmRoot(t) },
  { id: 'bash.push-main', decision: 'block', reason: 'Pushing directly to main/master is not allowed. Use a feature branch and PR.', match: pushMain },
  {
    id: 'bash.drop-db', decision: 'block', reason: 'Dropping a database or schema is destructive.',
    match: (t, raw) => dropDb(t, raw),
  },
  { id: 'bash.read-env', decision: 'block', reason: 'Reading .env files would expose secrets.', match: (t) => readEnv(t) },
  { id: 'bash.ask.kubectl-delete', decision: 'ask', reason: 'kubectl delete removes cluster resources.', match: (t) => base(t[0]) === 'kubectl' && t.slice(1).includes('delete') },
  { id: 'bash.ask.helm-uninstall', decision: 'ask', reason: 'helm uninstall removes a release.', match: (t) => base(t[0]) === 'helm' && t.slice(1).includes('uninstall') },
  { id: 'bash.ask.git-reset-hard', decision: 'ask', reason: 'git reset --hard discards uncommitted work.', match: (t) => base(t[0]) === 'git' && t.includes('reset') && t.includes('--hard') },
  { id: 'bash.ask.prisma-migrate-reset', decision: 'ask', reason: 'prisma migrate reset wipes the database.', match: (t) => hasPair(prismaArgs(t), 'migrate', 'reset') },
  { id: 'bash.ask.prisma-force-reset', decision: 'ask', reason: 'prisma db push --force-reset wipes the database.', match: (t) => hasPair(prismaArgs(t), 'db', 'push') && t.includes('--force-reset') },
  { id: 'bash.ask.migration-revert', decision: 'ask', reason: 'Reverting a migration may lose data.', match: (t) => t.some((x) => x.endsWith('migration:revert')) },
  {
    id: 'bash.ask.publish', decision: 'ask', reason: 'Publishing a package is irreversible.',
    match: (t) => {
      const c = base(t[0]);
      if (!['npm', 'pnpm', 'yarn'].includes(c)) return false;
      // `publish` anywhere after the runner and its flags: npm --workspace api publish,
      // pnpm -r publish, yarn workspace api npm publish. Stop at a `--` separator.
      const rest = t.slice(1);
      const end = rest.indexOf('--');
      return positional(end >= 0 ? rest.slice(0, end) : rest).includes('publish');
    },
  },
];

module.exports = { BASH_RULES };
