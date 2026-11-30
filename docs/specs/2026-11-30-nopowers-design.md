# nopowers — Design

Date: 2026-11-30
Status: draft, awaiting approval

## 1. Intent

A lighter alternative to [superpowers](https://github.com/obra/superpowers) that installs on **Claude Code, Codex, Cursor and Kiro** from one repo. One entry skill is loaded at the start of every session and routes coding tasks into a **workflow** defined as a file in `workflows/`. The first workflow takes a task through breakdown, test-first implementation, QA verification with real evidence, and code review, using subagents per step and running independent work in parallel. Hooks add hard guardrails on dangerous shell commands and protected files.

**Why:** superpowers is heavier than wanted (many skills, many stops). The owner wants fewer moving parts, plus features superpowers lacks: categorized workflows, mandatory QA evidence (screenshots / JSON) with a copyable test-case table, a review→fix loop, and guard hooks.

**Audience:** the owner and other people who install it from the git repo. Not published to any public marketplace.

## 2. Goals, non-goals, anti-goals

**Goals**
- One source of skills/workflows/hooks shared by all four platforms.
- Workflows are data: adding a workflow or category means editing files in `workflows/`, not code.
- Every feature/bug-fix ends with evidence a human can check and a test-case table they can paste.
- Guard hooks block the listed dangerous actions on every platform that can enforce them, and say plainly where a platform can't.
- README with install instructions per platform.

**Non-goals**
- Public marketplace listing.
- Backend stacks other than Node.js/NestJS; frontend stacks other than Next.js (other stacks may work, but aren't designed for).
- A brainstorming/spec-writing skill. The task step clarifies only what's needed to break the task down.
- Guards as a security boundary. They are guardrails against agent mistakes, not against a determined attacker.

**Anti-goals** (would make it a failure even if it works)
- Heavier than superpowers: long skills, many stops, many skills.
- "Verified" without evidence, or evidence that was fabricated / copied from config instead of captured.
- Tests written to pass rather than to catch bugs.
- An infinite review→fix loop.
- Editing users' global/home config to install (except Kiro, which has no plugin installer; see §9).

## 3. Constraints

- Platforms differ in hooks, subagents, and install mechanism (§8). Skills must name **actions** ("dispatch a subagent", "ask the user"), never platform tool names; per-platform mapping lives in reference files.
- Every step that uses a subagent must have an inline fallback (main agent does the step itself) for platforms/configs without subagents (e.g. Codex without multi-agent enabled).
- Guard script runs on macOS, Linux and Windows → written in Node (no bash), zero dependencies.
- The repo has no build step; files are used as-is.

## 4. Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (picked)** | Shared `skills/`, `workflows/`, `hooks/guard.js` + thin per-platform manifests; native git-based plugin install where available, install script for Kiro | One copy of everything, native updates. Cost: 4 small manifest/hook files to keep in sync; Kiro updates by re-running the script. |
| B | Single source + build step generating one folder per platform | Tailored output per platform, but a build step and generated folders — heavier, against the "lighter" goal. |
| C | `npx nopowers init` copying files into each project's `.claude/.cursor/.codex/.kiro` | Uniform, but per-project copies, no automatic updates, writes into users' project config. |

Owner picked **A**: lightest to maintain, updates come free, the Kiro exception is isolated in one script.

## 5. Repo layout

```
nopowers/
  README.md                          install per platform + usage
  .claude-plugin/plugin.json
  .claude-plugin/marketplace.json    self-hosted marketplace (repo = its own marketplace)
  .codex-plugin/plugin.json
  .agents/plugins/marketplace.json   Codex self-hosted marketplace
  .cursor-plugin/plugin.json
  hooks/
    guard.js                         one script: guard-bash + guard-files; reads platform payload on stdin
    rules.js                         rule tables (patterns, paths), kept separate so they're easy to edit
    session-start.js                 prints the entry skill for platforms that inject via hook
    claude.json  codex.json  cursor.json   per-platform hook wiring → guard.js / session-start.js
  kiro/
    install.js                       copies skills, steering, hooks, agent config into .kiro/ (or ~/.kiro/ with --global)
    steering/nopowers.md             inclusion: always — points the agent at the entry skill
  skills/
    using-nopowers/                  entry skill (router)
      SKILL.md
      references/claude.md codex.md cursor.md kiro.md   action → tool mapping
    breakdown/SKILL.md
    tdd/SKILL.md
    frontend-testing/SKILL.md
    backend-testing/SKILL.md
    qa-verify/SKILL.md
    code-review/SKILL.md
  workflows/
    task-flow.md
  tests/
    guard.test.js                    node:test table tests for every guard rule
```

Seven skills (superpowers ships ~14). Each skill aims for under ~150 lines.

## 6. Workflow engine

### 6.1 Entry skill: `using-nopowers`

Loaded every session (§8). Short. It tells the agent:
1. For a coding task (change code, fix a bug, bump a version), read `workflows/*.md` frontmatter and pick the workflow whose `description` matches. Today there is only `task-flow`, so it is always picked.
2. For questions, explanations or reading code: answer directly, no workflow.
3. Run the workflow's steps in order, applying the category's skips, stopping only at the workflow's checkpoints.
4. Read `references/<platform>.md` for the platform's tool names.

### 6.2 Workflow file format

Markdown with YAML frontmatter. Frontmatter is the machine-readable part; the body holds per-step instructions in plain prose and names the skill each step uses.

```yaml
---
name: task-flow
description: Default workflow for any coding task: feature, bug fix, version bump.
steps: [task, breakdown, implement, verify, review]
checkpoints: [after-breakdown, end]
review:
  max_rounds: 3
categories:
  feature:
    default: true          # used when breakdown can't classify
    skip: []
  bugfix:
    skip: [plan]
  version-bump:
    skip: [tdd, e2e]
    verify: build-tests-changelog   # build + existing tests + version/changelog consistency
---
## task
...
## breakdown  (skill: breakdown)
...
```

Skip tokens: `plan` (no written plan; breakdown still lists the fix as one subtask), `tdd` (implement without test-first), `e2e` (verify runs no e2e/evidence capture). Adding a category = adding an entry here plus a line in the breakdown skill's category guide.

### 6.3 Run folder

Each run writes to `docs/nopowers/<YYYY-MM-DD>-<slug>/` in the target project:

```
breakdown.md        category, subtasks, dependency graph, planned test cases
review-1.md …       one per review round
report.md           final report incl. test-case table
evidence/           screenshots, JSON request/response captures, command output
```

Subagents get the run-folder path as input and write their outputs there; the folder is how steps pass state to each other.

## 7. Steps

```
TASK → BREAKDOWN ──⏸ checkpoint──▶ IMPLEMENT → VERIFY → REVIEW ──pass──▶ ⏸ final report
                                      ▲                    │
                                      └── fail (≤3 rounds) ┘   round 3 fails → stop, ask user
```

### 7.1 TASK (main agent)
Restate the task; ask a question only if breakdown can't proceed without the answer. Create the run folder. Record the base commit, create branch `nopowers/<slug>` from the current HEAD.

**Git rules for a run (owner's decision):**
- Work on branch `nopowers/<slug>`; never push (the user pushes).
- The main agent commits: one commit per subtask once its tests are green (done serially after each parallel group finishes, to avoid index-lock collisions), and one commit per fix round.
- Commit only files the run touched (subtask files + run folder). If the tree was dirty at start, say so at checkpoint 1 and leave those pre-existing changes uncommitted.
- Commit `breakdown.md`, `review-N.md`, `report.md`; screenshots and JSON under `evidence/` are gitignored (the run adds `docs/nopowers/*/evidence/` to `.gitignore` if missing).

### 7.2 BREAKDOWN (subagent, skill `breakdown`)
- **Categorize**: feature / bugfix / version-bump. Can't tell → feature. **version-bump means the project's own release version + changelog only**; dependency upgrades ("bump next to 15") are **feature**.
- **feature**: plan subtasks. Each subtask: goal, files it touches, `surface` (frontend | backend | both | none), `depends_on`, test cases it must satisfy (ID, case, expected).
- **bugfix**: reproduce/locate root cause, describe the fix as one subtask (or a few), and the failing test that reproduces the bug. No plan document.
- **version-bump**: list version/changelog files to change and the verify commands.
- Mark which subtasks can run in parallel: no `depends_on` between them and no shared files.
- Write `breakdown.md`.

**⏸ Checkpoint 1**: show category, subtasks, parallel groups, planned test cases. Wait for OK or corrections.

### 7.3 IMPLEMENT (one subagent per subtask, skill `tdd`)
- Independent subtasks are dispatched **in parallel**; dependent ones wait.
- Per subtask: write a failing test → run it, confirm it fails **for the right reason** → write code → test passes → refactor with tests green.
- `version-bump` skips test-first: edit, then run the build.
- Implementers write unit/integration tests only; e2e belongs to VERIFY.
- **Isolation (shared working tree, no worktrees):** parallel subtasks must touch disjoint files; each implementer runs only its own test files (targeted runs), never the full suite or a full build; dependency installs happen before parallel dispatch (planned in breakdown, run once by the main agent). The full suite and build run in VERIFY.
- **The diff:** TASK records the base commit (`git rev-parse HEAD`) in the run folder; REVIEW diffs the working tree against it.

**What "a good test" means** (core of the `tdd` skill):
- Tests behavior through the public interface, not implementation details or private methods.
- Named for the behavior (`returns 404 when order does not exist`), one reason to fail.
- Arrange / act / assert; real assertions on outputs and side effects, never just "doesn't throw".
- Don't mock the unit under test; mock only boundaries (network, clock, external services). NestJS: `Test.createTestingModule` with real providers where cheap, overrides only at boundaries.
- Cover the edge cases and error paths listed in the breakdown, not just the happy path.
- Deterministic: no real time, randomness, or ordering dependence.
- No snapshot-only tests for logic.
- Must be seen failing before the code exists; a test that never failed proves nothing.

### 7.4 VERIFY (QA subagents, skill `qa-verify`, separate from implementers)
QA agents don't share context with implementers. They test against the breakdown's planned test cases, not against the code.

- **surface frontend/both** → skill `frontend-testing`; **backend/both** → skill `backend-testing`. Frontend and backend QA run **in parallel**.
- Always: run the full existing test suite + build.
- `version-bump`: build + existing tests only; evidence = command output.
- Any failure → treated like a review failure (back to IMPLEMENT with the failing case), counts toward the round cap.

**Test environment (owner's decision):** QA uses the project's own test setup — `docker-compose` files, `.env.test`, seed scripts, existing e2e config, `package.json` scripts. The agent never reads `.env*` itself (guarded), but the test runner may load them at runtime. If a case can't run because the environment is missing (no DB, no seed user, backend not startable), the case is marked **BLOCKED** with the reason. BLOCKED is never reported as pass, doesn't trigger the fix loop (it's not a code failure), and is shown prominently at checkpoint 2; a run with BLOCKED cases is reported as "partially verified".

**frontend-testing**
- Writes Playwright e2e tests into the project (they stay as regression tests). If Playwright isn't set up, adds `@playwright/test` as a dev dependency and a config with `webServer` starting the Next.js app.
- Two Playwright projects; every case runs on both:

  | Project | Viewport | User agent |
  |---|---|---|
  | mobile | 390×844 | Playwright device `iPhone 14` |
  | desktop | 1440×900 | Playwright device `Desktop Chrome` |

- Screenshot per case per project: `evidence/<case-id>-<mobile|desktop>.png`.
- Viewport and user agent are **read from the running browser** (`page.viewportSize()`, `navigator.userAgent`) and written to the evidence JSON, never copied from config.

**backend-testing**
- NestJS e2e with supertest in `test/*.e2e-spec.ts` (Nest's default setup), app booted in-process via `Test.createTestingModule`.
- Each case saves `evidence/<case-id>.json`: request (method, URL, headers with `authorization`/`cookie`/secrets redacted, body) and response (status, headers, body).

**Test-case table** (in `report.md` and printed in chat, copy-ready markdown):

```
| ID | Case | Steps | Expected | Actual | Viewport | User agent | Status | Evidence |
```
Frontend cases get one row per project (mobile and desktop). Backend rows leave Viewport / User agent empty.

### 7.5 REVIEW (fresh subagent, skill `code-review`)
- Inputs: the diff, `breakdown.md`, the QA report, the project's `CLAUDE.md`/`AGENTS.md`.
- Checks: correctness vs the breakdown, test quality (do tests actually test behavior — §7.3 list), security (secrets, injection, authz), NestJS/Next.js conventions, project rules.
- Output `review-N.md`: **pass** or **fail**, findings tagged `blocking` or `nit`. Only `blocking` findings fail the round.
- Fail → blocking findings become fix subtasks → IMPLEMENT → VERIFY → REVIEW. Max 3 rounds (from workflow frontmatter); round 3 failing → stop and ask the user.
- Nits are listed in the final report, not fixed automatically.

**⏸ Checkpoint 2 (end)**: show `report.md` — category, what changed, test-case table, evidence links, review result and rounds used, nits. Wait for the user.

## 8. Platform layer

### 8.1 Capability matrix

Cells were checked against official docs on 2026-12-01; full evidence, payload examples and the remaining `unverified` items are in `docs/platforms.md`. The README lists whatever turns out unsupported.

| | Claude Code | Codex | Cursor | Kiro |
|---|---|---|---|---|
| Install from git, no public marketplace | `/plugin marketplace add <repo>` with repo's own `marketplace.json` | `codex plugin marketplace add <repo>` with `.agents/plugins/marketplace.json`, then `/plugins` to install | Customize > From GitHub Repository (needs `.cursor-plugin/marketplace.json`), or admin team marketplace (Teams/Enterprise), or local copy to `~/.cursor/plugins/local/`; no CLI command | `kiro/install.js` (no plugin installer found) |
| Load entry skill every session | `SessionStart` hook | `SessionStart` hook; plugins can ship `hooks/hooks.json` but the user must trust it in `/hooks` (CLI plugin-hook loading unverified end to end); else skill auto-discovery | `sessionStart` hook (as superpowers does) | steering file `inclusion: always` |
| Skills format | Agent Skills | Agent Skills | Agent Skills | Agent Skills (`.kiro/skills/`) |
| Subagents | yes (`Agent` tool) | on by default in current releases (`[agents] enabled = true`); only when asked explicitly (`spawn_agent`) | yes (Task tool; `.cursor/agents/`) | custom agents in `.kiro/agents/` (`invoke_sub_agent`) |
| Block shell command | `PreToolUse` deny | `PreToolUse` deny / exit 2 | `beforeShellExecution` deny | `preToolUse` exit 2 |
| Ask before shell command | `ask` | **not supported** (`ask` is parsed, then the call proceeds) → block | `ask` on `beforeShellExecution` (not enforced on `preToolUse`) | **not supported** → block |
| Block file edit | `PreToolUse` on Edit/Write | `PreToolUse` on `apply_patch` (matcher aliases `Edit`/`Write`); patch text must be parsed for paths | `preToolUse` matcher `Write` deny | `PreToolUse` exit 2, matcher `write` |
| Block file read | `PreToolUse` on Read | **not supported** (no read tool; only `cat`-style reads via the shell guard) | `beforeReadFile` deny | `PreToolUse` exit 2, matcher `read` |
| Hooks apply inside subagents | yes | unverified (docs silent) | unverified (docs silent) | **no** (hook triggers are isolated per sub-agent; permissions are shared) → also set `permissions.rules` (CLI v3 / IDE 1.x) and `toolsSettings` (`deniedCommands`, `deniedPaths`; CLI 2.x only, v3 ignores it) in the Kiro agent config |
| Extra user step | — | trust hooks in `/hooks` (re-trust after any hook edit) | — | re-run install to update |

### 8.2 Bootstrap
`hooks/session-start.js` prints `skills/using-nopowers/SKILL.md` + the platform's reference file, wrapped so the agent treats it as instructions. Kiro gets the same content via the always-included steering file.

### 8.3 Tool mapping
`skills/using-nopowers/references/<platform>.md` maps actions → tools: dispatch subagent (and parallel dispatch), ask the user / wait at checkpoint, track todos, run shell, read/edit files. Each file states the subagent fallback ("no subagents → do the step yourself, in order").

## 9. Guards

One script, `hooks/guard.js`. Each platform's hook config calls it with a platform flag; it normalizes the payload (tool name, command, file path), checks `rules.js`, and replies in the platform's format (JSON decision or exit code 2 + stderr). Decision `ask` degrades to `block` on platforms without ask (Codex, Kiro), with the message: *"This command needs the user's confirmation. Ask the user to run it themselves."*

### 9.1 guard-bash

The command is split on `&&`, `||`, `;`, `|`, and newlines; leading `sudo`, `env VAR=…`, and `bash -c "…"`/`sh -c` wrappers are unwrapped before matching.

**Block**
- `rm` with recursive+force flags (any order/combination: `-rf`, `-fr`, `-r -f`, `--recursive --force`) targeting `/`, `/*`, `~`, `~/`, `$HOME`, `${HOME}`.
- `git push` to `main` or `master`: explicit refspec (`main`, `HEAD:main`, `+main`, `refs/heads/main`), or no refspec while the current branch is `main`/`master`. Covers plain and force pushes (`-f`, `--force`, `--force-with-lease`).
- `DROP DATABASE`, `DROP SCHEMA` (case-insensitive, anywhere in the command, e.g. via `psql -c`, `mysql -e`, `prisma db execute`); `schema:drop` (TypeORM CLI or `npm/pnpm/yarn run schema:drop`).
- Reading `.env*` (except `.env.example`) via `cat`, `less`, `more`, `head`, `tail`, `grep`, `rg`, `awk`, `sed`, `source`, `.`, `cp`, `xxd`, `od`, `strings`, or input redirection `< .env`.

**Ask first** (block on Codex/Kiro)
- `kubectl delete`, `helm uninstall`, `git reset --hard`
- Node/NestJS additions: `prisma migrate reset`, `prisma db push --force-reset`, `migration:revert` (TypeORM), `npm publish` / `pnpm publish` / `yarn publish`.

### 9.2 guard-files

Applies to the platform's edit/write tools (and read tool for `.env*`). Paths are normalized relative to the project root.

**Block edits**
- Lockfiles: `package-lock.json`, `npm-shrinkwrap.json`, `yarn.lock`, `pnpm-lock.yaml`, `bun.lock`, `bun.lockb`. (Package managers run via shell may still update them — that's intended.)
- Build output: `dist/`, `.next/`, `build/`, `coverage/`, `node_modules/` — files git does not track (tracked source in such a folder, e.g. `src/coverage/coverage.service.ts`, is allowed; outside git, all are blocked).
- Existing migrations: files under `migrations/`, `src/migrations/`, `src/database/migrations/`, `prisma/migrations/` that are **present at the merge-base** of `HEAD` with the default branch (`origin/HEAD`, else `main`, else `master`). Creating new migration files, and editing ones created earlier in the same run (even committed, since the workflow commits each subtask), is allowed. No resolvable base → files tracked by git (`git ls-files`). Outside a git repo, any existing file in those folders is blocked.
- `.env`, `.env.*` except `.env.example`.

- `.nopowers/guards.json` at any depth (so the agent can't loosen its own guards). The project root is the git top level, else the nearest ancestor holding `.nopowers/`, else the hook's cwd.

**Block reads**
- `.env`, `.env.*` except `.env.example`.

### 9.2a Per-project overrides (owner's decision)

Every rule has a stable id (e.g. `bash.rm-root`, `bash.push-main`, `bash.drop-db`, `bash.read-env`, `bash.ask.kubectl-delete`, `files.lockfile`, `files.build-output`, `files.migration`, `files.env`). A project may add `.nopowers/guards.json`:

```json
{
  "disable": ["bash.push-main"],
  "protect": ["src/generated/**"],
  "ask": ["bash.drop-db"]
}
```

- `disable`: turn rules off by id. `ask`: downgrade a block rule to ask-first (still block on Codex/Kiro). `protect`: extra glob paths to block edits on.
- Missing file → rules apply as shipped. Unknown ids → warning on stderr, ignored.
- The file is edited by humans only (guarded above).
- Kiro: `install.js` reads the project's `guards.json` when generating the agent's `permissions.rules` (v3) and `toolsSettings` (2.x); re-run install after changing it.

### 9.3 Testing the guards
`tests/guard.test.js` (Node's built-in `node:test`, no deps): a table of commands/paths → expected decision per platform, including tricky forms (`sudo rm -fr ~`, `git push origin HEAD:main`, `bash -c "cat .env"`, `cat .env.example` → allow).

## 10. Install (README content)

Repo URL is a placeholder (`<repo-url>`) until the owner sets it.

- **Claude Code**: `/plugin marketplace add <repo-url>` → `/plugin install nopowers@nopowers`. Update: `/plugin marketplace update nopowers`.
- **Codex**: `codex plugin marketplace add <repo-url>` → install from `/plugins` → trust the hooks in `/hooks`. Subagents are on by default (`[agents] enabled = true`; set it only if disabled).
- **Cursor**: Customize > From GitHub Repository `<repo-url>`; or admin team marketplace import; or `git clone <repo-url> ~/.cursor/plugins/local/nopowers` + reload window. No copy-in installer (no documented CLI command).
- **Kiro**: `git clone <repo-url>` → `node nopowers/kiro/install.js` (workspace `.kiro/`) or `--global` (`~/.kiro/`). Update: `git pull` + re-run.
- Each section ends with a "what's enforced on this platform" note pulled from §8.1.

## 11. Decided by the owner
- Approach A.
- Steps: task → breakdown → implement (test first) → verify (QA + evidence) → code review → fix loop on failure.
- Categories: bug fix skips planning; version bump skips TDD and e2e.
- Stops only after breakdown and at the end.
- Frontend evidence includes screen size and user agent; every frontend case runs on mobile and desktop; a dedicated frontend testing skill.
- Backend stack: Node.js/NestJS.
- Guard rules in §9 (owner's list; Node/NestJS additions proposed by Claude, see below).
- Installable by others from the repo, no public marketplace, README with install instructions.
- E2E environment: use the project's own test setup; missing environment → case BLOCKED, never faked.
- Git: branch `nopowers/<slug>`, commit per subtask and per fix round; commit reports, gitignore screenshot/JSON evidence.
- Guards can be loosened per project via `.nopowers/guards.json`.
- Version bump = release version + changelog only; dependency upgrades are features.

## 12. Claude's calls (owner may override)
- Name `nopowers` (from the folder name).
- Review loop cap of 3 rounds; only `blocking` findings fail a round; nits reported, not auto-fixed.
- Unclassifiable task → feature.
- Bug fix still writes a failing reproduction test first.
- Version-bump verify = build + existing tests + changelog/version consistency.
- Run folder `docs/nopowers/<date>-<slug>/` (replaces the earlier `docs/evidence/…` suggestion so breakdown, reviews and evidence sit together).
- Viewports 390×844 (iPhone 14 UA) and 1440×900 (Desktop Chrome UA); Next.js assumed for frontend.
- Backend evidence via NestJS supertest e2e with secrets redacted.
- Guard additions: `master` treated like `main`; ask-first for `prisma migrate reset`, `prisma db push --force-reset`, `migration:revert`, `npm publish`; block reading `.env*` through the file-read tool; lockfile guard applies to hand edits only.
- No custom agent definitions shipped (except Kiro's, for `permissions.rules` and `toolsSettings`); steps dispatch general subagents with the step's skill name + run folder.
- Guard script in Node, zero dependencies.
- Parallel implementers share one working tree (disjoint files, targeted test runs, installs before dispatch); review diffs against the base commit recorded at TASK.
- Existing-migration guard means "present at the merge-base with the default branch", so migrations created (and committed) in the same run stay editable.
- Git details: the main agent does all commits serially; only run-touched files are committed; a dirty starting tree is flagged at checkpoint 1.
- BLOCKED cases don't trigger the fix loop; such a run is reported "partially verified".
- `guards.json` format (`disable` / `ask` / `protect`), rule ids, and protecting `guards.json` itself from agent edits.
- Monorepo or single repo: QA finds the frontend/backend packages from `package.json` workspaces and scripts; Playwright is installed in the frontend package.

## 13. Left to the builder
- Exact manifest fields per platform, verified against current official docs; the §8.1 cells are filled from `docs/platforms.md`; items still marked unverified there are marked so in the README.
- Exact wording of each skill, within the size budget.
- Hook payload parsing per platform.
- Whether Cursor needs the copy-in script.
