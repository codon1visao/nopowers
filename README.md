# nopowers

A lightweight alternative to the superpowers skills plugin. Seven skills, one workflow, two stops. Installs on **Claude Code, Codex, Cursor and Kiro** straight from this git repo (no public marketplace).

One entry skill loads at the start of every session. For a coding task (feature, bug fix, version bump) it runs the `task-flow` workflow: breakdown, test-first implementation, QA verification with real evidence, and code review when you ask for it. Guard hooks block dangerous shell commands and protected files.

```
TASK → BREAKDOWN ──⏸ checkpoint──▶ IMPLEMENT → VERIFY → REVIEW ──pass──▶ ⏸ final report
                                      ▲                    │
                                      └── fail (≤3 rounds) ┘   round 3 fails → stop, ask user
```

Requires Node 20+ (hooks and the Kiro installer are zero-dependency Node scripts) and git (the workflow creates a branch and commits). Playwright (frontend QA) and Docker/a database (if your backend tests need them) are your project's own setup; when missing, QA marks the affected cases BLOCKED rather than faking a pass. Replace `<repo-url>` below with this repo's git URL.

## Claude Code

```
/plugin marketplace add <repo-url>
/plugin install nopowers@nopowers
```

Update: `/plugin marketplace update nopowers`. Try without installing: `claude --plugin-dir <path-to-clone>`.

**What's enforced here**

| Capability | Status |
|---|---|
| Entry skill every session | yes (`SessionStart` hook) |
| Block / ask on shell commands | yes, both |
| Block file edits and `.env` reads | yes (Edit/Write/Read/Grep hooks) |
| Guards inside subagents | yes |
| Unsupported | nothing |

Checked live on Claude Code 2.1.321 with `--plugin-dir`: `cat .env` was denied and the bootstrap was injected. Marketplace install itself was not exercised in that check.

## Codex

```
codex plugin marketplace add <repo-url>
codex            # then /plugins, install nopowers, start a new session
```

Then open `/hooks` and **trust the nopowers hooks** (re-trust after any hook change). Update: `codex plugin marketplace upgrade nopowers`. Subagents are on by default; if your setup disabled them, set `[agents] enabled = true`. Codex only dispatches subagents when told to, which the skills do explicitly.

**What's enforced here**

| Capability | Status |
|---|---|
| Entry skill every session | yes (`SessionStart` hook, once trusted) |
| Block shell commands | yes |
| Ask-first rules | **no**: Codex cannot ask from a hook, so `ask` rules become blocks ("ask the user to run it themselves") |
| Block file edits | yes (`apply_patch` hook, paths parsed from the patch) |
| Block file reads | **no**: Codex has no read tool; reads are only guarded when done through the shell (`cat .env`) |
| Guards inside subagents | unverified |

Unverified on a real Codex install: that plugin hooks load for CLI-installed plugins, and the exact manifest hook field. If hooks do not appear in `/hooks`, the skills still work through auto-discovery but guards are off.

Codex and Cursor run the hooks through `sh -c '...'`. On Windows without a `sh` on `PATH` (Git Bash, WSL) the hook command cannot start, and the guards fail open (nothing is blocked).

## Cursor

Pick one:

1. **From GitHub Repository**: Customize > From GitHub Repository, enter `<repo-url>` (uses `.cursor-plugin/marketplace.json`).
2. **Team marketplace** (Teams/Enterprise admin): Dashboard > Plugins & MCPs > Add Marketplace > Import from Repo, enter `<repo-url>`.
3. **Local**: `git clone <repo-url> ~/.cursor/plugins/local/nopowers`, then run "Developer: Reload Window" (Enterprise needs "Allow Local Plugin Imports").

Cursor has no documented CLI install command. The `.cursor-plugin/marketplace.json` schema was not verified against Cursor itself; if option 1 rejects it, use option 3.

**What's enforced here**

| Capability | Status |
|---|---|
| Entry skill every session | yes (`sessionStart` hook) |
| Block / ask on shell commands | yes (`beforeShellExecution`); ask is not enforced on the `preToolUse` path |
| Block file edits and reads | yes (`preToolUse` Write/Delete, `beforeReadFile`) |
| Guards inside subagents | unverified |
| Not verified by running Cursor | hook payload shapes (use `NOPOWERS_LOG_PAYLOAD`, see Troubleshooting) |

## Kiro

Kiro has no plugin system, so a script copies nopowers into `.kiro/`:

```
git clone <repo-url> ~/nopowers
cd <your-project>
node ~/nopowers/kiro/install.js                    # this project: ./.kiro/
node ~/nopowers/kiro/install.js --global           # all projects: ~/.kiro/
node ~/nopowers/kiro/install.js --project <dir>    # a project from anywhere
node ~/nopowers/kiro/install.js --profile full     # turn e2e + evidence back on
```

**Profile.** Kiro installs with `--profile lite` by default, to save credits on small plans: no e2e tests and no evidence report (screenshots, `report.md`, Jira comment, zip). Test cases are still planned and confirmed, and each is proven by a unit or integration test named `TC-<n>`. Re-run the installer with `--profile full` for the whole workflow. Other platforms always run `full`.

It writes the skills, an always-on steering file (the bootstrap), guard hooks, and a `nopowers` custom agent carrying static deny permissions. Update with `git -C ~/nopowers pull` and re-run `node ~/nopowers/kiro/install.js` (same flags). **Re-run it after changing `.nopowers/guards.json` too**: the static denies are generated from it. With `--global`, the overrides come only from an explicit `--project <dir>`; otherwise the global agent uses the defaults.

If `.kiro/skills/` already holds a folder with the same name as a nopowers skill that nopowers did not install, the installer stops, lists the folders and writes nothing. Rename them, or re-run with `--force` to replace them.

**Select the `nopowers` agent.** Where the guards live depends on the Kiro version:

- **IDE 1.x / CLI v3**: the hook file `.kiro/hooks/nopowers-guard.json` applies to every chat. The agent's `permissions.rules` (the static denies, the only backstop inside subagents) apply only while the `nopowers` agent is active.
- **CLI 2.x**: `.kiro/hooks/` is not read. The guard hooks and the `toolsSettings` denies exist only in `agents/nopowers.json`, so **nothing is guarded unless that agent is active**.

Start chats with `kiro-cli chat --agent nopowers` (or `/agent swap nopowers` inside a chat), or make it the default: `kiro-cli settings chat.defaultAgent nopowers`. In the IDE, pick the `nopowers` agent in the chat's agent selector. These commands come from the Kiro CLI docs and were not run here.

**What's enforced here**

| Capability | Status |
|---|---|
| Entry skill every session | yes (steering `inclusion: always`) |
| Block shell commands, edits, reads | yes (hooks, exit 2): IDE 1.x / CLI v3 through `.kiro/hooks`; CLI 2.x **only while the `nopowers` agent is active** |
| Ask-first rules | **no**: `ask` becomes a block |
| Guards inside subagents | **no**: hooks do not fire in Kiro subagents. The agent's static deny permissions (`permissions.rules`, `toolsSettings`) are the backstop while the `nopowers` agent is active; they are coarser than the hooks |
| Not verified by running Kiro | hook payload fields, permission glob semantics |

## Usage

Just describe a task. nopowers picks a category and runs the workflow in `workflows/task-flow.md`:

| Category | When | Skips |
|---|---|---|
| `feature` | default, also dependency upgrades | nothing |
| `bugfix` | fixing a defect | the plan document (a failing reproduction test is still written first) |
| `version-bump` | project's own release version + changelog | `tdd`, `e2e`; verify = build + lint + unit tests + changelog/version consistency |

It stops at only two checkpoints:

1. **After breakdown**: category, subtasks, parallel groups, dependency installs, and the **test cases** (ID, Surface, Case, Steps, Expected). The test cases are the Definition of Done; you confirm or edit them before any code is written.
2. **At the end**: `report.md` and a Jira comment with changelog, environment, the test-case table, checks and the code-review summary, plus a Jira-ready evidence zip.

Two kinds of tests: implementers write **unit tests** test-first (TDD) as their own tool; verify first runs **build, lint and the full unit suite**, then proves each confirmed **test case** end to end with the surface's own tool (Playwright for web, supertest for APIs, XCUITest/Maestro for iOS, Espresso/Maestro for Android, the real binary for CLIs).

Everything else runs unattended. Work happens on branch `nopowers/<slug>` (`nopowers/<id>-<slug>` when you give a task ID, see Commands below), one commit per subtask and per fix round; nothing is pushed. Code review is optional: ask for it in the task ("… and review it") or run `/code-review` after the run. Verify and review failures loop through fixes for at most 3 rounds in total, then it stops and asks you. Questions and code reading are answered directly, with no workflow.

Run output lives in `docs/nopowers/<YYYY-MM-DD>-<slug>/` (`<YYYY-MM-DD>-<id>-<slug>` with a task ID) in your project: `task.md`, `breakdown.md`, `checks-<N>.md`, `qa-*.md`, `review-<N>.md`, `report.md`, and `evidence/` (screenshots, JSON). The run folder is never committed: nopowers lists `docs/nopowers/` in the repo's local exclude file (`.git/info/exclude`), so your `.gitignore` and codebase stay untouched. Web cases run on mobile (390x844) and desktop (1440x900). Cases that cannot run (no environment) are reported BLOCKED, never faked.

### Evidence for Jira

The end of a run also writes `evidence/<id or slug>-evidence.zip` and `evidence/jira-comment.txt` (never committed).

- The comment proves the task is done: status line, changelog summary, environment (device, viewport, user agent, OS, build), the test-case table `ID | Surface | Case | Expected | Steps | Status | Image` (Image = file name in the zip), checks, and the code-review summary.
- The zip is flat: the screenshots and JSON the final round's rows name, runner, build, lint and unit output, `report.md`, `jira-comment.txt`.
- Attach the zip's files to the ticket, then paste `jira-comment.txt` as a comment.
- Never in it: Playwright traces and the signed-in session (`e2e/.auth/`). Traces can hold tokens and cookies; trace links in the zipped `report.md` point at local files only.
- The comment is Jira wiki markup, not tried in a live Jira. Jira Cloud's editor may need the markup inserted through its wiki-markup option.

### Commands

Three commands preset the category, so the breakdown does not have to guess, and `/code-review` runs the optional review:

| Command | Arguments | Category | Skips |
|---|---|---|---|
| `/task` | `<task ID> <description>` | `feature` | nothing |
| `/fix-issue` | `<task ID> <description>` | `bugfix` | the plan (the failing reproduction test is still written first) |
| `/bump-version` | `[patch\|minor\|major\|<x.y.z>]` | `version-bump` | `tdd`, `e2e` |
| `/code-review` | `[task ID \| run folder]` | the run's own | runs only the review step: findings become fix rounds, then the report is rebuilt. No run on the branch → standalone review of the branch, findings only |

The task ID is the first argument if it contains a digit (`ABC-12`, `#123`, `4521`). Branch and run-folder names keep only letters, digits and `-` of it (`#123` becomes `123`); commit prefixes, `task.md` and `report.md` keep it as typed (`#123: fix login`), so GitHub issue links still work. No digit means no ID, and the whole text is the description. `/bump-version` takes no task ID; with no argument the breakdown proposes a version.

With an ID, for example `/task ABC-12 add CSV export`:

- branch `nopowers/ABC-12-add-csv-export`
- run folder `docs/nopowers/<YYYY-MM-DD>-ABC-12-add-csv-export/`
- every commit message starts with `ABC-12: ` (the ID as typed)
- the ID appears in `report.md`

Per platform:

- **Claude Code**: type `/task`, `/fix-issue`, `/bump-version` or `/code-review`. The plugin's commands may show up namespaced, e.g. `/nopowers:task`; Claude Code also has a built-in `/code-review`, so use `/nopowers:code-review` if the built-in one opens.
- **Cursor**: the plugin manifest points at the same command files. This follows Cursor's docs and was not run live.
- **Codex and Kiro**: no `/` menu. Start a message with `task ABC-12 add CSV export` (or `fix-issue ...`, `bump-version ...`); the entry skill treats it the same way.

## Guard rules

Shell rules (`bash.*`) and file rules (`files.*`). "Ask" means a confirmation prompt on Claude Code and Cursor; on Codex and Kiro it is a block.

| Rule id | What it does | Decision |
|---|---|---|
| `bash.rm-root` | recursive+force `rm` on `/`, `~`, `$HOME` | block |
| `bash.push-main` | `git push` to `main`/`master` (incl. force); a bare `git push`, or a push to `HEAD` / `@`, while on main/master too | block |
| `bash.drop-db` | `DROP DATABASE` / `DROP SCHEMA`, `schema:drop` (text in `echo`, `grep`, `rg` or a `git commit` message is ignored unless piped into a DB client) | block |
| `bash.read-env` | reading `.env*` (not `.env.example`) via `cat`, `grep`, `source`, `cp`, `< .env`, ... (`cp`/`mv` check sources only: a `.env` destination is allowed; for `grep`/`rg` the search pattern is not a file) | block |
| `bash.ask.kubectl-delete` | `kubectl delete` | ask |
| `bash.ask.helm-uninstall` | `helm uninstall` | ask |
| `bash.ask.git-reset-hard` | `git reset --hard` | ask |
| `bash.ask.prisma-migrate-reset` | `prisma migrate reset`, also through runners (`pnpm --filter api exec`, `yarn workspace api`, ...) | ask |
| `bash.ask.prisma-force-reset` | `prisma db push --force-reset` | ask |
| `bash.ask.migration-revert` | `migration:revert` (TypeORM) | ask |
| `bash.ask.publish` | `npm`/`pnpm`/`yarn publish`, also with workspace flags (`npm --workspace api publish`, `pnpm -r publish`) | ask |
| `files.lockfile` | hand edits to lockfiles | block |
| `files.build-output` | edits to files under `dist/`, `.next/`, `build/`, `coverage/`, `node_modules/` that git does not track (tracked source in such a folder is fine) | block |
| `files.migration` | edits to migration files that already exist on the default branch (at the merge-base with `origin/HEAD`, `main` or `master`); ones created in this branch are fine | block |
| `files.env` | reading or editing `.env*` (not `.env.example`) | block |
| `files.guards-config` | agent edits to `.nopowers/guards.json` (at any depth) | block |
| `files.protect` | edits to paths matched by your `protect` globs | block |

### Per-project overrides: `.nopowers/guards.json`

```json
{
  "disable": ["bash.push-main"],
  "ask": ["bash.drop-db"],
  "protect": ["src/generated/**"]
}
```

- `disable`: turn rules off by id.
- `ask`: downgrade a block rule to ask-first (still a block on Codex and Kiro).
- `protect`: extra globs where edits are blocked (`files.protect`).

The file lives at the project root (the git top level, else the nearest folder holding `.nopowers/`), and applies even when the agent runs in a subfolder such as `apps/api`; paths in `protect` are relative to that root. A missing file means defaults. Unknown ids print a warning on stderr and are ignored. Only humans edit this file; the agent is blocked from it. On Kiro, re-run the installer after changing it.

## Updating

| Platform | How |
|---|---|
| Claude Code | `/plugin marketplace update nopowers` |
| Codex | `codex plugin marketplace upgrade nopowers`, then re-trust hooks in `/hooks` if they changed |
| Cursor | re-sync the marketplace, or `git pull` in `~/.cursor/plugins/local/nopowers` and reload the window |
| Kiro | `git -C ~/nopowers pull`, then re-run `node ~/nopowers/kiro/install.js` |

## Adding a workflow or category

Workflows are data. Add `workflows/<name>.md` with frontmatter (`name` equal to the filename, `description`, `steps`, `checkpoints`, `categories`) and one `## <step>` section per step, in order. The entry skill picks the workflow whose `description` matches the task. To add a category, add an entry under `categories:` in the workflow (with `skip:` tokens `plan`, `tdd`, `e2e`) and a line in the `breakdown` skill's category guide. No code changes. Run `node --test` afterwards; the content tests lint skills and workflows.

## Troubleshooting

- Guards seem not to fire: on Codex check `/hooks` for trust; on Kiro re-run the installer and check that the `nopowers` agent is active (required on CLI 2.x).
- Capture raw hook payloads to report or correct a platform's shape: set `NOPOWERS_LOG_PAYLOAD=<file>` in the environment that launches the agent; each hook call appends its raw stdin to that file. **The log holds raw payloads**: commands, file paths, edit contents, and on Cursor `beforeReadFile` the full content of the file being read, so secrets (even from a blocked `.env` read) can land in it. Use it briefly, keep the file outside the repo, and delete it afterwards.
- Tests: `node --test`.

MIT licensed.
