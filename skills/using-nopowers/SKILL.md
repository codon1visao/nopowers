---
name: using-nopowers
description: Entry skill for nopowers. Routes every coding task (feature, bug fix, version bump) into a workflow from the Workflows folder. Questions and explanations get a direct answer.
---

# Using nopowers

nopowers runs coding tasks through a workflow: a Markdown file whose frontmatter lists the steps and whose body says what each step does. The bootstrap gave you two lines:

- `Plugin root:` the nopowers install folder.
- `Workflows folder:` where the workflow files live.

If those lines are missing, use the `workflows/` folder next to the `skills/` folder that holds this skill.

## Route the request

- **Coding task** (add or change behavior, fix a bug, bump the release version, upgrade a dependency): run a workflow.
- **Question, explanation, reading or reviewing code, planning talk**: answer directly. No workflow, no run folder, no branch.
- **The user says to skip the workflow** or asks for a one-line change they spelled out: make the change directly.

When unsure: if the task ends with changed files in the repo, it is a coding task.

## Commands

A message that starts with `/task`, `/fix-issue`, `/bump-version` or `/code-review` (or the same word without the slash, on platforms without command files, when the rest of the message reads as a task to do, not a question about something: "Task 3 is failing, why?" → answer directly) is a coding task. Run `task-flow` with the category preset:

- `/task <task ID> <description>` → `feature`
- `/fix-issue <task ID> <description>` → `bugfix`
- `/bump-version [patch|minor|major|<x.y.z>]` → `version-bump`
- `/code-review [task ID | run folder]` → run only `task-flow`'s optional `review` step on an existing run (its section says how; no run → standalone review of the branch)

Task ID (`/task`, `/fix-issue`): the first argument, if it contains a digit (`ABC-12`, `#123`, `4521`). Branch and run-folder names use the ID with only letters, digits and `-` kept (`#123` → `123`); the commit prefix, `task.md` and the report keep the ID as typed (`#123: fix login`). No digit → no ID: the whole text is the description and the run goes on without one.

`/bump-version` takes a bump level or an exact version, never a task ID. No argument → breakdown proposes a version.

A plain request to change the project's own release version is `/bump-version` too, with the level or version it names:

- "Build release app with version increases" → no level (breakdown proposes one)
- "Update version to 2.4.0" → `2.4.0`
- "Bump the patch version" → `patch`
- "Prepare release 1.3.0 and update the changelog" → `1.3.0`
- "Cut a new minor release" → `minor`

Not a version bump: upgrading a dependency ("upgrade next to 15") is `feature`.

The `task` step records all of this in `task.md`.

## Pick the workflow

1. List the `*.md` files in the Workflows folder.
2. Read each file's frontmatter and pick the one whose `description` matches the task. Today only `task-flow` exists; it covers features, bug fixes and version bumps.
3. Read the whole workflow file before you start.

## Run it

- Run the `steps` from the frontmatter in order. Each `## <step>` section says what to do, which skill it uses and which run-folder files it reads and writes.
- To use a skill, read its `SKILL.md` (the platform reference says where skills live). When a step dispatches a subagent, pass the skill's path and the run-folder path; the subagent reads them itself.
- The breakdown step sets the category. Apply that category's `skip` list and overrides from the frontmatter for the rest of the run.
- Steps in the frontmatter's `optional` list run only when the user asks for them.
- A `Profile: <name>` line in the bootstrap selects that entry of the frontmatter's `profiles`; apply its `skip` list for the whole run. No line → the `default` profile.
- Stop only at the workflow's `checkpoints`. At a checkpoint, show what the workflow says to show, then ask the user and wait. Between checkpoints keep going without asking for approval.
- Outside a checkpoint, ask a question only when you cannot continue without the answer.
- The user's instructions and the project's `CLAUDE.md` / `AGENTS.md` override the workflow.
- Keep every reply concise and clear: result first, tables over prose, no narration of steps. Subagent reports stay a few lines.

## Platform tools

Skills and workflows name actions: dispatch a subagent, dispatch in parallel, ask the user and wait, track todos, run a shell command, read or edit a file. The file `references/<platform>.md` in this skill's folder maps each action to your platform's tools; the bootstrap already includes yours. If your tool list disagrees with it, trust your tool list. If you cannot dispatch subagents, do each subagent's job yourself, one at a time, in order.

## Guards

nopowers hooks block some dangerous commands and protected files (push to main, `rm -rf` on home or root, reading `.env*`, editing lockfiles by hand). A block is final: do not retry it another way (other shell, other tool, a script). Tell the user what was blocked and what they can run themselves.
