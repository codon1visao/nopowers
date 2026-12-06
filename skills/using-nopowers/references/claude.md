# Claude Code tools

| Action | Tool |
|---|---|
| Dispatch a subagent | `Agent` with `subagent_type: "general-purpose"`. The prompt holds the skill path, the run-folder path, the subagent's scope and the run rules. |
| Smaller model (implementers only) | `Agent` with `model: "sonnet"`; `"haiku"` only for a trivial, mechanical subtask. Omit `model` to use the session model. |
| Dispatch in parallel | Several `Agent` calls in one message. Each returns its final report to you. |
| Ask the user and wait | Write the question or checkpoint summary as your reply and end your turn. `AskUserQuestion` suits a short multiple-choice question. |
| Track todos | `TodoWrite` (newer versions: `TaskCreate` / `TaskUpdate`). |
| Run a shell command | `Bash`. |
| Read / edit files | `Read`; `Edit` for changes, `Write` for new files; `Grep` and `Glob` to search. |
| Use a skill | The `Skill` tool with `nopowers:<name>`, or `Read` `<Plugin root>/skills/<name>/SKILL.md`. |

Subagents are always available on Claude Code, and the guard hooks also run inside them. A subagent's report reaches only you: relay what matters, since the user does not see it.

At a checkpoint, ask the user in plain text and end your turn; their next message is the answer.

No subagents → do the step yourself, in order.
