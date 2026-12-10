---
name: task-flow
description: "Default workflow for any coding task: feature, bug fix, version bump."
steps: [task, breakdown, implement, verify, review]
checkpoints: [after-breakdown, end]
optional: [review]         # runs only when the user asks (task message or /code-review)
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
    verify: build-tests-changelog   # build + lint + unit tests + version/changelog consistency
profiles:
  full:
    default: true
    skip: []
  lite:                    # Kiro installer default; no e2e, no evidence
    skip: [e2e, evidence]
---

# task-flow

```
task → breakdown ──⏸ confirm test cases──▶ implement (TDD, unit) → verify (checks, then e2e) ──pass──▶ ⏸ end (report + Jira comment)
                                              ▲                              │    └─ review requested → review ──pass──▶ ⏸ end
                                              └──────── fail: fix round ─────┴──────────────────────────┘  round 3 fails → stop, ask
```

Two kinds of tests, never mixed:
- **Test cases** (`TC-<n>`, planned in breakdown, confirmed by the user) are the Definition of Done. Verify proves them end to end on the real surface.
- **Unit tests** are the implementer's TDD tool. They prove code, not the task, and need no `TC` ID.

**Run folder** `docs/nopowers/<YYYY-MM-DD>-<slug>/`: `task.md`, `breakdown.md`, `checks-<N>.md`, `qa-<surface>-<N>.md`, `review-<N>.md`, `report.md`, `evidence/`. Steps pass state only through these files. The run folder stays local: never staged or committed.

**Dispatching.** Give each subagent its skill's `SKILL.md` path, the run-folder path, its scope (subtask, surface or round), the profile when it is not `full`, and the run rules: never push, never read `.env*`, do not commit. Subagents write to the run folder. No subagents → do each job yourself, in order.

**Reports save tokens.** A subagent's reply is one status line in its skill's format plus one line per problem (FAIL, BLOCKED, blocking finding, question); never the plan, files read or passing items. Details stay in the run-folder file; the main agent opens it only when it needs one.

**Lean mode.** One subtask with ≤3 files → implement it yourself, no implementer subagent. QA and review always stay separate subagents (independence).

**Models.** Only implementer (coding subtask) subagents may run on a smaller, faster model; the platform reference says how to pick one. Breakdown, QA, review and the main agent keep the session model: they plan, judge and prove. An implementer on the smaller model that reports `red` (or `stopped` for any reason other than a missing file or package) is re-dispatched once on the session model. The user's or project's model choice wins.

**Replies.** Every message to the user is short: result first, tables over prose, no step-by-step narration.

**Profiles.** The bootstrap's `Profile:` line picks one; no line → `full`. Apply its `skip` list together with the category's.
- `full`: everything below.
- `lite` (cheap plans): skips `e2e` and `evidence`. Test cases are still planned and confirmed, but each is proven by a unit or integration test named `TC-<n> ...` that the implementer writes; checks report them. No QA subagents, no screenshots, no `evidence/`, `report.md`, Jira comment or zip. Switch back by setting the profile to `full`.

**Categories.** Breakdown picks one; a command presets it as `Preset category` in `task.md`.
- `feature` (default; also dependency upgrades): nothing skipped.
- `bugfix` skips `plan`; the first test case reproduces the bug.
- `version-bump` skips `tdd` and `e2e`; verify is `build-tests-changelog`.

## task

Main agent, no skill.

1. Restate the task in one sentence. Ask only if breakdown cannot proceed without the answer.
2. Pick a kebab-case `<slug>` without the ID. Run folder: `docs/nopowers/<YYYY-MM-DD>-<slug>/`, or `docs/nopowers/<YYYY-MM-DD>-<id>-<slug>/` with a task ID.
3. Write `task.md`: the task, `Task ID` (as typed), `Preset category`, `Version` whenever the task states one, base commit (`git rev-parse HEAD`), branch, `git status --porcelain`.
4. Create branch `nopowers/<slug>` (`nopowers/<id>-<slug>` with a task ID).
5. Keep the run folder out of git without touching the codebase: add `docs/nopowers/` to the local exclude file (`git rev-parse --git-path info/exclude`) if missing. Never add it to `.gitignore`.

**Git rules:**
- Never push; the user pushes. Not a git repo → skip branch and commits, say so at the checkpoint.
- With a task ID every commit message starts with `<id>: ` (as typed); branch and folder use the cleaned ID.
- Only the main agent commits, by path, never everything: Planned installs first (manifest + lockfile), one commit per subtask once green, one per fix round, one for the files QA wrote. Never commit a red subtask.
- A dirty tree at the start: report it at the checkpoint and leave those changes uncommitted.

## breakdown

Skill: `breakdown`. One subagent. Reads `task.md`; writes `breakdown.md`: category, subtasks, parallel groups, installs, commands (test, lint, build) and the test cases.

**⏸ Checkpoint after-breakdown.** Show, in this order:
1. The task ID (if any) and the branch name, category, dirty-tree note.
2. Subtasks and parallel groups (one line each).
3. **Test cases (Definition of Done)** as a copy-ready table `| ID | Surface | Case | Steps | Expected |`, with the e2e tool per surface.
4. Questions from `breakdown.md`.

Ask: "Confirm the test cases (add, remove, edit) and the plan." Apply edits to `breakdown.md`, then run to the end without stopping.

## implement

Skill: `tdd`. One subagent per subtask (or yourself in lean mode). Writes code and unit tests.

1. Run planned installs once, commit them.
2. Dispatch each parallel group in parallel; a subtask waits for its `depends_on`.
3. Implementers run only their own unit tests and lint their own files; never the full suite or the build.
4. Commit each subtask whose report says `green`. `red`/`stopped` → fix the cause (reassign a file, install a package) or escalate to the session model (see Models), and re-dispatch once; still not green → stop and ask with the report.
5. version-bump: edit version and changelog directly, commit once.

**Fix round:** failing checks, failing cases or blocking findings become fix subtasks, dispatched the same way; one commit for the round.

## verify

Skills: `qa-verify`, plus `frontend-testing`, `backend-testing` or the platform note in `qa-verify`. Round `<N>` starts at 1.

1. **Checks** (main agent, `qa-verify` "Checks"): build, lint, full unit suite. Write `checks-<N>.md`. Any failure → fix round now; no e2e on a red build.
2. **E2E** (skipped for version-bump and the `lite` profile): dispatch in parallel one QA subagent per surface in the test cases. QA never shares context with implementers and tests the confirmed cases, not the code. Each writes `qa-<surface>-<N>.md` and evidence.
3. BLOCKED (environment cannot run the case) is never a pass and never starts a fix round.
4. Any FAIL → fix round. All pass/BLOCKED → commit the files QA wrote, then review if it was requested, otherwise the final report.

## review

**Optional.** Runs only when the user asks: in the task message ("… and review it"), at a checkpoint, or later with `/code-review`. Not requested → skip it; the report says "Code review: not run (request with `/code-review`)".

Skill: `code-review`. One fresh subagent per round. Reads `git diff <base commit>`, `breakdown.md`, this round's `checks-<N>.md` / `qa-*-<N>.md`, project `CLAUDE.md` / `AGENTS.md`; writes `review-<N>.md`.

- Findings are `blocking` or `nit`; any `blocking` → fail → fix round, `<N>` + 1.
- `max_rounds: 3` counts every failed round of the run, verify and review alike. Round 3 fails → stop, show the open items, ask.
- Nits go in the report, never auto-fixed.

**`/code-review` after the run.** Use the run folder for the current branch (or the task ID / folder given). Review round `<N>` = the last verify round; on fail, fix rounds run implement → verify → review as above; on pass, rebuild the final report and show the end checkpoint again. No run for this branch → standalone review: create `docs/nopowers/<YYYY-MM-DD>-review-<branch>/` with a `task.md` whose base commit is the merge-base with the default branch, run one review round, report the findings and fix nothing unless the user asks.

**Final report** (after verify passes, or after review passes when it ran; skipped by `evidence`, so not in `lite`). Build `report.md`, `evidence/jira-comment.txt` and the evidence bundle as `qa-verify` describes. Any BLOCKED row → "partially verified".

**⏸ Checkpoint end.** In chat, at most about 10 lines: the status line; `PASS n · FAIL n · BLOCKED n`; the checks line; the review line (or "not run, request with `/code-review`"); only the non-PASS rows; the paths of `report.md`, `jira-comment.txt` and the `-evidence.zip`; and "attach the zip's files to the ticket, paste `jira-comment.txt` as a comment". The full table stays in the files. `lite`: status line, the checks table from `checks-<N>.md` (its `TC` rows included), the review line; no paths or zip. Ask and wait.
