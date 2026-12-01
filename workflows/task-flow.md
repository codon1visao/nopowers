---
name: task-flow
description: "Default workflow for any coding task: feature, bug fix, version bump."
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

# task-flow

```
task → breakdown ──⏸ after-breakdown──▶ implement → verify → review ──pass──▶ ⏸ end (report)
                                          ▲                      │
                                          └── fail: fix round ───┘  round 3 fails → stop, ask the user
```

**Run folder.** Every step reads and writes `docs/nopowers/<YYYY-MM-DD>-<slug>/` in the target project. It is how steps pass state: `task.md`, `breakdown.md`, `qa-<surface>-<N>.md`, `review-<N>.md`, `report.md`, and `evidence/` (screenshots, JSON captures, command output).

**Dispatching.** Give every subagent: the path of its skill's `SKILL.md`, the run-folder path, its scope (subtask ID, surface or round), and the run rules: never push, never read `.env*` files, do not commit (the main agent commits). Subagents write their outputs to the run folder and report back briefly. If you cannot dispatch subagents, do each job yourself, one at a time.

**Categories.** Breakdown picks one; it applies to every later step. A command (`/task`, `/fix-issue`, `/bump-version`) presets it as `Preset category` in `task.md`, and breakdown keeps it.
- `feature` (default when unsure; also dependency upgrades): nothing skipped.
- `bugfix` skips `plan`: no plan document; breakdown still lists the fix as one subtask (or a few), with a failing test that reproduces the bug.
- `version-bump` (the project's own release version + changelog only) skips `tdd` and `e2e`, and verify is `build-tests-changelog`.

## task

No skill; the main agent does this step.

1. Restate the task in one or two sentences. Ask a question only if breakdown cannot proceed without the answer.
2. Pick a short kebab-case `<slug>` from the description, without the ID, and create the run folder. With a task ID it is `docs/nopowers/<YYYY-MM-DD>-<id>-<slug>/`.
3. Record in `task.md`: the task as restated (plus any answers), the `Task ID` (as typed), `Preset category` when a command gave them, and `Version` (bump level or exact version) whenever the task states one, the base commit (`git rev-parse HEAD`), the branch name, and the output of `git status --porcelain`.
4. Create the branch `nopowers/<slug>` (`nopowers/<id>-<slug>` with a task ID) from the current HEAD.
5. If `.gitignore` lacks `docs/nopowers/*/evidence/`, add it.

**Git rules for the run:**
- Work on the run branch; never push. The user pushes.
- With a task ID, every run commit message starts with `<id>: `, the ID as typed (`ABC-12: add login form`, `#123: fix login`); branch and folder use the cleaned ID.
- Only the main agent commits, serially, after each parallel group finishes (avoids index-lock collisions): one commit per subtask once its tests are green, and one commit per fix round.
- Planned installs: commit the dependency manifest and lockfile changes on their own, before the first subtask commit.
- When verify passes, commit the files QA wrote (e2e tests, test config, dependency manifests) in one commit; they stay as regression tests.
- Stage files by path: only files the run touched (subtask and QA files, install manifests, `.gitignore`, run-folder files). Never stage everything.
- If the tree was dirty at the start, say so at the after-breakdown checkpoint and leave those pre-existing changes uncommitted. If a subtask must touch a dirty file, ask at that checkpoint.
- Commit `task.md`, `breakdown.md`, `qa-*.md`, `review-<N>.md` and `report.md` with the commit that follows them. Files under `evidence/` stay gitignored.
- Not a git repo: skip branch and commits, and say so at the checkpoint.

## breakdown

Skill: `breakdown`. One subagent. Reads `task.md`; writes `breakdown.md`.

It sets the category, lists subtasks (goal, files, `surface`, `depends_on`, planned test cases with ID, case, expected), parallel groups (no dependency between them, no shared files), and any dependency installs.

**⏸ Checkpoint after-breakdown.** Show the task ID (if any) and the branch name, the category, subtasks, parallel groups, planned test cases, and the dirty-tree note if any. Ask the user and wait. Apply corrections to `breakdown.md`, then continue once they say OK. This is the last stop until the end.

## implement

Skill: `tdd`. One subagent per subtask. Reads `breakdown.md` (and in a fix round, the failing cases or blocking findings); writes code and unit/integration tests.

1. Run the planned dependency installs yourself, once, before any dispatch, and commit them (see git rules).
2. Dispatch each parallel group's subtasks in parallel; a subtask waits until everything in its `depends_on` is done.
3. Isolation: parallel subtasks touch disjoint files in one shared working tree; each implementer runs only its own test files (targeted runs), never the full suite or a full build. E2E tests belong to verify.
4. After a group returns, check each report says its tests are green, then commit: one commit per subtask, message naming the subtask.
   Not green (`red` or `stopped`) → if it needs a file another subtask owns or a package, fix that (reassign the file, or install the package and commit it) and re-dispatch that subtask once; otherwise stop and ask the user, showing the report. Never commit a red subtask.
5. `tdd` skipped (version-bump): edit the version and changelog files directly (no subagent needed), run the build, commit once.

**Fix round:** the failing cases or blocking findings become fix subtasks, dispatched the same way. When a failure only shows end to end, a fix implementer may run (never edit) the failing QA test, filtered to that case, as its red and green (`tdd` section 6). Commit once for the whole fix round.

## verify

Skills: `qa-verify`, plus `frontend-testing` or `backend-testing`. QA subagents never share context with implementers; they test against the planned test cases in `breakdown.md`, not against the code. Round `<N>` starts at 1.

1. Dispatch in parallel one QA subagent per surface present in `breakdown.md`: frontend → `qa-verify` + `frontend-testing`; backend → `qa-verify` + `backend-testing` (`both` gets both). Each writes `qa-<surface>-<N>.md` (test-case table rows) and its files under `evidence/`.
2. After they return, run the full existing test suite and the build once (follow `qa-verify`); save the output under `evidence/` and write the results, with the unit-only (surface `none`) cases, to `qa-none-<N>.md`.
3. `e2e` skipped (version-bump, `verify: build-tests-changelog`): no QA subagents; run the build and existing tests, and check that the version and changelog agree (follow `qa-verify`). Evidence = command output; results go to `qa-none-<N>.md`.
4. A case the environment cannot run (no DB, no seed user, app not startable) is BLOCKED with the reason. BLOCKED is never reported as pass and is not a code failure: it does not start a fix round.
5. Any failed case, test or build → round `<N>` failed: go back to implement with the failing cases as a fix round (see the round limit under review). Otherwise commit the files QA wrote, then go to review.

## review

Skill: `code-review`. One fresh subagent per round. Reads the diff against the base commit in `task.md` (`git diff <base commit>`), `breakdown.md`, `qa-*-<N>.md` and the project's `CLAUDE.md` / `AGENTS.md`; writes `review-<N>.md`.

- Verdict is pass or fail; each finding is tagged `blocking` or `nit`. Only `blocking` findings fail the round.
- Fail → the blocking findings become a fix round: implement → verify → review, with `<N>` + 1.
- Limit: `review.max_rounds` (max_rounds: 3) counts verify and review failures alike. If round 3 fails, stop: show the open failures or findings, ask the user how to proceed and wait.
- Nits are listed in the report, never fixed automatically.

**Final report.** On pass, write `report.md`: task ID (if any), category, what changed (commits), the test-case table built from the final round's `qa-*-<N>.md` as `qa-verify` describes (frontend rows per viewport, BLOCKED cases first, every planned case listed), evidence links, review verdict and rounds used, nits. A run with BLOCKED cases is "partially verified". Then build the evidence bundle as `qa-verify` describes (gitignored, never committed). Commit the run folder.

**⏸ Checkpoint end.** Print the summary (with the task ID, if any) and the test-case table in chat (copy-ready markdown), link `report.md`, name the `-evidence.zip` path and say to attach its files to the Jira ticket and paste `jira-comment.txt`. Ask the user and wait.
