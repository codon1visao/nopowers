# Slash commands: /task, /fix-issue, /bump-version

Short design for a small change. Approved in chat on 2026-12-01.

## Intent

Shortcuts into `task-flow` that fix the category up front and carry the user's task ID (a ticket key like `ABC-12`) into the branch, run folder, commits and report, so a run can be traced back to its ticket.

## Commands

| Command | Category | Arguments |
|---|---|---|
| `/task <taskId> <desc>` | `feature` | task ID, description |
| `/fix-issue <taskId> <desc>` | `bugfix` | task ID, description |
| `/bump-version [patch\|minor\|major\|<x.y.z>]` | `version-bump` | optional level or exact version |

## Behavior

- **Task ID** is the first argument when it contains a digit (`ABC-12`, `#123`, `4521`). Otherwise there is no ID and the whole text is the description; the run goes on without one. For names, keep only letters, digits and `-` (`#123` → `123`).
- With an ID: branch `nopowers/<id>-<slug>`, run folder `docs/nopowers/<date>-<id>-<slug>/`, every run commit message starts with `<id>: `, and `task.md`, `report.md` and the end summary show the ID.
- **Preset category:** `task.md` records it; breakdown keeps it. If the task clearly doesn't fit (a `/task` that is really a bug), breakdown says so under `## Questions` for the after-breakdown checkpoint and does not switch on its own.
- **/bump-version:** a level is applied to the current version; an exact version is used as is. With no argument, breakdown proposes one from the changelog and semver at the checkpoint (today's behavior).
- Typing the same thing without the slash (`task ABC-12 add login`) at the start of a message does the same, for platforms with no command files.

## Approaches

1. **Chosen: rules in the entry skill, thin command files.** `using-nopowers` gets a short Commands section (loaded every session on every platform). `commands/*.md` exist for Claude Code and Cursor and only point at those rules. One source of truth; works on Codex and Kiro by typed text.
2. Three new skills (`task`, `fix-issue`, `bump-version`). Rejected: generic names collide with user skills (the Kiro installer aborts on a same-named folder), and they repeat the workflow.
3. Command files only. Rejected: Codex and Kiro get nothing.

## Platforms

- **Claude Code:** `commands/` at the plugin root is picked up automatically; commands may appear namespaced (`/nopowers:task`).
- **Cursor:** manifest gets `"commands": "./commands/"` (documented component, not run live).
- **Codex, Kiro:** no command files; type the command text (with or without `/`, depending on whether the CLI passes unknown slash text through). README says so.

## Left to the builder

Exact wording; keeping the entry skill inside the bootstrap size limit; tests in the existing `tests/content.test.js` / `tests/manifests.test.js` style.
