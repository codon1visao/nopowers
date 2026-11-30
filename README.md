# nopowers

A lightweight alternative to the superpowers skills plugin. Seven skills, one workflow, two stops. Installs on **Claude Code, Codex, Cursor and Kiro** straight from this git repo (no public marketplace).

One entry skill loads at the start of every session. For a coding task (feature, bug fix, version bump) it runs the `task-flow` workflow: breakdown, test-first implementation, QA verification with real evidence, code review. Guard hooks block dangerous shell commands and protected files.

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
| Block file edits and `.env` reads | yes (Edit/Write/Read hooks) |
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
```

It writes the skills, an always-on steering file (the bootstrap), guard hooks, and a `nopowers` custom agent carrying static deny permissions. Update with `git -C ~/nopowers pull` and re-run `node ~/nopowers/kiro/install.js` (same flags). **Re-run it after changing `.nopowers/guards.json` too**: the static denies are generated from it.

**What's enforced here**

| Capability | Status |
|---|---|
| Entry skill every session | yes (steering `inclusion: always`) |
| Block shell commands, edits, reads | yes (hooks, exit 2) |
| Ask-first rules | **no**: `ask` becomes a block |
| Guards inside subagents | **no**: hooks do not fire in Kiro subagents. The agent's static deny permissions (`permissions.rules`, `toolsSettings`) are the backstop; they are coarser than the hooks |
| Not verified by running Kiro | hook payload fields, permission glob semantics |

## Usage

Just describe a task. nopowers picks a category and runs the workflow in `workflows/task-flow.md`:

| Category | When | Skips |
|---|---|---|
| `feature` | default, also dependency upgrades | nothing |
| `bugfix` | fixing a defect | the plan document (a failing reproduction test is still written first) |
| `version-bump` | project's own release version + changelog | `tdd`, `e2e`; verify = build + existing tests + changelog/version consistency |

It stops at only two checkpoints:

1. **After breakdown**: category, subtasks, parallel groups, test cases, dependency installs. You approve or adjust.
2. **At the end**: `report.md` with what changed, the test-case table, evidence links, review result, nits.

Everything else runs unattended. Work happens on branch `nopowers/<slug>`, one commit per subtask and per fix round; nothing is pushed. Review failures loop through fixes for at most 3 rounds, then it stops and asks you. Questions and code reading are answered directly, with no workflow.

Run output lives in `docs/nopowers/<YYYY-MM-DD>-<slug>/` in your project: `task.md`, `breakdown.md`, `qa-*.md`, `review-<N>.md`, `report.md`, and `evidence/` (screenshots, JSON; gitignored). Frontend cases run on mobile (390x844) and desktop (1440x900). Cases that cannot run (no environment) are reported BLOCKED, never faked.

## Guard rules

Shell rules (`bash.*`) and file rules (`files.*`). "Ask" means a confirmation prompt on Claude Code and Cursor; on Codex and Kiro it is a block.

| Rule id | What it does | Decision |
|---|---|---|
| `bash.rm-root` | recursive+force `rm` on `/`, `~`, `$HOME` | block |
| `bash.push-main` | `git push` to `main`/`master` (incl. force); a bare `git push` while on main/master too | block |
| `bash.drop-db` | `DROP DATABASE` / `DROP SCHEMA`, `schema:drop` | block |
| `bash.read-env` | reading `.env*` (not `.env.example`) via `cat`, `grep`, `source`, `cp`, `< .env`, ... (`cp`/`mv` check sources only: a `.env` destination is allowed) | block |
| `bash.ask.kubectl-delete` | `kubectl delete` | ask |
| `bash.ask.helm-uninstall` | `helm uninstall` | ask |
| `bash.ask.git-reset-hard` | `git reset --hard` | ask |
| `bash.ask.prisma-migrate-reset` | `prisma migrate reset` | ask |
| `bash.ask.prisma-force-reset` | `prisma db push --force-reset` | ask |
| `bash.ask.migration-revert` | `migration:revert` (TypeORM) | ask |
| `bash.ask.publish` | `npm`/`pnpm`/`yarn publish` | ask |
| `files.lockfile` | hand edits to lockfiles | block |
| `files.build-output` | edits under `dist/`, `.next/`, `build/`, `coverage/`, `node_modules/` | block |
| `files.migration` | edits to git-tracked migration files (new ones are fine) | block |
| `files.env` | reading or editing `.env*` (not `.env.example`) | block |
| `files.guards-config` | agent edits to `.nopowers/guards.json` | block |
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

A missing file means defaults. Unknown ids print a warning on stderr and are ignored. Only humans edit this file; the agent is blocked from it. On Kiro, re-run the installer after changing it.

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

- Guards seem not to fire: on Codex check `/hooks` for trust; on Kiro re-run the installer.
- Capture raw hook payloads to report or correct a platform's shape: set `NOPOWERS_LOG_PAYLOAD=<file>` in the environment that launches the agent; each hook call appends its raw stdin to that file.
- Tests: `node --test`.

MIT licensed.
