'use strict';

// Platform adapters: normalize each platform's hook payload (see docs/platforms.md)
// into a common shape, and format a Decision in the platform's response format.

const ASK_MESSAGE = "This command needs the user's confirmation. Ask the user to run it themselves.";

const str = (v) => (typeof v === 'string' && v.trim() ? v : null);
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

function cwdOf(p) {
  const roots = Array.isArray(p.workspace_roots) ? p.workspace_roots : [];
  return str(p.cwd) || str(roots[0]) || process.cwd();
}

// Paths from apply_patch grammar lines (Add/Update/Delete File, Move to).
function patchPaths(text) {
  const out = [];
  const re = /^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+?)\s*$/gm;
  let m;
  while ((m = re.exec(text)) !== null) out.push(m[1]);
  return out;
}

// Every path-bearing field any platform may use (defensive; see platforms.md "unverified").
function inputPaths(ti) {
  const out = [];
  const add = (v) => { const s = str(v); if (s) out.push(s); };
  for (const k of ['file_path', 'path', 'filePath', 'target_file', 'notebook_path']) add(ti[k]);
  if (Array.isArray(ti.paths)) ti.paths.forEach(add);
  if (Array.isArray(ti.operations)) ti.operations.forEach((o) => add(obj(o).path));
  return [...new Set(out)];
}

const SHELL = new Set(['bash', 'powershell', 'shell', 'execute_bash', 'execute_cmd']);
const WRITE = new Set(['write', 'edit', 'multiedit', 'notebookedit', 'delete', 'fs_write', 'str_replace', 'fs_append', 'delete_file']);
const READ = new Set(['read', 'fs_read', 'grep']);

function toolKind(name) {
  const n = String(name || '').toLowerCase();
  if (SHELL.has(n)) return 'shell';
  if (n === 'apply_patch') return 'patch';
  if (WRITE.has(n)) return 'write';
  if (READ.has(n)) return 'read';
  return null;
}

const OTHER = { kind: 'other' };

function normalize(platform, payload) {
  try {
    const p = obj(payload);
    const ti = obj(p.tool_input);
    const cwd = cwdOf(p);
    let kind = toolKind(p.tool_name);

    if (platform === 'cursor') {
      const ev = p.hook_event_name;
      if (!kind && ev === 'beforeShellExecution') kind = 'shell';
      if (!kind && ev === 'beforeReadFile') kind = 'read';
    }
    // Per-platform restrictions on which tool names are meaningful.
    if (platform === 'codex' && kind === 'read') kind = null; // Codex has no read tool.
    if (!kind) return OTHER;

    if (kind === 'shell') {
      const command = str(ti.command) || str(p.command);
      return command ? { kind: 'bash', command, cwd } : OTHER;
    }
    if (kind === 'patch') {
      const paths = patchPaths(String(ti.command ?? ti.patch ?? ''));
      return paths.length ? { kind: 'file', op: 'write', paths, cwd } : OTHER;
    }
    // read / write
    const paths = inputPaths(ti);
    if (!paths.length && str(p.file_path)) paths.push(p.file_path); // Cursor beforeReadFile
    if (!paths.length) return OTHER;
    return { kind: 'file', op: kind, paths, cwd };
  } catch (_e) {
    return OTHER;
  }
}

function respond(platform, decision, eventName) {
  const none = { stdout: '', stderr: '', exitCode: 0 };
  if (!decision || decision.decision === 'allow') return none;
  let isAsk = decision.decision === 'ask';
  const reason = String(decision.reason || 'Blocked by nopowers guard.') + (decision.ruleId ? ` (${decision.ruleId})` : '');

  if (platform === 'claude') {
    const out = {
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: isAsk ? 'ask' : 'deny',
        permissionDecisionReason: reason,
      },
    };
    return { stdout: JSON.stringify(out), stderr: '', exitCode: 0 };
  }
  if (platform === 'cursor') {
    // Cursor preToolUse accepts "ask" but does not enforce it (silently allows): degrade to deny.
    if (isAsk && eventName === 'preToolUse') {
      return { stdout: JSON.stringify({ permission: 'deny', user_message: `${ASK_MESSAGE} ${reason}`, agent_message: `${ASK_MESSAGE} ${reason}` }), stderr: '', exitCode: 0 };
    }
    const out = isAsk
      ? { permission: 'ask', user_message: reason, agent_message: 'Awaiting user approval.' }
      : { permission: 'deny', user_message: reason, agent_message: reason };
    return { stdout: JSON.stringify(out), stderr: '', exitCode: 0 };
  }
  // codex, kiro: no usable ask; exit 2 + stderr reason.
  const msg = isAsk ? `${ASK_MESSAGE} ${reason}` : reason;
  return { stdout: '', stderr: msg, exitCode: 2 };
}

module.exports = { normalize, respond, ASK_MESSAGE, patchPaths };
