'use strict';
// Content lint for skills, platform references and workflows. Zero deps.
// Later skill tasks add their entry to REQUIRED (and nothing else).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildBootstrap } = require('../hooks/session-start');

const ROOT = path.resolve(__dirname, '..');
const SKILLS = path.join(ROOT, 'skills');
const WORKFLOWS = path.join(ROOT, 'workflows');
const REFS = path.join(SKILLS, 'using-nopowers', 'references');
const PLATFORMS = ['claude', 'codex', 'cursor', 'kiro'];

const MAX_SKILL_LINES = 200;
const BOOTSTRAP_MAX_CHARS = 10000; // Claude Code caps SessionStart additionalContext at 10,000 chars
const TOOL_NAMES = [/\bBash\b/, /Task\(/, /Agent tool/, /\bapply_patch\b/, /\bfs_write\b/, /\bexecute_bash\b/, /\brun_terminal_cmd\b/];

// Strings each skill's SKILL.md must contain. Tasks 8-10 add their skills here.
const REQUIRED = {
  'using-nopowers': [
    'Workflows folder', 'checkpoint', 'references/', 'answer directly',
    'concise and clear', 'Update version to 2.4.0', 'Build release app with version increases', 'Cut a new minor release', 'upgrade next to 15', '## Commands', '/task', '/fix-issue', '/bump-version', '/code-review', '`optional`', 'Profile: <name>', 'without the slash', 'starts with', 'contains a digit', '#123', 'no ID', 'reads as a task', 'as typed',
  ],
  breakdown: [
    'feature', 'bugfix', 'version-bump', 'dependency upgrade', 'depends_on', 'surface', 'parallel',
    'breakdown.md', 'checkpoint', 'reproduces the bug', 'dirty',
    'no unit-test runner',
    'Preset category', '## Questions', 'or the version the task names', 'fetched on the server',
    'loading', 'empty state', 'mobile-specific',
    'Definition of Done', '| ID | Subtask | Surface | Case | Steps | Expected |', 'Lint', '`web`', '`api`', '`ios`', '`cli`',
  ],
  tdd: [
    'fails for the right reason', 'Public interface', 'boundaries', 'Test.createTestingModule', 'Deterministic',
    'snapshot', 'edge cases', 'targeted', 'Never the full suite', 'Unit tests are your tool', 'npx eslint', 'TC-<n> <behavior>',
    'run (never edit) the failing QA test', 'no red test',
    'Server Components', 'user-event', 'next/navigation', 'next/cache', 'FormData', 'error-context.md',
  ],
  'qa-verify': [
    '| ID | Surface | Case | Expected | Steps | Status | Image |', '||ID||Surface||Case||Expected||Steps||Status||Image||',
    'BLOCKED', 'partially verified', 'never', 'report.md', 'parallel', 'version-bump', 'checks-<N>.md', '| build |', '| lint  |', '| unit  |',
    '*Changelog*', '*Environment*', '*Test cases*', '*Code review*', 'Tools per surface', 'xcrun simctl', 'adb', '_electron',
    'Evidence bundle', 'jira-comment.txt', '-evidence.zip', '<id or slug>', 'file name only',
    'never in the zip', 'traces/', 'e2e/.auth/', "final round's runner", '`{`, `}`, `*`, `_`', 'never leave a cell empty',
    'scan every text file', 'Delete any old', 'PNG, JSON and output files the rows name',
    'page/console errors', 'NOT RUN',
  ],
  'frontend-testing': [
    '390', '844', '1440', '900', 'iPhone 14', 'Desktop Chrome', 'page.viewportSize()', 'navigator.userAgent',
    'webServer', '-mobile.png', '-desktop.png', '@playwright/test', '--retries=0',
    'distinct from the API', 'next start',
    'pageerror', 'pageErrors', 'consoleErrors', 'failedRequests', 'Failed to load resource', 'only when its Expected',
    'horizontalOverflow', 'scrollWidth', 'open every screenshot',
    'storageState', 'e2e/.auth/user.json', 'auth.setup.ts', "dependencies: ['setup']",
    "trace: 'retain-on-failure'", 'evidence/traces/', 'error-context.md', 'query string', 'expected-error', 'allowedErrors', 'page.route', '[?#]', "broken ? 'failed' : info.status", 'this one command',
  ],
  'backend-testing': [
    'supertest', 'test/', '.e2e-spec.ts', 'Test.createTestingModule', 'redact', 'authorization', 'cookie', 'evidence/',
    "import * as fs from 'node:fs'",
  ],
  'code-review': [
    'blocking', 'nit', 'review-', 'base commit', 'breakdown.md', 'CLAUDE.md', 'AGENTS.md', 'security', 'test quality',
    'pass', 'fail', 'checks-<N>.md', 'A good unit test', 'standalone `/code-review`',
    'hydration', 'a client component that is also rendered on the server', 'useEffect', 'stable `key`', 'keyboard', '`alt`',
  ],
};

const REFERENCE_REQUIRED = ['subagent', 'parallel', 'ask the user', 'do the step yourself', 'Smaller model (implementers only)'];

const TASK_FLOW_SKILLS = ['breakdown', 'tdd', 'qa-verify', 'frontend-testing', 'backend-testing', 'code-review'];
const TASK_FLOW_REQUIRED = [
  'nopowers/<slug>', 'docs/nopowers/', 'BLOCKED', 'max_rounds: 3', 'base commit', 'never push', '.gitignore',
  'evidence/', 'dirty', 'one commit per subtask', 'fix round', 'blocking', 'files QA wrote', 'Planned installs',
  'checks-<N>.md', 'as `qa-verify` describes', 'evidence bundle', '-evidence.zip', 'Definition of Done', 'Lean mode', 'no e2e on a red build', '**Profiles.**', 'the `lite` profile', 'not in `lite`', '**Reports save tokens.**', 'only the non-PASS rows', '**Optional.**', 'not run (request with `/code-review`)', 'standalone review', 'merge-base', 'info/exclude', 'never staged or committed', 'Never add it to `.gitignore`', '**Models.**', 'Only implementer (coding subtask) subagents', 're-dispatched once on the session model',
  '| ID | Surface | Case | Steps | Expected |', 'Confirm the test cases',
  'Never commit a red subtask',
  'Task ID', 'whenever the task states one', 'task ID (if any) and the branch name', 'as typed', 'without the ID', 'nopowers/<id>-<slug>', '<YYYY-MM-DD>-<id>-<slug>', '`<id>: `', 'Preset category',
];
// Spec §6.2, compared with `#` comments and trailing spaces stripped.
const TASK_FLOW_FRONTMATTER = [
  'name: task-flow',
  'description: "Default workflow for any coding task: feature, bug fix, version bump."',
  'steps: [task, breakdown, implement, verify, review]',
  'checkpoints: [after-breakdown, end]',
  'optional: [review]',
  'review:',
  '  max_rounds: 3',
  'categories:',
  '  feature:',
  '    default: true',
  '    skip: []',
  '  bugfix:',
  '    skip: [plan]',
  '  version-bump:',
  '    skip: [tdd, e2e]',
  '    verify: build-tests-changelog',
  'profiles:',
  '  full:',
  '    default: true',
  '    skip: []',
  '  lite:',
  '    skip: [e2e, evidence]',
].join('\n');

const read = (f) => fs.readFileSync(f, 'utf8');

// Returns { raw, data, body } for a file starting with a `---` block; data holds top-level `key: value` lines.
function frontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!m) return { raw: '', data: {}, body: text };
  const data = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (!kv) continue;
    let v = kv[2].trim();
    if (/^(["']).*\1$/.test(v)) v = v.slice(1, -1);
    else if (/^\[.*\]$/.test(v)) v = v.slice(1, -1).split(',').map((s) => s.trim()).filter(Boolean);
    data[kv[1]] = v;
  }
  return { raw: m[1], data, body: text.slice(m[0].length) };
}

const skillDirs = () => fs.readdirSync(SKILLS, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
const skillFile = (name) => path.join(SKILLS, name, 'SKILL.md');
const workflowFiles = () => (fs.existsSync(WORKFLOWS) ? fs.readdirSync(WORKFLOWS).filter((f) => f.endsWith('.md')) : []);

test('frontmatter parser reads key: value, quotes and inline lists', () => {
  const { data, body } = frontmatter('---\nname: x\ndescription: "a: b"\nsteps: [a, b]\n  nested: y\n---\nBODY');
  assert.deepEqual(data, { name: 'x', description: 'a: b', steps: ['a', 'b'] });
  assert.equal(body, 'BODY');
});

test('every skill has SKILL.md with name === folder and a description', () => {
  for (const dir of skillDirs()) {
    const f = skillFile(dir);
    assert.ok(fs.existsSync(f), `${dir}: SKILL.md missing`);
    const { data } = frontmatter(read(f));
    assert.equal(data.name, dir, `${dir}: frontmatter name`);
    assert.ok(typeof data.description === 'string' && data.description.trim(), `${dir}: description`);
  }
});

test(`every SKILL.md is at most ${MAX_SKILL_LINES} lines`, () => {
  for (const dir of skillDirs()) {
    const lines = read(skillFile(dir)).split('\n').length;
    assert.ok(lines <= MAX_SKILL_LINES, `${dir}: ${lines} lines`);
  }
});

test('skills and workflows name actions, not tool names (tool names live in references/)', () => {
  const files = [...skillDirs().map(skillFile), ...workflowFiles().map((f) => path.join(WORKFLOWS, f))];
  for (const f of files) {
    const text = read(f);
    for (const re of TOOL_NAMES) assert.ok(!re.test(text), `${path.relative(ROOT, f)}: tool name ${re}`);
  }
});

test('REQUIRED strings appear in each listed skill', () => {
  for (const [name, strings] of Object.entries(REQUIRED)) {
    const f = skillFile(name);
    assert.ok(fs.existsSync(f), `${name}: SKILL.md missing`);
    const text = read(f);
    for (const s of strings) assert.ok(text.includes(s), `${name}: missing "${s}"`);
  }
});

test('one reference per platform, each with the required strings and the subagent fallback', () => {
  for (const p of PLATFORMS) {
    const f = path.join(REFS, `${p}.md`);
    assert.ok(fs.existsSync(f), `references/${p}.md missing`);
    const text = read(f);
    for (const s of REFERENCE_REQUIRED) assert.ok(text.includes(s), `references/${p}.md: missing "${s}"`);
    assert.ok(text.includes('No subagents → do the step yourself, in order.'), `references/${p}.md: fallback line`);
  }
});

test(`bootstrap fits in ${BOOTSTRAP_MAX_CHARS} chars on every platform`, () => {
  for (const p of PLATFORMS) {
    const n = buildBootstrap(p, ROOT).length;
    assert.ok(n <= BOOTSTRAP_MAX_CHARS, `${p}: ${n} chars`);
  }
});

test('every workflow has a name matching its file and a description', () => {
  const files = workflowFiles();
  assert.ok(files.includes('task-flow.md'), 'workflows/task-flow.md missing');
  for (const f of files) {
    const { data } = frontmatter(read(path.join(WORKFLOWS, f)));
    assert.equal(data.name, f.replace(/\.md$/, ''), `${f}: name`);
    assert.ok(data.description, `${f}: description`);
  }
});

test('task-flow frontmatter matches spec §6.2', () => {
  const { raw } = frontmatter(read(path.join(WORKFLOWS, 'task-flow.md')));
  const clean = raw.split('\n').map((l) => l.replace(/\s+#.*$/, '').replace(/\s+$/, '')).filter(Boolean).join('\n');
  assert.equal(clean, TASK_FLOW_FRONTMATTER);
});

test('task-flow body: one ## section per step, skills named, required strings', () => {
  const text = read(path.join(WORKFLOWS, 'task-flow.md'));
  const { data, body } = frontmatter(text);
  const headings = [...body.matchAll(/^## (\S+)/gm)].map((m) => m[1]);
  assert.deepEqual(headings, data.steps, 'sections must follow steps, in order');
  for (const s of TASK_FLOW_SKILLS) assert.ok(new RegExp(`\\b${s}\\b`).test(body), `missing skill "${s}"`);
  for (const s of TASK_FLOW_REQUIRED) assert.ok(text.includes(s), `missing "${s}"`);
});

test('README has per-platform install sections, guards table and config format', () => {
  const { ALL_RULE_IDS } = require('../hooks/lib/overrides');
  const readme = read(path.join(ROOT, 'README.md'));
  for (const s of ['## Claude Code', '## Codex', '## Cursor', '## Kiro', '<repo-url>', '.nopowers/guards.json', "What's enforced here", '### Commands', '/task', '/fix-issue', '/bump-version', '/nopowers:task', '### Evidence for Jira', 'jira-comment.txt', 'not tried in a live Jira', 'Definition of Done', 'checks-<N>.md', '.git/info/exclude', '--profile full', 'Other platforms always run `full`']) {
    assert.ok(readme.includes(s), `README missing "${s}"`);
  }
  for (const id of ALL_RULE_IDS) assert.ok(readme.includes('`' + id + '`'), `README missing rule id ${id}`);
  assert.equal((readme.match(/What's enforced here/g) || []).length >= 4, true, 'one "What\'s enforced here" per platform');
});

test('command files: one per command, description + argument-hint, pass arguments, point at the Commands section', () => {
  const dir = path.join(ROOT, 'commands');
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.endsWith('.md')).sort(), ['bump-version.md', 'code-review.md', 'fix-issue.md', 'task.md']);
  for (const f of ['task.md', 'fix-issue.md', 'bump-version.md', 'code-review.md']) {
    const { data, body } = frontmatter(read(path.join(dir, f)));
    assert.ok(data.description, `${f}: description`);
    assert.ok(data['argument-hint'], `${f}: argument-hint`);
    assert.ok(body.includes('$ARGUMENTS'), `${f}: $ARGUMENTS`);
    assert.ok(body.includes('using-nopowers'), `${f}: points at using-nopowers`);
    const cmd = '`/' + f.replace(/\.md$/, '') + '`';
    assert.ok(body.includes(cmd), `${f}: body names its command ${cmd}`);
  }
});
