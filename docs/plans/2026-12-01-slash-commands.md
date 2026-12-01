# Slash Commands Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add `/task`, `/fix-issue` and `/bump-version` as shortcuts into `task-flow` that preset the category and carry a task ID.

**Architecture:** The rules live once, in a `## Commands` section of `skills/using-nopowers/SKILL.md` (in the bootstrap on every platform). `workflows/task-flow.md` and `skills/breakdown/SKILL.md` learn the task ID and preset category. Thin `commands/*.md` files give Claude Code and Cursor a real `/` menu and point at those rules.

**Tech Stack:** Markdown skills, zero-dependency Node tests (`node --test`).

**Spec:** `docs/specs/2026-12-01-slash-commands-design.md`

## Global Constraints

- Command → category: `/task` → `feature`, `/fix-issue` → `bugfix`, `/bump-version` → `version-bump`.
- Task ID = first argument if it contains a digit; for names keep only `[A-Za-z0-9-]` (`#123` → `123`). No digit → no ID, whole text is the description.
- With an ID: branch `nopowers/<id>-<slug>`, run folder `docs/nopowers/<YYYY-MM-DD>-<id>-<slug>/`, commit messages start with `<id>: `.
- Breakdown keeps a preset category; a mismatch goes under `## Questions`, never a silent switch.
- `/bump-version [patch|minor|major|<x.y.z>]`; no argument → breakdown proposes a version (existing behavior).
- Bootstrap stays ≤ 10,000 chars on every platform (current max 4,589). SKILL.md ≤ 200 lines.
- Skills and workflows name actions, not tool names (existing lint).
- Claude manifest unchanged (`commands/` is auto-discovered); Cursor manifest gains `"commands": "./commands/"`.

## Review Focus

1. `/task add login page` (no ID) → runs with no ID, no `-` prefix in names, no `: ` commit prefix. Pinned in Task 1's required strings ("no ID").
2. `/task #123 ...` → `123` in branch name (no `#` in a git ref). Pinned in Task 1 (`#123`).
3. `/task` for something that is really a bug → category stays `feature`, question raised at checkpoint. Pinned in Task 1 (breakdown required string).
4. Codex/Kiro users typing the command without `/` → still routed. Pinned in Task 1 (`without the slash`) and Task 3 README.
5. Ordinary chat that merely contains the word "task" → not routed: only a message *starting* with the command counts. Pinned in Task 1 (`starts with`).

---

### Task 1: Command rules in the entry skill, workflow and breakdown

**Files:**
- Modify: `skills/using-nopowers/SKILL.md` (new `## Commands` section after `## Route the request`)
- Modify: `workflows/task-flow.md` (`**Categories.**` paragraph, `## task` steps 2–4, git rules, `**Final report.**`)
- Modify: `skills/breakdown/SKILL.md` (§2 Categorize, §3 version-bump paragraph)
- Test: `tests/content.test.js`

**Interfaces:**
- Produces: the `## Commands` section that Task 2's command files point to by name ("the Commands section of the using-nopowers skill"). `task.md` fields: `Task ID:`, `Preset category:`, `Version:` (bump level or exact version).

- [ ] **Step 1: Write the failing tests** — extend `REQUIRED` and `TASK_FLOW_REQUIRED`:

```js
// REQUIRED['using-nopowers'] gains:
'## Commands', '/task', '/fix-issue', '/bump-version', 'without the slash', 'starts with', 'contains a digit', '#123', 'no ID'
// REQUIRED.breakdown gains:
'Preset category', '## Questions'
// TASK_FLOW_REQUIRED gains:
'Task ID', 'nopowers/<id>-<slug>', '<YYYY-MM-DD>-<id>-<slug>', '`<id>: `', 'Preset category'
```

- [ ] **Step 2: Run** `node --test tests/content.test.js` — Expected: FAIL naming the missing strings.

- [ ] **Step 3: Write the text.**
  - `using-nopowers` `## Commands`: a message that starts with `/task`, `/fix-issue` or `/bump-version` (or the same word without the slash, for platforms without command files) is a coding task: run `task-flow` with the preset category from Global Constraints; the task-ID rule with the `#123` example; no digit → no ID; `/bump-version` argument meaning. Keep it under ~20 lines.
  - `task-flow`: Categories paragraph says a command presets the category and breakdown keeps it; `## task` records `Task ID`, `Preset category`, `Version` in `task.md`; slug, run folder and branch use `<id>-<slug>` when there is an ID; git rules: run commit messages start with `` `<id>: ` `` when there is an ID; final report and end summary show the task ID.
  - `breakdown` §2: if `task.md` has a `Preset category`, use it; if the task clearly doesn't fit, keep it and add the mismatch under `## Questions`. §3 version-bump: a level in `task.md` is applied to the current version; an exact version is used as is.

- [ ] **Step 4: Run** `npm test` — Expected: all pass (bootstrap size test included).

- [ ] **Step 5: Commit**

```bash
git add skills/using-nopowers/SKILL.md workflows/task-flow.md skills/breakdown/SKILL.md tests/content.test.js
git commit -m "feat: command rules for /task, /fix-issue, /bump-version"
```

### Task 2: Command files and Cursor manifest

**Files:**
- Create: `commands/task.md`, `commands/fix-issue.md`, `commands/bump-version.md`
- Modify: `.cursor-plugin/plugin.json` (add `"commands": "./commands/"`)
- Test: `tests/content.test.js`, `tests/manifests.test.js`

**Interfaces:**
- Consumes: Task 1's `## Commands` section in `using-nopowers`.

- [ ] **Step 1: Write the failing tests**

```js
// content.test.js
test('command files: one per command, description + argument-hint, pass arguments, point at the Commands section', () => {
  const dir = path.join(ROOT, 'commands');
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.endsWith('.md')).sort(), ['bump-version.md', 'fix-issue.md', 'task.md']);
  for (const f of ['task.md', 'fix-issue.md', 'bump-version.md']) {
    const { data, body } = frontmatter(read(path.join(dir, f)));
    assert.ok(data.description, `${f}: description`);
    assert.ok(data['argument-hint'], `${f}: argument-hint`);
    assert.ok(body.includes('$ARGUMENTS'), `${f}: $ARGUMENTS`);
    assert.ok(body.includes('using-nopowers'), `${f}: points at using-nopowers`);
  }
});
// manifests.test.js: in 'paths referenced by plugin manifests exist', loop over ['skills', 'hooks', 'commands'];
// and assert JSON.parse(cursor plugin.json).commands === './commands/'.
```

- [ ] **Step 2: Run** `node --test tests/content.test.js tests/manifests.test.js` — Expected: FAIL (`commands/` missing).

- [ ] **Step 3: Write the files.** Frontmatter `description` and `argument-hint` (`<taskId> <description>`; bump: `[patch|minor|major|<x.y.z>]`). Body, 3–5 lines: which command this is, `Arguments: $ARGUMENTS` (and "if no arguments appear above, use the text typed after the command"), and "Follow the Commands section of the using-nopowers skill." No rules repeated. Add the Cursor manifest key.

- [ ] **Step 4: Run** `npm test` — Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add commands/ .cursor-plugin/plugin.json tests/content.test.js tests/manifests.test.js
git commit -m "feat: command files for Claude Code and Cursor"
```

### Task 3: README

**Files:**
- Modify: `README.md` (new `### Commands` under `## Usage`)
- Test: `tests/content.test.js` (README test)

- [ ] **Step 1: Write the failing test** — the README test's string list gains `'### Commands'`, `'/task'`, `'/fix-issue'`, `'/bump-version'`, `'/nopowers:task'`.

- [ ] **Step 2: Run** `node --test tests/content.test.js` — Expected: FAIL.

- [ ] **Step 3: Write the section:** a table of the three commands (arguments, category, what's skipped); the task-ID naming with the `ABC-12` example (branch, folder, commit prefix); per platform: Claude Code (`/task`, may show as `/nopowers:task`), Cursor (command files, not run live), Codex and Kiro (type `task ABC-12 …` at the start of a message; no `/` menu).

- [ ] **Step 4: Run** `npm test` — Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add README.md tests/content.test.js
git commit -m "docs: slash commands in README"
```
