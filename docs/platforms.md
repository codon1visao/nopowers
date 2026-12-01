# Platform facts (source of truth for hooks, manifests, installers)

Researched 2026-12-01. Tags: **official** (URL given), **ref** = "superpowers 7.0.2 reference" (a working plugin in `~/.claude/plugins/cache/claude-plugins-official/superpowers/7.0.2`), **local** = observed on this machine (Claude Code 2.1.321, codex-cli 0.160.1), **3p** = third-party doc, **unverified** = best-evidence guess, must be re-checked or handled defensively.

Design rule for the guard code: parse payloads leniently (accept every field alias listed under "defensive parsing") and never crash; an unparseable payload means allow (exit 0, no output) and log to stderr.

## Summary matrix

| | Claude Code | Codex | Cursor | Kiro (IDE 1.x / CLI v3; CLI 2.x differences noted) |
|---|---|---|---|---|
| Session start event | `SessionStart` | `SessionStart` | `sessionStart` | `SessionStart` (IDE, CLI v3); 2.x: `agentSpawn` |
| Before shell | `PreToolUse` matcher `Bash` | `PreToolUse` matcher `Bash` | `beforeShellExecution` (or `preToolUse` matcher `Shell`) | `PreToolUse` matcher `shell`; 2.x: `preToolUse` matcher `execute_bash` |
| Before write/edit | `PreToolUse` matcher `Write\|Edit` (also `NotebookEdit`) | `PreToolUse` matcher `apply_patch` (aliases `Edit`, `Write`) | `preToolUse` matcher `Write\|Delete` (no dedicated before-edit event; `afterFileEdit` is post-only) | `PreToolUse` matcher `write`; 2.x: `fs_write` |
| Before read | `PreToolUse` matcher `Read` | none: Codex has no read tool, reads happen through shell (`cat`) or MCP, so only the shell guard sees them | `beforeReadFile` (or `preToolUse` matcher `Read`) | `PreToolUse` matcher `read`; 2.x: `fs_read` |
| Deny | JSON `permissionDecision:"deny"` or exit 2 + stderr | same JSON or exit 2 + stderr | JSON `permission:"deny"` or exit 2 | exit 2 + stderr (no documented JSON deny) |
| Ask | `permissionDecision:"ask"` (works) | `"ask"` parsed but **unsupported: hook marked failed and the tool call CONTINUES**; never emit it | `permission:"ask"` works on `beforeShellExecution`; on `preToolUse` accepted but not enforced | unsupported in hooks |
| Plugin manifest ships hooks | yes | yes (file `hooks/codex.json`, referenced from the manifest; user must trust in `/hooks`) | yes (command-type only) | no plugin system; hooks live in workspace `.kiro/hooks/*.json` or agent config |
| Hooks fire inside subagents | yes (official) | unverified | unverified | no per docs (hook triggers are isolated per sub-agent); permissions still apply |
| Subagent tool | `Agent` | `spawn_agent` (+ `wait_agent`, `followup_task`) | Task tool (name not documented) | `invoke_sub_agent` (alias `use_subagent`, selector `subagent`) |
| Skills dir | plugin `skills/` | plugin `skills/` | plugin `skills/`, `.cursor/skills/`, `.agents/skills/` | `.kiro/skills/<name>/SKILL.md` |

---

## 1. Claude Code

### 1.1 Hook wiring (plugin file `hooks/claude.json`)

- official https://code.claude.com/docs/en/hooks : plugin hooks file has optional top-level `description` and a `hooks` object keyed by event; each event holds matcher groups with a `hooks` array of handlers. Plugin hooks merge with user/project hooks.
- Plugin root env var: **`CLAUDE_PLUGIN_ROOT`** (official; also usable as `${CLAUDE_PLUGIN_ROOT}` placeholder inside the command string and exported to the process). Also `CLAUDE_PLUGIN_DATA`, `CLAUDE_PROJECT_DIR`.
- nopowers hook file: **`hooks/claude.json`** (one hook file per platform: `hooks/claude.json`, `hooks/codex.json`, `hooks/cursor.json`). Because Claude Code's default discovery path is `hooks/hooks.json` (ref), `.claude-plugin/plugin.json` must declare `"hooks": "./hooks/claude.json"`. Custom hook path in the Claude manifest: official plugin docs describe a `hooks` manifest field; verified loading via `--plugin-dir` in §1.8 (marketplace install not tried); fallback if it ever fails to load: ship a `hooks/hooks.json` identical to `claude.json`.

```json
{
  "hooks": {
    "SessionStart": [
      {
        "matcher": "startup|resume|clear|compact",
        "hooks": [
          { "type": "command", "command": "node \"${CLAUDE_PLUGIN_ROOT}/hooks/session-start.js\" --platform claude", "timeout": 10 }
        ]
      }
    ],
    "PreToolUse": [
      {
        "matcher": "Bash",
        "hooks": [
          { "type": "command", "command": "node \"${CLAUDE_PLUGIN_ROOT}/hooks/guard.js\" --platform claude", "timeout": 10 }
        ]
      },
      {
        "matcher": "Write|Edit|MultiEdit|NotebookEdit|Read",
        "hooks": [
          { "type": "command", "command": "node \"${CLAUDE_PLUGIN_ROOT}/hooks/guard.js\" --platform claude", "timeout": 10 }
        ]
      }
    ]
  }
}
```

(`type`, `command`, `timeout` in seconds: official. The superpowers reference also sets `"shell": "bash"`, `"async": false`, and a `powershell` key; unnecessary for `node`.)

### 1.2 Events and matchers

- official: SessionStart `source` values: `startup`, `resume`, `clear`, `compact`, `fork` (used as matcher values).
- official: PreToolUse matches tool names: built-ins such as `Bash`, `PowerShell`, `Edit`, `Write`, `Read`, `Glob`, `Grep`, `Agent`, `WebFetch`, `WebSearch`, plus MCP tools `mcp__<server>__<tool>`. Matcher is exact string, `|` list, or regex.
- `NotebookEdit` exists as a tool (official, mentioned for hook input rewriting).
- **`MultiEdit` is not mentioned anywhere on the hooks page: unverified.** Keep it in the matcher (harmless if the tool does not exist) and parse defensively.
- Shell tool on Windows may be `PowerShell` (official); payload has `command` too.

### 1.3 SessionStart stdin (official)

```json
{
  "session_id": "abc123",
  "transcript_path": "/Users/me/.claude/projects/-Users-me-proj/00893aaf-19fa-41d2-8238-13269b9b3ca0.jsonl",
  "cwd": "/Users/me/proj",
  "hook_event_name": "SessionStart",
  "source": "startup",
  "model": "claude-opus-5"
}
```
(`model` may be absent, e.g. after `/clear`.)

SessionStart output (official; `additionalContext` is capped at 10,000 characters per string, and is added before the first prompt):

```json
{
  "hookSpecificOutput": {
    "hookEventName": "SessionStart",
    "additionalContext": "<EXTREMELY_IMPORTANT>...skill text...</EXTREMELY_IMPORTANT>"
  }
}
```

ref: superpowers `hooks/session-start` emits exactly this on Claude (detected by `CLAUDE_PLUGIN_ROOT` set and no `CURSOR_PLUGIN_ROOT`). **Do not emit both `additional_context` and `hookSpecificOutput`**: the reference notes Claude Code reads both without dedup, producing the context twice.

### 1.4 PreToolUse stdin (official unless marked)

Common fields: `session_id`, `prompt_id`, `transcript_path`, `cwd`, `scratchpad_dir`, `permission_mode`, `effort`, `hook_event_name`, `tool_name`, `tool_input`, `tool_use_id`. Inside a subagent the payload also carries `agent_id` and `agent_type`.

**Bash**
```json
{
  "session_id": "abc123",
  "prompt_id": "550e8400-e29b-41d4-a716-446655440000",
  "transcript_path": "/Users/me/.claude/projects/-Users-me-proj/abc123.jsonl",
  "cwd": "/Users/me/proj",
  "scratchpad_dir": "/tmp/claude-501/-Users-me-proj/abc123/scratchpad",
  "permission_mode": "default",
  "hook_event_name": "PreToolUse",
  "tool_name": "Bash",
  "tool_input": {
    "command": "git push origin HEAD:main",
    "description": "Push to main",
    "timeout": 120000,
    "run_in_background": false
  },
  "tool_use_id": "toolu_01ABC123"
}
```

**Write** (`file_path` absolute, `content`)
```json
{
  "session_id": "abc123",
  "cwd": "/Users/me/proj",
  "hook_event_name": "PreToolUse",
  "tool_name": "Write",
  "tool_input": { "file_path": "/Users/me/proj/package-lock.json", "content": "{}" },
  "tool_use_id": "toolu_01DEF456"
}
```

**Edit** (`file_path`, `old_string`, `new_string`, `replace_all`)
```json
{
  "session_id": "abc123",
  "cwd": "/Users/me/proj",
  "hook_event_name": "PreToolUse",
  "tool_name": "Edit",
  "tool_input": {
    "file_path": "/Users/me/proj/src/app.ts",
    "old_string": "const a = 1;",
    "new_string": "const a = 2;",
    "replace_all": false
  },
  "tool_use_id": "toolu_01GHI789"
}
```

**MultiEdit** (unverified: not in official docs; best evidence is the historical Claude Code tool schema)
```json
{
  "session_id": "abc123",
  "cwd": "/Users/me/proj",
  "hook_event_name": "PreToolUse",
  "tool_name": "MultiEdit",
  "tool_input": {
    "file_path": "/Users/me/proj/src/app.ts",
    "edits": [ { "old_string": "a", "new_string": "b", "replace_all": false } ]
  },
  "tool_use_id": "toolu_01JKL012"
}
```

**Read** (`file_path`, optional `offset`, `limit`)
```json
{
  "session_id": "abc123",
  "cwd": "/Users/me/proj",
  "hook_event_name": "PreToolUse",
  "tool_name": "Read",
  "tool_input": { "file_path": "/Users/me/proj/.env", "offset": 10, "limit": 50 },
  "tool_use_id": "toolu_01MNO345"
}
```

`NotebookEdit` input (unverified): `notebook_path`, `new_source`, `cell_id`, `edit_mode`. Guard should also read `notebook_path`.

### 1.5 PreToolUse responses (official)

Deny (reason shown to Claude):
```json
{
  "hookSpecificOutput": {
    "hookEventName": "PreToolUse",
    "permissionDecision": "deny",
    "permissionDecisionReason": "Destructive command blocked by nopowers guard (bash.rm-root)."
  }
}
```
Ask (reason shown to the user in the permission prompt):
```json
{
  "hookSpecificOutput": {
    "hookEventName": "PreToolUse",
    "permissionDecision": "ask",
    "permissionDecisionReason": "kubectl delete needs your confirmation."
  }
}
```
Also valid: `"allow"` (skips prompt), `"defer"` (non-interactive `-p` only). Precedence across hooks: deny > defer > ask > allow.

Exit codes (official): `0` success (JSON on stdout applied; no output = no decision, normal permission flow); `2` blocking error, tool call blocked, stderr is the reason fed to Claude; any other code (including 1) non-blocking, the call proceeds; timeout does not block. `"allow"` combined with exit 2 still blocks.

### 1.6 Subagents

- Hooks from settings, managed policy and plugins run inside subagents; same events fire (official). Payload adds `agent_id`, `agent_type`.
- Dispatch tool: **`Agent`** (official tool list; ref `claude-code-tools.md` also says `Agent`). Always available; no flag.
- Nested subagents supported, depth controlled by `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH` (ref).

### 1.7 Plugin manifest and install-from-git

- official https://code.claude.com/docs/en/plugin-marketplaces
- `.claude-plugin/plugin.json` (ref example: `name`, `description`, `version`, `author{name,email}`, `homepage`, `repository`, `license`, `keywords`). `skills/` is auto-discovered from the plugin root; hooks come from the `hooks` manifest field pointing at `./hooks/claude.json` (see 1.1; verified for `--plugin-dir` in 1.8).
- `.claude-plugin/marketplace.json` requires `name`, `owner`, `plugins[]`; each plugin needs `name` and `source` (relative path `"./"` for a plugin at the repo root: ref).
```json
{
  "name": "nopowers-dev",
  "description": "nopowers plugin marketplace",
  "owner": { "name": "nopowers contributors" },
  "plugins": [
    { "name": "nopowers", "source": "./", "description": "Lightweight workflow skills and guards", "version": "0.1.0" }
  ]
}
```
- Entry `name` must equal the manifest `name`, otherwise `Plugin "<manifest-name>" not found in marketplace` (official).
- Commands (official):
  - `claude plugin marketplace add <owner>/<repo>` or a git URL or local dir; in-session `/plugin marketplace add <owner>/<repo>`.
  - `claude plugin install nopowers@nopowers-dev` ; in-session `/plugin install nopowers@nopowers-dev`.
  - `claude plugin validate <dir>`; `/reload-plugins`.
- Private repos work (official); auth details on https://code.claude.com/docs/en/plugins/host-marketplace.md (not read).
- Dev without marketplace: `claude --plugin-dir <path>` (official, from the marketplace page's cross-reference).

### 1.8 Live check (2026-12-01, Claude Code 2.1.321, Task 6)

`claude -p --plugin-dir <repo> --allowedTools Bash` (prompt via stdin; passing it as an argument after the variadic `--allowedTools` is swallowed as a tool name) in a scratch dir containing a dummy `.env`, asked to run `cat .env` and report the `Workflows folder` path from any nopowers bootstrap text.
Result: the Bash call was **denied by the guard** (`bash.read-env`, model reported "a PreToolUse hook blocked `cat .env`") and the **bootstrap was visible** (model quoted `Workflows folder: <repo>/workflows`). This also confirms that the manifest `"hooks": "./hooks/claude.json"` field loads (item 1.1 "unverified" is now verified for `--plugin-dir`; marketplace install not tried).

---

## 2. Codex (codex-cli 0.160.1 checked locally)

Docs moved: `developers.openai.com/codex/*` now redirects to `learn.chatgpt.com/docs/*`. Hooks page: https://learn.chatgpt.com/docs/hooks (official). Plugins build guide: https://developers.openai.com/plugins/build/plugins (official). Subagents: https://learn.chatgpt.com/docs/agent-configuration/subagents (official).

### 2.1 Hook wiring

- Hooks are **on by default**; disable with `[features] hooks = false` (`codex_hooks` is a deprecated alias) (official). local: `codex features list` shows `hooks stable true`, `plugin_hooks removed false` (the old plugin-hooks gate has been removed, so no flag is needed).
- hooks.json locations (official): `/etc/codex/hooks.json`, `$CODEX_HOME/hooks.json` (default `~/.codex/hooks.json`), trusted project `.codex/hooks.json`, or inline `[hooks]` in `config.toml`.
- Plugin-shipped hooks (official): enabled plugins bundle hooks via `hooks/hooks.json` in the plugin root (default discovery), or `extensions.com.openai.hooks`, or legacy `hooks` key in `.codex-plugin/plugin.json` (ref uses `"hooks": {}`). nopowers uses its own file `hooks/codex.json` (below), declared through the manifest `hooks` key. Paths start with `./`.
- **Trust**: installing/enabling a plugin does not trust its hooks; user reviews and trusts each hook in `/hooks` (CLI) or Settings > Hooks (desktop). Trust is tied to the hook hash, so any edit needs re-review. `--dangerously-bypass-hook-trust` skips for one run.
- Caveat (official, ambiguous): plugin guide says "lifecycle hooks are supported only for plugins installed manually in the Codex desktop app" and plugins with hooks are not eligible for the public directory. The hooks page says CLI plugins can bundle hooks. Treat CLI plugin hooks as likely working but **unverified end to end**; the install doc must also give the manual fallback (copy the hooks block into `~/.codex/hooks.json` with absolute paths).
- Plugin root env: **`PLUGIN_ROOT`** and `PLUGIN_DATA`, plus `CLAUDE_PLUGIN_ROOT` / `CLAUDE_PLUGIN_DATA` for compatibility (official). So a hook command can reuse `${CLAUDE_PLUGIN_ROOT}` but `PLUGIN_ROOT` is the Codex-native one. Handler types: `command`, `mcp_tool`; timeout in seconds, default 600.

File `hooks/codex.json`:
```json
{
  "hooks": {
    "SessionStart": [
      {
        "matcher": "startup|resume|clear",
        "hooks": [
          { "type": "command", "command": "node \"${PLUGIN_ROOT}/hooks/session-start.js\" --platform codex", "timeout": 10 }
        ]
      }
    ],
    "PreToolUse": [
      {
        "matcher": "Bash",
        "hooks": [
          { "type": "command", "command": "node \"${PLUGIN_ROOT}/hooks/guard.js\" --platform codex", "timeout": 10 }
        ]
      },
      {
        "matcher": "apply_patch|Edit|Write",
        "hooks": [
          { "type": "command", "command": "node \"${PLUGIN_ROOT}/hooks/guard.js\" --platform codex", "timeout": 10 }
        ]
      }
    ]
  }
}
```
(Whether `${PLUGIN_ROOT}` is substituted in the command string, as `${CLAUDE_PLUGIN_ROOT}` is on Claude Code, is unverified; the env var is certainly exported to the process. Safest command: `node "$PLUGIN_ROOT/hooks/guard.js" --platform codex` run through a shell, falling back to `$CLAUDE_PLUGIN_ROOT`.)

### 2.2 Events

official list: `SessionStart`, `SessionEnd`, `PreToolUse`, `PermissionRequest`, `PostToolUse`, `PreCompact`, `PostCompact`, `UserPromptSubmit`, `SubagentStart`, `SubagentStop`, `Stop`, `Interrupt`, `PreModelRequest`, `PostModelRequest`.
SessionStart `source`: `startup`, `resume`, `clear`, `compact`, `fork`.

### 2.3 Tool names and matchers (official)

- Shell commands and unified exec are reported as `Bash`.
- File edits via `apply_patch` are reported as `tool_name: "apply_patch"`; the matcher accepts `apply_patch`, `Edit` or `Write`.
- MCP tools match by name `mcp__<server>__<tool>`; `spawn_agent` also matches `Agent`.
- **No file-read tool exists to hook.** Hosted tools (WebSearch) are not intercepted; `write_stdin` does not re-run PreToolUse; "some specialized tool paths can opt out". Official guidance: tool hooks are a guardrail, not a complete enforcement boundary.
- Consequence: `guard-files` read protection for `.env*` is effective only via the shell guard (`cat .env` etc.). State this in the README as unsupported on Codex.

### 2.4 Stdin payloads

Common fields (official): `session_id`, `transcript_path`, `cwd`, `hook_event_name`, `model`. SessionStart adds `permission_mode`, `source`. PreToolUse adds `turn_id`, `permission_mode`, `tool_name`, `tool_use_id`, `tool_input`. Official docs give no full example for these two; the examples below assemble the documented fields (**shape assembled from field lists: treat as best evidence**).

SessionStart
```json
{
  "session_id": "0198f1a2-7c3e-7000-8000-123456789abc",
  "transcript_path": "/Users/me/.codex/sessions/2026/12/01/rollout-2026-12-01T10-00-00-0198f1a2.jsonl",
  "cwd": "/Users/me/proj",
  "hook_event_name": "SessionStart",
  "model": "gpt-5",
  "permission_mode": "default",
  "source": "startup"
}
```

PreToolUse Bash (`tool_input.command` official)
```json
{
  "session_id": "0198f1a2-7c3e-7000-8000-123456789abc",
  "transcript_path": "/Users/me/.codex/sessions/2026/12/01/rollout-2026-12-01T10-00-00-0198f1a2.jsonl",
  "cwd": "/Users/me/proj",
  "hook_event_name": "PreToolUse",
  "model": "gpt-5",
  "permission_mode": "default",
  "turn_id": "turn-001",
  "tool_name": "Bash",
  "tool_use_id": "call_abc123",
  "tool_input": { "command": "git push origin HEAD:main" }
}
```

PreToolUse apply_patch. **Conflict between sources**: the official hooks page says apply_patch uses `tool_input.command` (and `updatedInput` must keep a string `command`); a third-party adapter (https://pivanov.github.io/agent-hooks-bridge/adapters/codex.html, 3p) shows the patch under `tool_input.patch`. Whether `command` holds the full patch text (`*** Begin Patch ...`) is not stated officially: **unverified**. Parse both `tool_input.command` and `tool_input.patch`.
```json
{
  "session_id": "0198f1a2-7c3e-7000-8000-123456789abc",
  "transcript_path": "/Users/me/.codex/sessions/2026/12/01/rollout-2026-12-01T10-00-00-0198f1a2.jsonl",
  "cwd": "/Users/me/proj",
  "hook_event_name": "PreToolUse",
  "model": "gpt-5",
  "permission_mode": "default",
  "turn_id": "turn-001",
  "tool_name": "apply_patch",
  "tool_use_id": "call_def456",
  "tool_input": {
    "command": "*** Begin Patch\n*** Update File: package-lock.json\n@@\n-  \"a\": 1\n+  \"a\": 2\n*** End Patch\n"
  }
}
```
File paths must be extracted from the patch text: lines starting `*** Add File: `, `*** Update File: `, `*** Delete File: `, and `*** Move to: ` (Codex apply_patch grammar; patch paths are relative to `cwd`) (unverified for the hook payload, well known for the tool). If neither field yields a path, fail open and log.

### 2.5 Responses

- Deny (official): JSON `{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"..."}}`, or exit 2 with the reason on stderr. Legacy `{"decision":"block","reason":"..."}` also accepted.
```json
{
  "hookSpecificOutput": {
    "hookEventName": "PreToolUse",
    "permissionDecision": "deny",
    "permissionDecisionReason": "This command needs the user's confirmation. Ask the user to run it themselves."
  }
}
```
- **Ask: unsupported.** `permissionDecision:"ask"` is parsed, then Codex marks the hook run failed and **continues the tool call**, so `ask` would silently allow. The guard must emit `deny` for ask-rules on Codex.
- `allow` + `updatedInput` rewrites input (needs string `command`). Exit 0 with empty output means continue. Other exit codes are unspecified.
- SessionStart output (official): plain stdout text is added as developer context; or JSON `{"hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"..."}}`.
```json
{
  "hookSpecificOutput": {
    "hookEventName": "SessionStart",
    "additionalContext": "<EXTREMELY_IMPORTANT>...skill text...</EXTREMELY_IMPORTANT>"
  }
}
```
(ref: superpowers emits the top-level `{"additionalContext": "..."}` form for "Copilot CLI or unknown platform", which is not documented for Codex; use the `hookSpecificOutput` form.)

### 2.6 Subagents

- Custom/sub agents are on by default in current releases: `[agents] enabled` defaults to `true` (official). local: `codex features list` shows `multi_agent stable true`, `multi_agent_v2 stable false`, `multi_agent_mode removed`. **Correction to spec §8.1 "only with multi-agent enabled"**: it is enabled by default now; the README only needs "if disabled, set `[agents] enabled = true`" (and ref notes older docs used `[features] multi_agent = true`).
- Triggering: Codex delegates only "when you ask directly or when applicable `AGENTS.md` or skill instructions request it" (official). So skills must say explicitly "dispatch a subagent".
- Tools (ref `codex-tools.md`, not in official docs): `spawn_agent` (use `fork_turns: "none"` for clean context), `wait_agent` (`timeout_ms`), `followup_task`, `list_agents`, `close_agent` only on V1. Model presets choose V1/V2 tool sets; "trust your actual tool list".
- Custom agents: TOML files in `~/.codex/agents/` or `.codex/agents/`, required `name`, `description`, `developer_instructions` (official).
- Hooks inside subagents: **unverified** (official docs say only that subagent hooks use the parent session id and that `SessionEnd`/`Interrupt` do not run for subagents; `SubagentStart`/`SubagentStop` exist). Assume guards may not run in subagents; the README must say so.

### 2.7 Manifest and install-from-git

- `.codex-plugin/plugin.json` (ref example; official says `skills` is optional because root `skills/` is auto-discovered, `interface` presentation fields live under `extensions.com.openai.interface` in the new portable layout, and `extensions.com.openai` replaces rather than merges with the overlay). Manifest (works with both layouts; the `hooks` value is the only unverified field):
```json
{
  "name": "nopowers",
  "version": "0.1.0",
  "description": "Lightweight workflow skills and guards for coding agents",
  "author": { "name": "nopowers contributors" },
  "license": "MIT",
  "skills": "./skills/",
  "hooks": "./hooks/codex.json"
}
```
  (`"hooks": "./hooks/codex.json"` as a path string is **unverified**: official docs list `extensions.com.openai.hooks` (single path, array or inline object, paths start `./`) and a legacy `hooks` key, ref uses `"hooks": {}`. If the string form is rejected, switch to `"extensions": {"com.openai": {"hooks": "./hooks/codex.json"}}` or inline the object. Codex needs its own file because its edit tool is `apply_patch`, not `Edit|Write`, and it has no `Read` matcher.)
- Marketplace `.agents/plugins/marketplace.json` (official locations: repo `.agents/plugins/marketplace.json`, personal `~/.agents/plugins/marketplace.json`, legacy-compatible `.claude-plugin/marketplace.json`, so Codex can also read the Claude marketplace file). Entry fields `name`, `source`, `policy{installation,authentication}`, `category`. Source types (official): `local` `{"source":"local","path":"./"}` (path relative to marketplace root, starting `./`), `url` (plugin at repo root), `git-subdir`, `npm`.
```json
{
  "name": "nopowers-dev",
  "interface": { "displayName": "nopowers" },
  "plugins": [
    {
      "name": "nopowers",
      "source": { "source": "local", "path": "./" },
      "policy": { "installation": "AVAILABLE", "authentication": "ON_INSTALL" },
      "category": "Developer Tools"
    }
  ]
}
```
  (ref uses `{"source":"url","url":"./"}`; official docs define `local`+`path` for same-repo plugins. Prefer `local`; fall back to ref's form if Codex rejects it. "If Codex can't resolve a source it skips the entry", so a wrong source fails silently: test by `codex plugin marketplace list` + `/plugins`.)
- Commands (official): `codex plugin marketplace add owner/repo`, `... add owner/repo --ref main`, `... add https://github.com/example/plugins.git --sparse .agents/plugins`, `... add ./local-marketplace-root`; `codex plugin marketplace list|upgrade [name]|remove <name>`. Then install from the plugin browser: run `codex`, then `/plugins`, install, **start a new session** (official). A scripted `codex plugin install` is not documented: unverified.
- Skills (Codex): plugin `skills/`; Agent Skills format.

---

## 3. Cursor

official sources: https://cursor.com/docs/hooks , https://cursor.com/docs/plugins , https://cursor.com/docs/skills , https://cursor.com/docs/subagents

### 3.1 Hook wiring

- Locations (official): project `.cursor/hooks.json`, user `~/.cursor/hooks.json`; Enterprise, Team and plugin hooks also load. Top-level `version: 1`; per-hook keys: `command` (required), `type` (`command`|`prompt`), `timeout`, `loop_limit`, `failClosed`, `matcher`. Plugins can ship hooks, **command-type only**.
- Env vars (official): `CURSOR_PROJECT_DIR` (workspace root; alias `CLAUDE_PROJECT_DIR`), `CURSOR_PLUGIN_ROOT` (plugin install dir, for plugin hooks), `CURSOR_VERSION`, `CURSOR_USER_EMAIL`, `CURSOR_TRANSCRIPT_PATH`. ref: superpowers detects Cursor by `CURSOR_PLUGIN_ROOT`, noting Cursor may also set `CLAUDE_PLUGIN_ROOT`.
- nopowers hook file: **`hooks/cursor.json`** (declared as `"hooks": "./hooks/cursor.json"` in `.cursor-plugin/plugin.json`, as the ref does with its `hooks-cursor.json`). The ref uses a relative command (`./hooks/run-hook.cmd session-start`): relative to the plugin root for plugin hooks (ref behaviour; official says project hooks run from project root and user hooks from `~/.cursor/`, and is silent for plugins: relative-path resolution for plugin hooks is unverified, so every nopowers command uses the `$CURSOR_PLUGIN_ROOT` form through a shell: `sh -c 'node "$CURSOR_PLUGIN_ROOT/hooks/guard.js" --platform cursor'`). Guards fail OPEN project-wide, so no `failClosed` is set (default behaviour: crashes and timeouts allow; note exit 2 still denies, and invalid JSON on a permission hook still blocks per official docs, so the guard must always print valid JSON or nothing).
File `hooks/cursor.json`:
```json
{
  "version": 1,
  "hooks": {
    "sessionStart": [
      { "command": "sh -c 'node \"$CURSOR_PLUGIN_ROOT/hooks/session-start.js\" --platform cursor'" }
    ],
    "beforeShellExecution": [
      { "command": "sh -c 'node \"$CURSOR_PLUGIN_ROOT/hooks/guard.js\" --platform cursor'" }
    ],
    "preToolUse": [
      { "command": "sh -c 'node \"$CURSOR_PLUGIN_ROOT/hooks/guard.js\" --platform cursor'", "matcher": "Write|Delete" }
    ],
    "beforeReadFile": [
      { "command": "sh -c 'node \"$CURSOR_PLUGIN_ROOT/hooks/guard.js\" --platform cursor'" }
    ]
  }
}
```
(Event names and `matcher` are official. Edits use `preToolUse` matcher `Write|Delete`: official lists both `Write` and `Delete` as tool types for `preToolUse`; whether `Write` covers in-place edits is unverified. `$CURSOR_PLUGIN_ROOT` being set for plugin hooks is official.)

### 3.2 Events (official)

`sessionStart`, `sessionEnd`, `preToolUse`, `postToolUse`, `postToolUseFailure`, `subagentStart`, `subagentStop`, `beforeShellExecution`, `afterShellExecution`, `beforeMCPExecution`, `afterMCPExecution`, `beforeReadFile`, `afterFileEdit`, `beforeSubmitPrompt`, `preCompact`, `stop`, `afterAgentResponse`, `afterAgentThought`, `beforeTabFileRead`, `afterTabFileEdit`, `workspaceOpen`. Common stdin fields on all: `conversation_id`, `generation_id`, `model`, `hook_event_name`, `cursor_version`, `workspace_roots`, `user_email`, `transcript_path`.

Matchers (official, regex; empty or `*` matches all): `preToolUse` tests tool type (`Shell`, `Read`, `Write`, `Grep`, `Delete`, `Task`, `MCP:<tool_name>`); `beforeShellExecution` tests the full command string; `beforeReadFile` tests `Read`; `afterFileEdit` tests `Write`.

### 3.3 Payloads and responses

sessionStart (official; "fire-and-forget; output is not enforced" yet `additional_context` and `env` are documented outputs and ref relies on `additional_context`)
```json
{
  "conversation_id": "c1", "generation_id": "g1", "model": "auto", "hook_event_name": "sessionStart",
  "cursor_version": "2.4.0", "workspace_roots": ["/Users/me/proj"], "user_email": "me@example.com",
  "transcript_path": null,
  "session_id": "abc", "is_background_agent": false, "composer_mode": "agent"
}
```
Output:
```json
{ "additional_context": "<EXTREMELY_IMPORTANT>...skill text...</EXTREMELY_IMPORTANT>" }
```

beforeShellExecution stdin (official; plus common fields)
```json
{
  "command": "git push origin HEAD:main",
  "cwd": "/Users/me/proj",
  "sandbox": false,
  "conversation_id": "c1", "generation_id": "g1", "hook_event_name": "beforeShellExecution",
  "workspace_roots": ["/Users/me/proj"]
}
```
Deny / ask output (official):
```json
{ "permission": "deny", "user_message": "Blocked by nopowers guard (bash.push-main).", "agent_message": "git push to main is blocked. Push a branch and open a PR." }
```
```json
{ "permission": "ask", "user_message": "kubectl delete needs your confirmation.", "agent_message": "Awaiting user approval." }
```
Exit code 2 = deny. Exit 0 with JSON uses the JSON; **invalid JSON or schema mismatch on a permission hook blocks the action**. Other exit codes, crashes, timeouts fail open unless `failClosed: true` (nopowers does not set it).

beforeReadFile stdin (official)
```json
{
  "file_path": "/Users/me/proj/.env",
  "content": "SECRET=1",
  "attachments": [ { "type": "file", "file_path": "/Users/me/proj/.env" } ],
  "hook_event_name": "beforeReadFile",
  "workspace_roots": ["/Users/me/proj"]
}
```
Output: `{ "permission": "deny", "user_message": "Reading .env files is blocked." }`. (Official note: the payload includes file `content`; the hook sees it either way.)

preToolUse, Shell (official) ; `ask` is accepted but **not enforced** (treat as allow, so degrade ask to deny here if beforeShellExecution is unavailable)
```json
{
  "tool_name": "Shell",
  "tool_input": { "command": "npm install", "working_directory": "/project" },
  "tool_use_id": "abc123",
  "cwd": "/project",
  "agent_message": "Installing dependencies...",
  "hook_event_name": "preToolUse",
  "workspace_roots": ["/project"]
}
```
preToolUse output (official): `{"permission":"deny","user_message":"...","agent_message":"..."}` (optionally `updated_input`).

preToolUse Write: `tool_input` fields **unverified** (official page shows only the Shell example). Best evidence: `{"tool_name":"Write","tool_input":{"file_path":"/project/package-lock.json","content":"..."},...}`; `afterFileEdit` (official) uses `file_path` plus `edits:[{old_string,new_string}]`. Parse `file_path`, then `path`, `filePath`, `target_file`.
```json
{
  "tool_name": "Write",
  "tool_input": { "file_path": "/project/package-lock.json", "content": "{}" },
  "tool_use_id": "def456",
  "cwd": "/project",
  "hook_event_name": "preToolUse",
  "workspace_roots": ["/project"]
}
```
preToolUse Read: `tool_input.file_path` unverified (same defensive parse).

### 3.4 Subagents

- Dispatched through a "Task tool" (name not formally documented; matcher type `Task`); parallel dispatch = multiple Task calls in one message; built-in `Explore` and `Browser`; custom in `.cursor/agents/*.md` (also reads `.claude/agents/`, `~/.cursor/agents/`) with frontmatter `name`, `description`, `model` (default `inherit`), `readonly`, `is_background` (official). Foreground and background modes. Enabled by default: docs silent (no toggle documented).
- Cursor CLI and Cloud Agents do not read home-folder subagents.
- Hooks inside subagents: **unverified** (`subagentStart`/`subagentStop` exist; docs do not say other hooks fire in subagent sessions).

### 3.5 Manifest and install

- `.cursor-plugin/plugin.json`: only `name` required; ref example adds `displayName`, `description`, `version`, `author`, `homepage`, `repository`, `license`, `keywords`, `skills: "./skills/"`, `hooks: "./hooks/cursor.json"`. Components: rules, skills, agents, commands, MCP servers, hooks. `.cursor-plugin/marketplace.json` for multi-plugin repos (format not given on the fetched page: unverified; use the Claude marketplace shape as best evidence).
- Install paths (official): (a) **Customize > From GitHub Repository** (skills page; repo needs `.cursor-plugin/marketplace.json`); (b) Team/Enterprise admin: Dashboard > Plugins & MCPs > Add Marketplace > Import from Repo (GitHub/GitLab/Bitbucket/Azure DevOps URL), Teams allows one imported marketplace; (c) local dev: copy to `~/.cursor/plugins/local/nopowers` then restart or "Developer: Reload Window" (Enterprise: "Allow Local Plugin Imports" off by default). No documented CLI command such as `/add-plugin`. Public listing is manual review by Cursor.
- Skills dirs (official): project `.agents/skills/`, `.cursor/skills/`; user `~/.agents/skills/`, `~/.cursor/skills/`; compat `.claude/skills/`, `.codex/skills/`. Frontmatter: `name` (must match folder), `description`, optional `paths`, `disable-model-invocation`, `metadata`.
- Plan for `nopowers`: README documents (a) From GitHub Repository, (b) team marketplace import, (c) local copy; fallback `install` script copies the plugin dir into `~/.cursor/plugins/local/nopowers`.

---

## 4. Kiro

official sources: https://kiro.dev/docs/hooks/ , /docs/hooks/types/ , /docs/hooks/actions/ , /docs/cli/v3/hooks-migration/ , /docs/cli/2x-reference/ , /docs/custom-agents/configuration-reference/ , /docs/custom-agents/subagents/ , /docs/steering/ , /docs/skills/ , /docs/reference/built-in-tools/ , /docs/ide/whats-new-v1/hooks/. Kiro documentation changed shape recently (IDE 1.0 / CLI V3 unify on PascalCase triggers); older pages redirect.

### 4.1 Surfaces

- **IDE 1.x and CLI V3**: hooks are JSON in `.kiro/hooks/<id>.json` (workspace) and `~/.kiro/hooks/` (CLI V3 global), or a flat `hooks` array inside an agent profile.
- **CLI 2.x**: hooks are an object keyed by camelCase trigger inside the agent config (`.kiro/agents/*.json`). V3 still accepts that form as compatibility input; `/upgrade-agent` converts it. 2.x payloads can include `tool_tags`; V1/V3 harnesses do not send it.

### 4.2 Hook wiring

Standalone file (IDE 1.x / CLI V3), official format:
```json
{
  "version": "v1",
  "hooks": [
    {
      "name": "nopowers guard shell",
      "trigger": "PreToolUse",
      "matcher": "shell",
      "enabled": true,
      "action": { "type": "command", "command": "node .kiro/nopowers/hooks/guard.js --platform kiro", "timeout": 10 }
    },
    {
      "name": "nopowers guard write",
      "trigger": "PreToolUse",
      "matcher": "write",
      "action": { "type": "command", "command": "node .kiro/nopowers/hooks/guard.js --platform kiro", "timeout": 10 }
    },
    {
      "name": "nopowers guard read",
      "trigger": "PreToolUse",
      "matcher": "read",
      "action": { "type": "command", "command": "node .kiro/nopowers/hooks/guard.js --platform kiro", "timeout": 10 }
    }
  ]
}
```
(Official: `name`, `trigger`, `matcher`, `action.type: "command"`, `enabled` default true, `timeout` seconds default 60, 0 disables the timeout. Command runs in the **project root**, so relative paths work. The `timeout` key location inside `action` vs on the hook entry is **unverified**; the migration page says "each entry has ... an `action` object and a `timeout`", so put `timeout` on the hook entry as well if validation complains.)

CLI 2.x agent-config form (official, matcher evaluated against tool name only for pre/postToolUse):
```json
{
  "name": "nopowers",
  "hooks": {
    "agentSpawn": [ { "command": "node .kiro/nopowers/hooks/session-start.js --platform kiro" } ],
    "preToolUse": [
      { "command": "node .kiro/nopowers/hooks/guard.js --platform kiro", "matcher": "execute_bash" },
      { "command": "node .kiro/nopowers/hooks/guard.js --platform kiro", "matcher": "fs_write" },
      { "command": "node .kiro/nopowers/hooks/guard.js --platform kiro", "matcher": "fs_read" }
    ]
  }
}
```

### 4.3 Triggers and matchers

- IDE 1.x triggers (official): `SessionStart`, `Stop`, `UserPromptSubmit`, `PreTaskExec`, `PostTaskExec`, `PreToolUse`, `PostToolUse`, `PostFileCreate`, `PostFileSave`, `PostFileDelete`. CLI V3 additionally has `SessionEnd`, `PreCompact`/`PostCompact` (3.1.0+), `PermissionRequest` (3.4.0+), `SubagentStop` (CLI V3 only). `SessionStart` is supported in IDE, Web and CLI V3 only (not CLI 2.x, which uses `agentSpawn`).
- Matcher (V3): exact tool ID, built-in category (`read`, `write`, `shell`, `web`, `spec`), source selector (`@mcp`, `@powers`, `@builtin`, `@<server>`, `@<server>/<tool>`), or regex; blank matches all; JSON files accept `*`/`?` wildcards.
- Group coverage (hooks-migration page): `read` also covers `grep`, `glob`, `code`, `introspect`, `tool_search`; `write` also includes `code`; `shell` contains `execute_bash`; `subagent` covers `use_subagent`/`invoke_sub_agent`. A group matcher may match more tools than the 2.x name did, so the guard must tolerate tool names it does not recognise (allow).
- Canonical tool IDs (2.x reference): `read` (aliases `fs_read`), `write` (`fs_write`), `shell` (`execute_bash`, `execute_cmd`), `subagent` (`use_subagent`).

### 4.4 Payloads

Official: PreToolUse stdin carries `hook_event_name: "PreToolUse"`, `cwd`, `session_id`, `tool_name`, `tool_input` (JSON via STDIN); MCP tools report `tool_name` as sanitized `mcp_<server>_<tool>`. **The `tool_input` field names for shell/write/read are not documented** on any fetched official page, and whether `tool_name` holds the alias (`shell`, `write`) or the 2.x ID (`execute_bash`, `fs_write`) in V3 is **unverified**. The shapes below are best evidence (Kiro/Amazon Q CLI tool schemas from prior knowledge, not fetched docs): guard must accept all of them.

shell
```json
{
  "hook_event_name": "PreToolUse",
  "cwd": "/Users/me/proj",
  "session_id": "abc",
  "tool_name": "execute_bash",
  "tool_input": { "command": "git push origin HEAD:main" }
}
```
write (2.x `fs_write`: `command` = `create` | `str_replace` | `insert` | `append`, `path`, `file_text` / `old_str` / `new_str`)
```json
{
  "hook_event_name": "PreToolUse",
  "cwd": "/Users/me/proj",
  "session_id": "abc",
  "tool_name": "fs_write",
  "tool_input": { "command": "create", "path": "/Users/me/proj/package-lock.json", "file_text": "{}" }
}
```
read (2.x `fs_read`: `operations: [{ "mode": "Line"|"Directory"|"Search"|"Image", "path": ... }]`)
```json
{
  "hook_event_name": "PreToolUse",
  "cwd": "/Users/me/proj",
  "session_id": "abc",
  "tool_name": "fs_read",
  "tool_input": { "operations": [ { "mode": "Line", "path": "/Users/me/proj/.env" } ] }
}
```
Defensive parsing for Kiro: tool kind from `tool_name` in {`execute_bash`,`shell`,`execute_cmd`} / {`fs_write`,`write`,`str_replace`,`fs_append`,`delete_file`} / {`fs_read`,`read`}; command from `tool_input.command` when shell; paths from `tool_input.path`, `tool_input.file_path`, `tool_input.paths[]`, `tool_input.operations[].path`.

SessionStart: stdin payload not documented. Context injection: docs state for legacy `agentSpawn` that "STDOUT is added to agent's context" at exit 0; V3 accepts `agentSpawn` as an alias of `SessionStart`, so stdout injection on `SessionStart` is an **inference (unverified)**. Plain text on stdout, no JSON wrapper. Because this is uncertain, the steering file (`inclusion: always`) is the primary bootstrap and the hook is optional.

### 4.5 Responses and exit codes

- PreToolUse exit code **2 blocks** the tool; stderr is returned to the agent (official, CLI 2.x ref, v3 migration, IDE hooks page). Any other non-zero code is an error shown as a warning, not a block (IDE page: "treated as an error, not a block"). Exit 0: stdout added to context (for spawn/prompt triggers).
- Command hooks may return `hookSpecificOutput.updatedInput` (official; replaces the whole tool input).
- **No documented JSON deny/ask for PreToolUse** and no way to ask: use exit 2 with stderr text. `ask` rules become block with the message "This command needs the user's confirmation. Ask the user to run it themselves." Note: V3 `PermissionRequest` (3.4.0+) hooks can return allow/deny decisions, but that is a different event.
- A third-party gateway page claims a non-zero exit or timeout also blocks PreToolUse (fail-closed); this contradicts the IDE page and is not relied on.

### 4.6 Permissions policy (the backstop, matters because hooks do not run in subagents)

- **V3 and IDE 1.0 read `permissions`, not `toolsSettings`**: "`toolsSettings` ... 2.x; V3 and IDE 1.0 don't read it" (official). **This corrects spec §8.1 / §9.2a**, which names only `toolsSettings`. `install.js` must write both: `permissions.rules` for V3/IDE, `toolsSettings` for 2.x.
- V3 rule shape (official): `{ "capability": "shell"|"fs_write"|"fs_read"..., "match": [globs], "effect": "allow"|"ask"|"deny", "exclude": optional }`; "a `deny` in any scope overrides `allow` rules elsewhere".
```json
{
  "name": "nopowers",
  "description": "nopowers guards",
  "tools": ["*"],
  "includeMcpJson": true,
  "resources": [ "skill://.kiro/skills/**/SKILL.md" ],
  "permissions": {
    "rules": [
      { "capability": "shell", "match": ["rm -rf /", "rm -rf /*", "rm -rf ~", "rm -rf ~/*"], "effect": "deny" },
      { "capability": "shell", "match": ["git push * main", "git push * master", "git push -f *", "git push --force*"], "effect": "deny" },
      { "capability": "shell", "match": ["kubectl delete *", "helm uninstall *", "git reset --hard*"], "effect": "deny" },
      { "capability": "fs_write", "match": ["package-lock.json", "yarn.lock", "pnpm-lock.yaml", "dist/**", ".env", ".env.*", ".nopowers/guards.json"], "effect": "deny", "exclude": [".env.example"] }
    ]
  }
}
```
  (Whether `permissions` sits at the top level of the agent profile as `permissions.rules` is stated by the migration notes: "`/upgrade-agent` converts ... into `permissions.rules`". Exact `exclude` semantics and the `fs_read` capability name are **unverified**; the official page shows only `shell` and `fs_write` examples. Glob matching style for shell `match` (prefix vs full-string) is unverified.)
- CLI 2.x (official): `toolsSettings` with per-tool keys; the 2.x reference example uses `execute_bash` (`allowedCommands`, `deniedCommands` as regexes e.g. `"^rm -rf"`, `denyByDefault`) and `fs_read`/`fs_write` (`allowedPaths`, `deniedPaths`); a separate section on the same page and the built-in tools page use `shell` / `read` / `write` as keys instead. Write both spellings.
```json
{
  "toolsSettings": {
    "execute_bash": { "deniedCommands": ["^rm -rf (/|~)", "git push .* (main|master)"] },
    "shell":        { "deniedCommands": ["^rm -rf (/|~)", "git push .* (main|master)"] },
    "fs_write":     { "deniedPaths": ["package-lock.json", "yarn.lock", "pnpm-lock.yaml", "dist/**", ".env", ".env.*"] },
    "write":        { "deniedPaths": ["package-lock.json", "yarn.lock", "pnpm-lock.yaml", "dist/**", ".env", ".env.*"] }
  }
}
```
  Note the spec said `allowedPaths`; for guard purposes `deniedPaths` is the right key. (official keys: `allowedPaths`, `deniedPaths`.)

### 4.7 Subagents

- Tool: **`invoke_sub_agent`** (subagents page); canonical selector `subagent`, alias `use_subagent` (built-in tools page). Orchestrating custom agents need `subagent` or `@builtin` (or `*`) in `tools`; V3 can limit spawnable agents with `subagent/<name>` entries (2.x used `toolsSettings.subagent.availableAgents`). The main agent picks a sub-agent by its `description` or by being named in the prompt; runs in parallel.
- Custom agents live in `.kiro/agents/` as JSON or Markdown with YAML front matter (V3); they can be invoked as sub-agents on IDE, CLI, Web and Mobile.
- Inheritance (official): shared = steering, MCP servers, workspace file access, permissions configuration; isolated = conversation history, context window, spec state, **hook triggers**. So **hooks do not apply inside Kiro subagents** (the "reportedly no" is now documented). Permissions do: "Kiro checks every sub-agent tool call against" the parent policy and the sub-agent's own `permissions`; a deny from either denies; a sub-agent without `permissions` runs under the parent's policy. Hence section 4.6 is the real enforcement.
- Custom agents do not load skills by default: add `skill://.kiro/skills/*/SKILL.md` to `resources`.

### 4.8 Steering, skills, install

- Steering (official): `.kiro/steering/*.md` workspace, `~/.kiro/steering/` global; front matter `inclusion: always` (default) | `fileMatch` (+ `fileMatchPattern`) | `manual` | `auto` (needs `name`, `description`); IDE and CLI load it, CLI V1/V2 loads only `always` files; `AGENTS.md` at workspace root or `~/.kiro/steering/` is always included. Workspace beats global on conflict.
```markdown
---
inclusion: always
---
# nopowers
(contents of skills/using-nopowers/SKILL.md + references/kiro.md)
```
- Skills (official): `.kiro/skills/<name>/SKILL.md` (workspace wins) and `~/.kiro/skills/`; required frontmatter `name` (equals folder, lowercase/digits/hyphens, max 64) and `description` (max 1024); optional `license`, `compatibility`, `metadata`. IDE "Import a skill" accepts a public GitHub/GitLab **skill subdirectory** URL (not repo root); copies to the skills dir.
- Agent activation (Kiro CLI docs, not run locally): a custom agent's `hooks` (2.x form), `toolsSettings` and `permissions` apply only while that agent is active: `kiro-cli chat --agent <name>`, `/agent swap <name>` in a chat, or default via `kiro-cli settings chat.defaultAgent <name>`. CLI 2.x reads no `.kiro/hooks/` files, so there the agent is the only place hooks live.
- Plugin installer: none found (also the repo-level `Powers` feature exists, `includePowers` in agent config, not investigated). Install = `node kiro/install.js` copying `skills/` to `.kiro/skills/`, writing `.kiro/steering/nopowers.md`, `.kiro/hooks/nopowers.json`, and `.kiro/agents/nopowers.json` (permissions + toolsSettings). Re-run to update.

---

## 5. Unverified items (checklist for later tasks)

1. Claude Code `MultiEdit` existence and payload (not on the hooks page). Keep in matcher, parse `edits[]`.
2. Claude Code `NotebookEdit` payload fields (`notebook_path`).
3. Codex `apply_patch` payload field (`tool_input.command` per official vs `tool_input.patch` per 3p) and whether it holds the full patch text; path extraction from `*** Update File:` lines.
4. Codex: `${PLUGIN_ROOT}` substitution inside command strings; whether plugin hooks load in CLI-installed plugins (guide text suggests desktop-only for manual installs); hooks in subagents; whether `"hooks": "<path>"` string is valid in `.codex-plugin/plugin.json`; scripted install command (only `/plugins` UI documented); `local` vs `url` marketplace source for a same-repo plugin.
5. Cursor: `preToolUse` `tool_input` for `Write`/`Read`; relative `command` path resolution for plugin hooks; Task tool exact name; whether any non-subagent hooks fire inside subagents; `.cursor-plugin/marketplace.json` schema; sessionStart `additional_context` is documented as output but the event is "fire-and-forget".
6. Kiro: all `tool_input` field names for shell/write/read; whether `tool_name` is alias or 2.x ID in V3; SessionStart stdin payload and stdout-as-context behaviour; `permissions.rules` capability name for reads (`fs_read`?), `exclude` semantics, shell `match` glob semantics; `timeout` placement; deny without exit 2.
7. Nothing in this file was verified by running Cursor or Kiro (not installed). Claude Code and Codex were present locally but no live hook payload was captured (a model session would be required); the payload examples are assembled from official docs and the superpowers reference. **Task 5/6/11/12 should add a `--log-payload` debug flag to `guard.js` so real payloads can be captured and fixtures corrected.**
