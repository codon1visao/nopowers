# Cursor tools

| Action | Tool |
|---|---|
| Dispatch a subagent | The Task tool with a general-purpose subagent. The prompt holds the skill path, the run-folder path, the subagent's scope and the run rules. |
| Smaller model (implementers only) | If the Task tool accepts a model, pick a faster one; otherwise use the default (`inherit`). |
| Dispatch in parallel | Several Task calls in one message. |
| Ask the user and wait | Write the question or checkpoint summary as your reply and end your turn. |
| Track todos | `todo_write`. |
| Run a shell command | `run_terminal_cmd`. |
| Read / edit files | `read_file`; `edit_file` or `search_replace` for changes; `grep` and `file_search` to search. |
| Use a skill | Read `<Plugin root>/skills/<name>/SKILL.md`. |

Cursor does not document its tool names and they change between versions: trust your tool list over this table.

Guard hooks may not run inside Cursor subagents. Put the run rules in every dispatch: never push, never read `.env*` files, do not commit.

At a checkpoint, ask the user in plain text and end your turn; their next message is the answer.

No subagents → do the step yourself, in order.
