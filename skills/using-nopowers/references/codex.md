# Codex tools

| Action | Tool |
|---|---|
| Dispatch a subagent | `spawn_agent` with `fork_turns: "none"` (clean context). The message holds the skill path, the run-folder path, the subagent's scope and the run rules. |
| Smaller model (implementers only) | If `spawn_agent` accepts a `model`, pass a smaller one (a mini model); otherwise the subagent inherits the session model. |
| Dispatch in parallel | Several `spawn_agent` calls, then `wait_agent` until all have reported. Wait in long stretches (`timeout_ms` 300000 or more), not short polls. |
| Ask the user and wait | Write the question or checkpoint summary as your reply and end your turn. |
| Track todos | `update_plan`. |
| Run a shell command | The shell tool (`exec_command` or `shell`, depending on version). |
| Read files | No read tool: use the shell (`sed -n`, `cat`, `rg`). |
| Edit files | `apply_patch`. |
| Use a skill | Read `<Plugin root>/skills/<name>/SKILL.md` with the shell. |

Codex dispatches subagents only when instructions ask for it. A workflow step that says "dispatch a subagent" is that request: do it. Subagents are on by default; if `spawn_agent` is missing, tell the user it needs `[agents] enabled = true` in their Codex config (do not edit it yourself) and carry on without subagents.

Guard hooks may not run inside Codex subagents. Put the run rules in every dispatch: never push, never read `.env*` files, do not commit.

At a checkpoint, ask the user in plain text and end your turn; their next message is the answer.

No subagents → do the step yourself, in order.
