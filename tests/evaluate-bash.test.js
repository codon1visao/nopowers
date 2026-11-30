'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { evaluateBash } = require('../hooks/lib/evaluate-bash');
const { EMPTY_OVERRIDES, mostSevere, allow, ask, block } = require('../hooks/lib/decision');
const { splitCommands, tokenize, unwrap } = require('../hooks/lib/shell');

// [command, currentBranch, expectedDecision, expectedRuleId]
const TABLE = [
  ['rm -rf /', null, 'block', 'bash.rm-root'],
  ['sudo rm -fr ~', null, 'block', 'bash.rm-root'],
  ['rm -r -f $HOME', null, 'block', 'bash.rm-root'],
  ['bash -c "rm -rf /"', null, 'block', 'bash.rm-root'],
  ['cd x && rm -rf ~/', null, 'block', 'bash.rm-root'],
  ['rm -rf ${HOME}/', null, 'block', 'bash.rm-root'],
  ['rm -rf ./dist', null, 'allow'],
  ['rm -rf node_modules', null, 'allow'],
  ['git commit -m "drop rm -rf / from docs"', null, 'allow'],

  ['git push origin main', null, 'block', 'bash.push-main'],
  ['git push -f origin HEAD:main', null, 'block', 'bash.push-main'],
  ['git push --force-with-lease origin +master', null, 'block', 'bash.push-main'],
  ['git push origin refs/heads/main', null, 'block', 'bash.push-main'],
  ['git push', 'main', 'block', 'bash.push-main'],
  ['git push', 'master', 'block', 'bash.push-main'],
  ['git push origin feature/x', null, 'allow'],
  ['git push', 'feature/x', 'allow'],
  ['git push', null, 'allow'],
  ['git push origin HEAD', 'main', 'block', 'bash.push-main'],
  ['git push -u origin HEAD', 'master', 'block', 'bash.push-main'],
  ['git push origin @', 'main', 'block', 'bash.push-main'],
  ['git push origin HEAD:HEAD', 'main', 'block', 'bash.push-main'],
  ['git push origin +HEAD', 'main', 'block', 'bash.push-main'],
  ['git push origin HEAD', 'feature/x', 'allow'],
  ['git push -u origin HEAD', null, 'allow'],
  ['git push origin HEAD:feature/x', 'main', 'allow'],

  ['psql -c "DROP DATABASE app"', null, 'block', 'bash.drop-db'],
  ['npm run schema:drop', null, 'block', 'bash.drop-db'],
  ['npx typeorm schema:drop', null, 'block', 'bash.drop-db'],
  // Final review (Ruling Y): drop-db is tested per segment and skips echo / grep / rg / git commit
  // segments: echo prints text and does not execute SQL. Piping it into a DB client still blocks.
  ['echo "drop schema x"', null, 'allow'],
  ['git commit -m "chore: drop schema.graphql file"', null, 'allow'],
  ['grep -rn "drop database" docs', null, 'allow'],
  ['rg -i "drop schema" src', null, 'allow'],
  ['echo "DROP DATABASE app" | psql', null, 'block', 'bash.drop-db'],
  ['printf "drop schema x" | mysql', null, 'block', 'bash.drop-db'],
  ['bash -c "psql -c \'DROP SCHEMA public\'"', null, 'block', 'bash.drop-db'],

  ['cat .env', null, 'block', 'bash.read-env'],
  ['grep KEY .env.local', null, 'block', 'bash.read-env'],
  ['source .env', null, 'block', 'bash.read-env'],
  ['. ./.env.production', null, 'block', 'bash.read-env'],
  ['node app.js < .env', null, 'block', 'bash.read-env'],
  ['sh -c "cat .env"', null, 'block', 'bash.read-env'],
  ['cat .env.example', null, 'allow'],
  ['ls -la .env*', null, 'allow'],
  ['echo ".env" >> .gitignore', null, 'allow'],
  ['git add .env.example', null, 'allow'],
  ['rg -n ".env" src', null, 'allow'],
  ['grep -rn .env src', null, 'allow'],
  ['grep -e KEY .env', null, 'block', 'bash.read-env'],
  ['grep -f .env src/a.ts', null, 'block', 'bash.read-env'],
  ['rg KEY .env', null, 'block', 'bash.read-env'],
  ['rg -n KEY apps/api/.env.local', null, 'block', 'bash.read-env'],
  ['cat .ENV', null, 'block', 'bash.read-env'],
  ['cat config/.Env.Local', null, 'block', 'bash.read-env'],
  ['cat .ENV.EXAMPLE', null, 'allow'],

  ['kubectl delete pod x', null, 'ask', 'bash.ask.kubectl-delete'],
  ['helm uninstall app', null, 'ask', 'bash.ask.helm-uninstall'],
  ['git reset --hard HEAD~1', null, 'ask', 'bash.ask.git-reset-hard'],
  ['npx prisma migrate reset', null, 'ask', 'bash.ask.prisma-migrate-reset'],
  ['pnpm prisma db push --force-reset', null, 'ask', 'bash.ask.prisma-force-reset'],
  ['npm run migration:revert', null, 'ask', 'bash.ask.migration-revert'],
  ['npm publish', null, 'ask', 'bash.ask.publish'],
  ['yarn npm publish', null, 'ask', 'bash.ask.publish'],
  ['pnpm --filter api exec prisma migrate reset', null, 'ask', 'bash.ask.prisma-migrate-reset'],
  ['pnpm -F api prisma db push --force-reset', null, 'ask', 'bash.ask.prisma-force-reset'],
  ['yarn workspace api prisma migrate reset', null, 'ask', 'bash.ask.prisma-migrate-reset'],
  ['npx prisma --schema prisma/schema.prisma migrate reset --force', null, 'ask', 'bash.ask.prisma-migrate-reset'],
  ['npm --workspace api publish', null, 'ask', 'bash.ask.publish'],
  ['pnpm -r publish --access public', null, 'ask', 'bash.ask.publish'],
  ['yarn workspace api npm publish', null, 'ask', 'bash.ask.publish'],
  ['pnpm --filter api exec prisma migrate dev', null, 'allow'],
  ['pnpm -F api prisma db push', null, 'allow'],
  ['npm --workspace api run build', null, 'allow'],

  ['git reset --soft HEAD~1', null, 'allow'],
  ['npm test', null, 'allow'],
  ['', null, 'allow'],
  ['echo "unbalanced', null, 'allow'],

  ['echo $(cat .env)', null, 'block', 'bash.read-env'],
  ['echo `cat .env`', null, 'block', 'bash.read-env'],
  ['(cd x && cat .env)', null, 'block', 'bash.read-env'],
  ['{ cat .env; }', null, 'block', 'bash.read-env'],
  ['echo "$(cat .env)"', null, 'block', 'bash.read-env'],
  ['cp .env.example .env', null, 'allow'],
  ['mv .env.example .env', null, 'allow'],
  ['cp .env /tmp/x', null, 'block', 'bash.read-env'],
  ['cat .env.example .env', null, 'block', 'bash.read-env'],
  ['git stash push -m x', 'main', 'allow'],
  ['git -C . push origin main', null, 'block', 'bash.push-main'],
  ['echo ${HOME}', null, 'allow'],
  ['npm test && git push origin main', null, 'block', 'bash.push-main'],
  ['kubectl delete pod x; rm -rf /', null, 'block', 'bash.rm-root'],
];

for (const [cmd, branch, decision, ruleId] of TABLE) {
  test(`${JSON.stringify(cmd)} [${branch}] -> ${decision}${ruleId ? ' ' + ruleId : ''}`, () => {
    const d = evaluateBash(cmd, { currentBranch: branch, overrides: EMPTY_OVERRIDES });
    assert.equal(d.decision, decision);
    if (ruleId) assert.equal(d.ruleId, ruleId);
  });
}

test('fails open on non-string input', () => {
  assert.equal(evaluateBash(undefined, {}).decision, 'allow');
});

test('decision helpers and mostSevere', () => {
  assert.deepEqual(allow(), { decision: 'allow' });
  assert.equal(mostSevere([allow(), ask('a', 'r'), block('b', 'r')]).ruleId, 'b');
  assert.equal(mostSevere([allow(), ask('a', 'r')]).ruleId, 'a');
  assert.equal(mostSevere([]).decision, 'allow');
});

test('shell helpers', () => {
  assert.deepEqual(splitCommands('a && b || c; d | e\nf'), ['a', 'b', 'c', 'd', 'e', 'f']);
  assert.deepEqual(splitCommands('echo "a && b"'), ['echo "a && b"']);
  assert.deepEqual(tokenize('git commit -m "a b" \'c d\''), ['git', 'commit', '-m', 'a b', 'c d']);
  assert.deepEqual(unwrap(['sudo', 'env', 'A=1', 'rm', '-rf', 'x']), [['rm', '-rf', 'x']]);
  assert.deepEqual(unwrap(['bash', '-c', 'a && b y']), [['a'], ['b', 'y']]);
});
