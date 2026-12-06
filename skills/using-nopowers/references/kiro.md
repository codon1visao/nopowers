# Kiro tools

| Action | Tool |
|---|---|
| Dispatch a subagent | `invoke_sub_agent` (alias `use_subagent`). The prompt holds the skill path, the run-folder path, the subagent's scope and the run rules. |
| Smaller model (implementers only) | If the sub-agent invocation accepts a model, pick a faster one; otherwise use the default. |
| Dispatch in parallel | Several sub-agent invocations at once; Kiro runs them in parallel. |
| Ask the user and wait | Write the question or checkpoint summary as your reply and end your turn. |
| Track todos | `todo_list` if your tool list has it; otherwise keep a short checklist in your replies. |
| Run a shell command | `shell` (CLI 2.x: `execute_bash`). |
| Read files | `read` (CLI 2.x: `fs_read`). |
| Edit files | `write` (CLI 2.x: `fs_write`). |
| Use a skill | Read `.kiro/skills/<name>/SKILL.md` (workspace) or `~/.kiro/skills/<name>/SKILL.md` (global install). |

Your agent can dispatch only if its `tools` include `subagent` (or `*`). Sub-agents see the workspace, steering and permissions, but not your conversation, so give them everything they need in the prompt.

Guard hooks do not run inside Kiro sub-agents (the permission rules still do). Put the run rules in every dispatch: never push, never read `.env*` files, do not commit.

At a checkpoint, ask the user in plain text and end your turn; their next message is the answer.

No subagents → do the step yourself, in order.
