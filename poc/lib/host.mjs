// Common procedure C1, steps 1 to 4, and stopping a dedicated host
// (docs/12-proof-of-concept-plan.md, "Common procedures").
//
//   1  %LOCALAPPDATA%\co-team\poc\hosts\<account>\ with user-data\, server-data\, copilot-home\,
//      cli-data\
//   2  a per-run 32-byte connection token written to ...\<account>\connection-token
//   3  spawn `code agent host --new-instance --foreground --connection-token-file <file>
//      --user-data-dir <user-data> --server-data-dir <server-data> --cli-data-dir <cli-data>
//      --idle-timeout <s>` with COPILOT_HOME set
//   4  find our endpoint registry entry; compare its token with ours in memory and drop it
//   stop: process kill of our recorded PID (with its process tree); delete the token file
//
// What the help says (1.142.0 installed, and the same text in the staged 1.148.0 build, help
// text only, 2026-11-28; see poc/evidence/preflight/staged-1.148.0-not-installed-help-only/):
// a supervisor detaches unless --foreground is passed; it binds --host (default localhost) on
// --port (default 0, the chosen port recorded in the endpoint registry), with no named-pipe
// option; --user-data-dir homes that registry; --idle-timeout unset means it never ends itself.
// So we pass --foreground (the supervisor stays our child and taskkill /T reaches it) and an
// --idle-timeout backstop, and expect a loopback tcp entry under our own user-data folder.
//
// Every flag comes from HOST_CLI below, so it can be corrected after a VS Code update in one
// place. checkHostFlags() compares the table with live `code agent host --help` text, flag by
// flag and against the phrase each flag's description must still contain, and the scripts
// refuse to start when a required flag is missing or its description no longer matches.
//
// How the host is spawned. `code agent ...` is `bin\code.cmd`, which runs Code.exe on
// `resources\app\out\cli.js`; for the `agent` subcommand cli.js spawns
// `<install>\bin\code-tunnel.exe agent ...` with the same arguments, ELECTRON_RUN_AS_NODE removed
// and stdin ignored (read from the 1.148 cli.js staged on this machine, 2026-11-28). Spawning
// code.cmd would make our recorded PID that of cmd.exe, two levels above the host. We therefore
// spawn the same code-tunnel.exe directly, check that the live help names it in its Usage line,
// and give it a stdin pipe that is never written to, so a prompt waits instead of reading EOF.
import { spawn } from 'node:child_process';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { redact, registerSecret } from './evidence.mjs';
import { findOnPath, run, runLauncher } from './exec.mjs';
import { APPDATA, DEFAULT_AGENT_FOLDER, DEFAULT_CLI_DATA_DIR, HOME, LOCALAPPDATA, LOCAL_POC_DIR, vscodeUserDataDir } from './paths.mjs';
import { pidAlive } from './registry.mjs';

// ---------------------------------------------------------------- the table to correct after an update

export const HOST_CLI = {
  /** `code agent host`. */
  subcommand: ['agent', 'host'],
  /** The binary `code agent` delegates to, under <install>\bin\ (cli.js `tunnelApplicationName`). */
  tunnelExe: 'code-tunnel.exe',
  /** Prefix of the updater's staged copies (new_code-tunnel.exe, new_Code.exe); never spawned. */
  stagedPrefix: 'new_',
  /**
   * Flags we pass. `value` names the field of hostPaths() or the option that supplies it.
   * `expect` is a phrase the flag's description in the live help must still contain: the
   * meaning we rely on, as worded in the 1.142.0 help and, unchanged, the staged 1.148.0 help.
   */
  flags: [
    { flag: '--new-instance', value: null, required: true, expect: /never kills or removes any existing registry entry/i, why: 'safety rule 2: always a new supervisor, never reuse or replace another host' },
    { flag: '--foreground', value: null, required: true, expect: /in the foreground instead of detaching it/i, why: 'a supervisor detaches by default; in the foreground it stays our child, so taskkill /T on our PID reaches it and the server it starts' },
    { flag: '--connection-token-file', value: 'tokenFile', required: true, expect: /file containing a secret/i, why: 'safety rule 3: the token is passed by file, never on the command line' },
    { flag: '--user-data-dir', value: 'userDataDir', required: true, expect: /agent-host\/local-endpoint\/entries/i, why: 'safety rule 8: isolated user data; the help says it homes the endpoint registry, where C1 step 4 looks' },
    { flag: '--server-data-dir', value: 'serverDataDir', required: true, expect: /server data/i, why: 'safety rule 8: isolated server data' },
    { flag: '--cli-data-dir', value: 'cliDataDir', required: true, expect: /CLI metadata/i, why: 'safety rule 8: the CLI\'s own metadata stays out of the owner\'s default folder (a global option)' },
    { flag: '--idle-timeout', value: 'idleTimeoutS', required: true, expect: /terminate this supervisor/i, why: 'backstop: a host we lose track of ends itself after this long without a client; per the help it never cuts a running session short' },
    { flag: '--port', value: 'port', required: false, expect: /recorded in the shared agent-host endpoint registry/i, why: 'E1 step 1 only; passed only when a port is given' },
  ],
  /** --idle-timeout in seconds: the default, and the range a caller may choose (E12 needs a long one). */
  idleTimeoutS: { default: 1800, min: 60, max: 86_400 },
  /** Flags never passed (safety rules 2 and 3; terms are the owner's to accept). */
  never: ['--replace', '--without-connection-token', '--connection-token', '--tunnel', '--host', '--github-environment', '--github-environment-root', '--accept-server-license-terms'],
  /**
   * Child environment: COPILOT_HOME added (safety rule 5); the variables code.cmd and cli.js clear;
   * and ambient GitHub token variables, so the only token a host gets is the one C1 step 7 pushes
   * (safety rule 3; step 6 runs without authentication). Only the names removed are recorded.
   */
  env: {
    set: { COPILOT_HOME: 'copilotHome' },
    /**
     * Set only when the operator passes the variable's flag, after the owner approved it (docs/00,
     * "Needs you"). VSCODE_AGENT_FOLDER: on 1.148.0 the supervisor logged to
     * %USERPROFILE%\.vscode-server\cli\ despite --cli-data-dir and --server-data-dir (P0 step 6, run
     * 20261129T145444Z-P0-4). The name was found by reading strings in code-tunnel.exe
     * (".vscode-server", "VSCODE_AGENT_FOLDER"): an undocumented mechanism found by inspecting a
     * binary, which the requirements forbid relying on without the owner's approval. Off by default
     * since 2026-11-29; without it the run records the supervisor's log in the default folder as an
     * observation (-c1-default-agent-folder).
     */
    optIn: { VSCODE_AGENT_FOLDER: { field: 'agentFolder', flag: '--owner-allows-vscode-agent-folder' } },
    remove: ['ELECTRON_RUN_AS_NODE', 'VSCODE_DEV', 'GITHUB_TOKEN', 'GH_TOKEN', 'COPILOT_GITHUB_TOKEN', 'GITHUB_COPILOT_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN'],
  },
};

/**
 * The account bindings the PoC starts hosts for, each with its own host folder: `individual`, the
 * owner's personal GitHub account on Copilot Pro; and, since 2026-11-29 with the owner's approval,
 * `enterprise`, the owner's work account on the job's Enterprise seat. The enterprise binding is
 * locked until the owner has written the machine-local binding file (lib/enterprise.mjs); this
 * function only checks the name, and the scripts that sign in check the lock before anything starts.
 */
export const ACCOUNT_BINDINGS = ['individual', 'enterprise'];
export const REFUSED_BINDINGS = {};

/** Parses --account: anything but a known binding is refused. */
export function checkAccountBinding(account) {
  if (REFUSED_BINDINGS[account]) throw new Error(`--account ${account}: ${REFUSED_BINDINGS[account]}`);
  if (!ACCOUNT_BINDINGS.includes(account)) throw new Error(`--account takes ${ACCOUNT_BINDINGS.join(' or ')}`);
  return account;
}

export const MIN_VSCODE = '1.148.0';

// Output that means the host shows terms or waits for an answer. Matching lines stop the run.
export const TERMS_PATTERNS = [
  /\b(licen[cs]e terms|license agreement|terms of (use|service)|privacy statement|eula)\b/i,
  /\b(do you (accept|agree)|accept the|agree to the|i agree)\b/i,
];
export const PROMPT_PATTERNS = [
  /\[(y\/n|yes\/no)\]|\((y\/n|yes\/no)\)/i,
  /\bpress (any key|enter|return)\b/i,
  /\b(enter|type|paste) (a|the|your) .*:\s*$/i,
];
/** A last line that looks like a question, used with a stall timeout. */
const QUESTION_LINE = /(\?|:)\s*$/;

// ---------------------------------------------------------------- helpers

export const cmpVersion = (a, b) => {
  const pa = String(a).split(/[.-]/).map(Number);
  const pb = String(b).split(/[.-]/).map(Number);
  for (let i = 0; i < 3; i += 1) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
};
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const quote = (s) => (/[\s"]/.test(s) ? `"${s.replace(/"/g, '\\"')}"` : s);

/** True when this process runs inside a VS Code terminal (the plan's runner rule forbids it). */
export function insideVsCode() {
  return process.env.TERM_PROGRAM === 'vscode' || Boolean(process.env.VSCODE_IPC_HOOK_CLI) || Boolean(process.env.VSCODE_PID);
}

// ---------------------------------------------------------------- VS Code install (read-only)

export function resolveVscode() {
  const cli = findOnPath('code').find((p) => /\.cmd$/i.test(p)) ?? null;
  const installRoot = cli && /\\bin\\code\.cmd$/i.test(cli) ? path.dirname(path.dirname(cli)) : null;
  const tunnelExe = installRoot ? path.join(installRoot, 'bin', HOST_CLI.tunnelExe) : null;
  const staged = inspectStagedUpdate(installRoot);
  return {
    cli, installRoot, tunnelExe, tunnelExeExists: Boolean(tunnelExe && existsSync(tunnelExe)), userData: vscodeUserDataDir(installRoot),
    stagedUpdate: staged?.pending ? staged : null,
    stagedLeftovers: staged?.leftovers ?? [],
  };
}

/** True for one of the updater's staged copies (new_code-tunnel.exe, new_code.cmd, new_Code.exe). */
export const isStagedCopy = (file) => Boolean(file) && path.basename(String(file)).toLowerCase().startsWith(HOST_CLI.stagedPrefix);

/** The version folder a code.cmd-style launcher runs (file read only). */
function launcherFolderOf(file) {
  try {
    return /\\([0-9a-f]{6,})\\resources\\app\\out\\cli\.js/i.exec(readFileSync(file, 'utf8'))?.[1] ?? null;
  } catch {
    return null;
  }
}

const sameBytes = (a, b) => {
  try {
    if (statSync(a).size !== statSync(b).size) return false;
    return createHash('sha256').update(readFileSync(a)).digest('hex') === createHash('sha256').update(readFileSync(b)).digest('hex');
  } catch {
    return false;
  }
};

/** The updater's staged copies under bin\ and the installed file each one replaces. */
const STAGED_BIN_COPIES = [
  { staged: path.join('bin', 'new_code.cmd'), installed: path.join('bin', 'code.cmd'), launcher: true },
  { staged: path.join('bin', 'new_code'), installed: path.join('bin', 'code'), launcher: false },
  { staged: path.join('bin', `${HOST_CLI.stagedPrefix}${HOST_CLI.tunnelExe}`), installed: path.join('bin', HOST_CLI.tunnelExe), launcher: false },
];

/**
 * Whether the updater has an update pending (file reads only). Pending means `updating_version` or
 * `new_Code.exe` exists, or a staged copy under bin\ belongs to another build than the installed
 * one: `new_code.cmd` running another version folder than `code.cmd`, or `new_code` or
 * `new_code-tunnel.exe` not byte-identical to `code` or `code-tunnel.exe`. Staged copies that are
 * identical to the installed files are leftovers of an applied update, recorded as an
 * observation (`leftovers`), not as a pending update: after the owner ran the 1.148.0 installer on
 * 2026-11-29, `bin\new_code`, `bin\new_code.cmd` and `bin\new_code-tunnel.exe` stayed behind,
 * byte-identical to the installed files, while `updating_version` and `new_Code.exe` were gone.
 * On this machine an update was staged for days without being applied (preflight, 2026-11-28), so
 * an install can change under a run: the scripts record this and compare the launcher before and
 * after.
 */
export function inspectStagedUpdate(installRoot) {
  if (!installRoot) return null;
  const at = (f) => path.join(installRoot, f);
  let updatingVersion = null;
  try {
    updatingVersion = readFileSync(at('updating_version'), 'utf8').trim() || null;
  } catch {
    // none
  }
  const newCodeExePresent = existsSync(at('new_Code.exe'));
  const installedLauncherFolder = launcherFolderOf(at(path.join('bin', 'code.cmd')));
  let stagedLauncherFolder = null;
  const reasons = [];
  if (updatingVersion) reasons.push('updating_version present');
  if (newCodeExePresent) reasons.push('new_Code.exe present');
  const differing = [];
  const leftovers = [];
  for (const c of STAGED_BIN_COPIES) {
    if (!existsSync(at(c.staged))) continue;
    let differs = !sameBytes(at(c.staged), at(c.installed));
    if (c.launcher) {
      stagedLauncherFolder = launcherFolderOf(at(c.staged));
      if (stagedLauncherFolder !== installedLauncherFolder) differs = true;
    }
    if (differs) {
      differing.push(c.staged);
      reasons.push(c.launcher ? `${c.staged} runs version folder ${stagedLauncherFolder ?? 'unknown'}, ${c.installed} runs ${installedLauncherFolder ?? 'unknown'}` : `${c.staged} differs from ${c.installed}`);
    } else {
      leftovers.push(c.staged);
    }
  }
  return {
    pending: reasons.length > 0,
    reasons,
    updatingVersion,
    newCodeExePresent,
    installedLauncherFolder,
    stagedLauncherFolder,
    stagedFiles: [...(newCodeExePresent ? ['new_Code.exe'] : []), ...differing],
    leftovers,
  };
}

/** A pending update (see inspectStagedUpdate), or null. */
export function stagedUpdate(installRoot) {
  const s = inspectStagedUpdate(installRoot);
  return s?.pending ? s : null;
}

/** The version folder bin\code.cmd runs (file read only); used to detect an update mid-run. */
export function launcherTarget(installRoot) {
  if (!installRoot) return null;
  return launcherFolderOf(path.join(installRoot, 'bin', 'code.cmd'));
}

/** `code --version`, the only `code` command besides the --help forms that the runner uses. */
export function vscodeVersion(vscode) {
  if (!vscode.cli) return { ok: false, error: 'code is not on PATH' };
  const r = runLauncher(vscode.cli, ['--version']);
  const [version, commit, arch] = r.stdout.trim().split(/\r?\n/);
  return { command: 'code --version', ok: r.ok, exitCode: r.status, version: version ?? null, commit: commit ?? null, arch: arch ?? null };
}

/** `code agent host --help`. */
export function readHostHelp(vscode) {
  const r = runLauncher(vscode.cli, [...HOST_CLI.subcommand, '--help']);
  return { command: `code ${HOST_CLI.subcommand.join(' ')} --help`, ok: r.ok, exitCode: r.status, text: `${r.stdout}${r.stderr ? `\n[stderr]\n${r.stderr}` : ''}`, stdout: r.stdout };
}

const FLAG_LINE = /^\s+(?:-\w,\s+)?(--[a-z0-9][a-z0-9-]*)(.*)$/;
export const parseHelpFlags = (help) => [...new Set([...String(help).matchAll(/^\s+(?:-\w,\s+)?(--[a-z0-9][a-z0-9-]*)/gm)].map((m) => m[1]))];

/** Each flag's description: the rest of its line plus the indented lines below it, joined. */
export function parseHelpFlagText(help) {
  const out = {};
  let cur = null;
  for (const line of String(help).split(/\r?\n/)) {
    const m = FLAG_LINE.exec(line);
    if (m) {
      cur = m[1];
      out[cur] = m[2].trim();
    } else if (cur && /^\s+\S/.test(line)) {
      out[cur] = `${out[cur]} ${line.trim()}`.trim();
    } else {
      cur = null;
    }
  }
  return out;
}

/** The executable the help's Usage line names, e.g. code-tunnel.exe. */
export const parseUsageBinary = (help) => /^Usage:\s+(\S+)\s/m.exec(String(help))?.[1] ?? null;

/**
 * Compares HOST_CLI with help text. ok is false when a required flag is missing, when a required
 * flag's description no longer contains its `expect` phrase (its meaning may have changed), or
 * when the Usage line does not name the binary we spawn.
 */
export function checkHostFlags(helpText) {
  const present = parseHelpFlags(helpText);
  const text = parseHelpFlagText(helpText);
  const missingRequired = HOST_CLI.flags.filter((f) => f.required && !present.includes(f.flag)).map((f) => f.flag);
  const missingOptional = HOST_CLI.flags.filter((f) => !f.required && !present.includes(f.flag)).map((f) => f.flag);
  const changed = HOST_CLI.flags.filter((f) => f.expect && present.includes(f.flag) && !f.expect.test(text[f.flag] ?? ''));
  const meaningChanged = changed.filter((f) => f.required).map((f) => f.flag);
  const meaningChangedOptional = changed.filter((f) => !f.required).map((f) => f.flag);
  const usageBinary = parseUsageBinary(helpText);
  const usageMatches = usageBinary ? usageBinary.toLowerCase() === HOST_CLI.tunnelExe.toLowerCase() : false;
  return {
    ok: missingRequired.length === 0 && meaningChanged.length === 0 && usageMatches,
    required: HOST_CLI.flags.filter((f) => f.required).map((f) => f.flag),
    present,
    missingRequired,
    missingOptional,
    meaningChanged,
    meaningChangedOptional,
    expectedPhrases: Object.fromEntries(HOST_CLI.flags.filter((f) => f.expect).map((f) => [f.flag, f.expect.source])),
    usageBinary,
    usageMatches,
    neverPassed: HOST_CLI.never,
  };
}

// ---------------------------------------------------------------- C1 steps 1 and 2

export function hostPaths(account) {
  checkAccountBinding(account);
  const root = path.join(LOCAL_POC_DIR, 'hosts', account);
  return {
    account,
    root,
    userDataDir: path.join(root, 'user-data'),
    serverDataDir: path.join(root, 'server-data'),
    copilotHome: path.join(root, 'copilot-home'),
    cliDataDir: path.join(root, 'cli-data'),
    agentFolder: path.join(root, 'agent-folder'),
    tokenFile: path.join(root, 'connection-token'),
  };
}

/** The host folders C1 step 1 creates and the run lists afterwards (agent-folder only when opted in). */
export const HOST_DIR_KEYS = ['userDataDir', 'serverDataDir', 'copilotHome', 'cliDataDir'];
export const hostDirKeys = ({ agentFolderEnv = false } = {}) => (agentFolderEnv ? [...HOST_DIR_KEYS, 'agentFolder'] : [...HOST_DIR_KEYS]);

const countFiles = (dir) => {
  if (!existsSync(dir)) return 0;
  let n = 0;
  for (const d of readdirSync(dir, { withFileTypes: true })) n += d.isDirectory() ? countFiles(path.join(dir, d.name)) : 1;
  return n;
};

/** C1 step 1. Records whether the folders existed (a first run starts from empty folders). */
export function prepareHostDirs(paths, keys = HOST_DIR_KEYS) {
  const before = Object.fromEntries(keys.map((k) => [k, { existed: existsSync(paths[k]), files: countFiles(paths[k]) }]));
  for (const k of keys) mkdirSync(paths[k], { recursive: true });
  return before;
}

/** C1 step 2. Returns the token, held in memory only by the caller. base64url, so a leak is base64-like. */
export function writeConnectionToken(paths) {
  const leftover = existsSync(paths.tokenFile);
  const token = randomBytes(32).toString('base64url');
  registerSecret(token);
  writeFileSync(paths.tokenFile, token, { encoding: 'utf8' });
  return { token, leftoverReplaced: leftover };
}

export function deleteTokenFile(paths) {
  rmSync(paths.tokenFile, { force: true });
  return !existsSync(paths.tokenFile);
}

// ---------------------------------------------------------------- C1 step 3

/**
 * The exact command C1 step 3 spawns. Throws if a forbidden flag would be passed, if the idle
 * timeout is outside HOST_CLI.idleTimeoutS, or if the binary is one of the updater's staged copies
 * (the runner uses the installed VS Code only).
 */
export function buildHostCommand(vscode, paths, { port = null, idleTimeoutS = HOST_CLI.idleTimeoutS.default, agentFolderEnv = false } = {}) {
  const { min, max } = HOST_CLI.idleTimeoutS;
  if (!Number.isInteger(idleTimeoutS) || idleTimeoutS < min || idleTimeoutS > max) throw new Error(`idle timeout must be a whole number of seconds from ${min} to ${max}`);
  if (isStagedCopy(vscode.tunnelExe)) throw new Error(`refusing a staged update copy: ${path.basename(vscode.tunnelExe)}`);
  const args = [...HOST_CLI.subcommand];
  const values = { ...paths, port: port == null ? null : String(port), idleTimeoutS: String(idleTimeoutS) };
  for (const f of HOST_CLI.flags) {
    if (f.value === null) args.push(f.flag);
    else if (values[f.value] != null) args.push(f.flag, values[f.value]);
    else if (f.required) throw new Error(`no value for required flag ${f.flag}`);
  }
  for (const a of args) if (HOST_CLI.never.includes(a)) throw new Error(`refusing forbidden flag ${a}`);
  const envSet = Object.fromEntries(Object.entries(HOST_CLI.env.set).map(([k, field]) => [k, paths[field]]));
  if (agentFolderEnv) for (const [k, o] of Object.entries(HOST_CLI.env.optIn)) envSet[k] = paths[o.field];
  const file = vscode.tunnelExe ?? `<install>\\bin\\${HOST_CLI.tunnelExe}`;
  return {
    file,
    args,
    cwd: paths.root,
    envSet,
    envRemove: HOST_CLI.env.remove,
    display: [quote(file), ...args.map(quote)].join(' '),
  };
}

/** Lines of host output with time since spawn, redacted as they arrive. */
function lineCollector(host, stream, rawLog) {
  let rest = '';
  return (chunk) => {
    rest += chunk.toString('utf8');
    const parts = rest.split(/\r?\n/);
    rest = parts.pop();
    for (const text of parts) {
      const line = { ms: Date.now() - host.spawnedAt, stream, text: redact(text) };
      host.lines.push(line);
      host.lastOutputAt = Date.now();
      host.firstOutputMs ??= line.ms;
      rawLog?.write(`${JSON.stringify(line)}\n`);
    }
  };
}

/** C1 step 3. Spawns the host; stdout and stderr go (redacted) to rawLogFile and host.lines. */
export function startHost(cmd, { rawLogFile = null } = {}) {
  const env = { ...process.env, ...cmd.envSet };
  const removedPresent = [];
  for (const k of cmd.envRemove) {
    for (const name of Object.keys(env).filter((n) => n.toUpperCase() === k.toUpperCase())) {
      removedPresent.push(name);
      delete env[name];
    }
  }
  mkdirSync(cmd.cwd, { recursive: true });
  if (rawLogFile) mkdirSync(path.dirname(rawLogFile), { recursive: true });
  const rawLog = rawLogFile ? createWriteStream(rawLogFile, { flags: 'a' }) : null;
  const child = spawn(cmd.file, cmd.args, { cwd: cmd.cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  const host = { child, pid: child.pid ?? null, spawnedAt: Date.now(), spawnedAtIso: new Date().toISOString(), lines: [], firstOutputMs: null, lastOutputAt: Date.now(), exitInfo: null, spawnError: null, rawLog, envVarsRemoved: removedPresent };
  child.stdout.on('data', lineCollector(host, 'stdout', rawLog));
  child.stderr.on('data', lineCollector(host, 'stderr', rawLog));
  // stdin stays open and is never written: the runner never answers a prompt.
  child.stdin.on('error', () => {});
  host.exited = new Promise((resolve) => {
    child.on('error', (e) => {
      host.spawnError = e.code ?? e.message;
      host.exitInfo ??= { code: null, signal: null, error: host.spawnError, ms: Date.now() - host.spawnedAt };
      resolve(host.exitInfo);
    });
    child.on('exit', (code, signal) => {
      host.exitInfo = { code, signal, ms: Date.now() - host.spawnedAt };
      resolve(host.exitInfo);
    });
  });
  return host;
}

/** Terms or a prompt in the host's output, with the lines around it (already redacted). */
export function detectPrompt(lines, { stalledMs = 0, stallLimitMs = Infinity } = {}) {
  const idx = lines.findIndex((l) => TERMS_PATTERNS.some((re) => re.test(l.text)));
  if (idx !== -1) return { kind: 'terms', lines: lines.slice(Math.max(0, idx - 5), idx + 40) };
  const pidx = lines.findIndex((l) => PROMPT_PATTERNS.some((re) => re.test(l.text)));
  if (pidx !== -1) return { kind: 'prompt', lines: lines.slice(Math.max(0, pidx - 10), pidx + 20) };
  const last = lines.at(-1);
  if (last && QUESTION_LINE.test(last.text) && stalledMs >= stallLimitMs) return { kind: 'stalled-on-question', lines: lines.slice(-20) };
  return null;
}

// ---------------------------------------------------------------- the supervisor's own log

const unalias = (p) => String(p).replace(/%LOCALAPPDATA%/gi, LOCALAPPDATA).replace(/%APPDATA%/gi, APPDATA).replace(/%USERPROFILE%/gi, HOME);

/**
 * The supervisor's log file, from its first output line ("Agent host supervisor logging to
 * <path>"). On 1.148.0 the server's own stdout, with the VS Code Server license notice, went only
 * to this file, not to the supervisor's stdout (P0 step 6, run 20261129T145444Z-P0-4), so terms
 * detection reads it too. Read only.
 */
export function supervisorLogPath(lines) {
  for (const l of lines.slice(0, 30)) {
    const m = /supervisor logging to (.+?\.log)\s*$/i.exec(l.text);
    if (m) return unalias(m[1].trim());
  }
  return null;
}

/**
 * This run's lines of the supervisor log: lines stamped `[YYYY-MM-DD HH:MM:SS]` (UTC) at or after
 * the spawn second, with unstamped lines kept with the line before. Redacted as they are read;
 * nothing is written back.
 */
export function readSupervisorLog(file, sinceMs) {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    return [];
  }
  const since = Math.floor(sinceMs / 1000) * 1000;
  const out = [];
  let keep = false;
  let ms = null;
  for (const raw of text.split(/\r?\n/)) {
    const m = /^\[(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})\]/.exec(raw);
    if (m) {
      const t = Date.parse(`${m[1]}T${m[2]}Z`);
      keep = t >= since;
      ms = t - sinceMs;
    }
    if (keep && raw.trim()) out.push({ ms, stream: 'supervisor-log', text: redact(raw) });
  }
  return out;
}

const LOG_PREFIX = /^\[[^\]]*\]\s+\w+\s+(?:\[[^\]]*\]:\s?)?/;

/**
 * The terms text in lines: the first line matching TERMS_PATTERNS and, when it sits in a box of
 * lines starting with `*` (the VS Code Server notice), the whole box, with log prefixes removed.
 * `id` (SHA-256 of that text, first 12 hex digits) names the exact text, so the owner can accept
 * that text and no other (--owner-accepted-terms). `from`/`to` are the line indexes used.
 */
export function termsText(lines) {
  const strip = (t) => String(t).replace(LOG_PREFIX, '').trim();
  const idx = lines.findIndex((l) => TERMS_PATTERNS.some((re) => re.test(l.text)));
  if (idx === -1) return null;
  const boxed = (i) => /^\*/.test(strip(lines[i].text));
  let from = idx;
  let to = idx;
  if (boxed(idx)) {
    while (from > 0 && boxed(from - 1)) from -= 1;
    while (to < lines.length - 1 && boxed(to + 1)) to += 1;
  }
  const text = lines.slice(from, to + 1).map((l) => strip(l.text)).join('\n');
  return { text, id: createHash('sha256').update(text).digest('hex').slice(0, 12), from, to };
}

/**
 * Terms or a prompt in lines, skipping terms whose id the owner accepted. Returns the detection
 * (with `terms` for a terms block) and the accepted blocks seen on the way.
 */
export function detectUnacceptedPrompt(lines, { acceptedTermsIds = [], stalledMs = 0, stallLimitMs = Infinity } = {}) {
  let rest = lines;
  const accepted = [];
  for (let i = 0; i < 10; i += 1) {
    const p = detectPrompt(rest, { stalledMs, stallLimitMs });
    if (!p) return { prompt: null, accepted };
    if (p.kind !== 'terms') return { prompt: p, accepted };
    const t = termsText(rest);
    if (!t || !acceptedTermsIds.includes(t.id)) return { prompt: { ...p, terms: t ? { text: t.text, id: t.id } : null }, accepted };
    accepted.push({ id: t.id, text: t.text });
    rest = [...rest.slice(0, t.from), ...rest.slice(t.to + 1)];
  }
  return { prompt: null, accepted };
}

// ---------------------------------------------------------------- C1 step 4

const sameSecret = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/**
 * C1 step 4. Looks first in the host's own user-data registry, then in the default one
 * (%APPDATA%\Code) restricted to `type: 'standalone'`. An entry is ours when its token equals our
 * token (compared in memory, then dropped). The endpoint object is returned for connecting only;
 * its path, the instance id and the token are registered as secrets and never written.
 */
export function findEndpointEntry({ paths, defaultUserDataDir, token, pids = [] }) {
  const places = [
    { where: 'host user-data', dir: path.join(paths.userDataDir, 'agent-host', 'local-endpoint', 'entries'), type: null },
    { where: 'default user-data', dir: path.join(defaultUserDataDir, 'agent-host', 'local-endpoint', 'entries'), type: 'standalone' },
  ];
  const seen = [];
  for (const place of places) {
    if (!existsSync(place.dir)) {
      seen.push({ where: place.where, exists: false, entries: 0 });
      continue;
    }
    const names = readdirSync(place.dir).filter((n) => n.toLowerCase().endsWith('.json'));
    const where = { where: place.where, exists: true, entries: names.length };
    seen.push(where);
    for (const name of names) {
      let entry;
      try {
        entry = JSON.parse(readFileSync(path.join(place.dir, name), 'utf8'));
      } catch {
        if (!place.type) where.unreadable = (where.unreadable ?? 0) + 1;
        continue;
      }
      for (const s of [entry?.connectionToken, entry?.endpoint?.path, entry?.instanceId, entry?.tunnelName]) registerSecret(s);
      // For diagnosis when nothing matches: the shape of the entries in the host's own registry
      // (key names, type, PID and endpoint type only; never values of secret fields).
      if (!place.type) {
        (where.shapes ??= []).push({
          // The token field's name is written as the scrubber writes it, so the scan's rule keeps meaning.
          keys: Object.keys(entry ?? {}).map((k) => k.replace(/connectiontoken/i, 'connection-token')), endpointKeys: Object.keys(entry?.endpoint ?? {}), type: entry?.type ?? null, pid: Number.isInteger(entry?.pid) ? entry.pid : null,
          pidInSpawnedTree: Number.isInteger(entry?.pid) && pids.includes(entry.pid), endpointType: entry?.endpoint?.type ?? null, tokenFieldPresent: typeof entry?.connectionToken === 'string',
        });
      }
      if (place.type && entry?.type !== place.type) continue;
      if (!sameSecret(entry?.connectionToken, token)) continue;
      const endpoint = entry.endpoint ?? null;
      const pid = Number.isInteger(entry.pid) ? entry.pid : null;
      return {
        endpoint,
        public: {
          where: place.where,
          schemaVersion: entry.schemaVersion ?? null,
          type: entry.type ?? null,
          pid,
          pidIsSpawned: pid != null && pid === pids[0],
          pidInSpawnedTree: pid != null && pids.includes(pid),
          protocolVersion: entry.protocolVersion ?? null,
          endpointType: endpoint?.type ?? null,
          tcpHost: endpoint?.type === 'tcp' ? endpoint.host ?? null : null,
          tcpPort: endpoint?.type === 'tcp' ? endpoint.port ?? null : null,
          hasTunnelName: typeof entry.tunnelName === 'string',
          tokenMatched: true,
        },
        searched: seen,
      };
    }
  }
  return { endpoint: null, public: null, searched: seen };
}

const LOOPBACK = ['127.0.0.1', '::1', '[::1]', 'localhost'];

/**
 * What C1 step 4 checks about our entry, against what the CLI help says (1.142.0, and the staged
 * 1.148.0 build, help text only): `--user-data-dir` homes the registry, so the entry belongs in
 * the host's own folder; `agent host` offers `--host`/`--port` and no pipe option, so the endpoint
 * should be tcp on loopback; with `--foreground` the supervisor stays our child, so the entry's
 * PID should be the spawned process or one of its descendants. Each item is [ok, observed], ok
 * being true, false or 'inconclusive'. Nothing here is confirmed until a real host runs.
 */
export function assessEndpoint(pub, { treePids = [] } = {}) {
  const inTree = pub.pid != null && (pub.pidIsSpawned || pub.pidInSpawnedTree || treePids.includes(pub.pid));
  const loopback = pub.endpointType === 'tcp' && LOOPBACK.includes(String(pub.tcpHost).toLowerCase());
  return {
    registryIsolated: pub.where === 'host user-data'
      ? [true, 'in the host\'s own user-data registry']
      : [false, `in the ${pub.where} registry: the host did not keep its entry under --user-data-dir (safety rule 8)`],
    transport: loopback
      ? [true, `tcp on ${pub.tcpHost}, port ${pub.tcpPort}`]
      : pub.endpointType === 'socket'
        ? ['inconclusive', 'socket (named pipe): local only, but the help offers no pipe option; recorded for E1']
        : [false, `${pub.endpointType ?? 'no'} endpoint${pub.tcpHost ? ` on ${pub.tcpHost}` : ''}: not loopback tcp; the client refuses it`],
    foreground: inTree
      ? [true, `PID ${pub.pid} ${pub.pidIsSpawned ? 'is the spawned process' : 'is a descendant of the spawned process'}`]
      : ['inconclusive', `PID ${pub.pid ?? 'none'} is not in our process tree: the supervisor detached despite --foreground; the stop falls back to that PID's own tree`],
  };
}

/** Polls until our registry entry appears, the host exits, shows terms or a prompt, or time runs out. */
export async function waitForReady(host, { paths, defaultUserDataDir, token, timeoutMs, pollMs = 500, stallLimitMs = 20_000, detect = null }) {
  const started = Date.now();
  let tree = [host.pid];
  let lastTreeAt = 0;
  for (;;) {
    const ms = Date.now() - host.spawnedAt;
    const stall = { stalledMs: Date.now() - host.lastOutputAt, stallLimitMs };
    const prompt = detect ? detect(stall) : detectPrompt(host.lines, stall);
    if (prompt) return { status: 'prompt', prompt, ms };
    if (host.exitInfo) return { status: 'exited', exitInfo: host.exitInfo, ms };
    if (Date.now() - lastTreeAt > 5000) {
      tree = processTree(host.pid).map((p) => p.pid);
      lastTreeAt = Date.now();
    }
    const found = findEndpointEntry({ paths, defaultUserDataDir, token, pids: tree.length ? tree : [host.pid] });
    if (found.endpoint) return { status: 'ready', entry: found, ms };
    if (Date.now() - started > timeoutMs) return { status: 'timeout', ms, searched: found.searched };
    await sleep(pollMs);
  }
}

// ---------------------------------------------------------------- processes and stopping

/** CIM creation time as a FILETIME string ('0' when Windows gives none); compared as BigInt. */
const CIM_CREATED = '$(if ($_.CreationDate) { $_.CreationDate.ToFileTimeUtc() } else { 0 })';

/**
 * Every process (PID, parent PID, creation time, image name) via CIM. Read-only. The creation time
 * (a FILETIME, as a string) makes a recorded PID an identity: a PID Windows reused for another
 * process never matches, so the stop never ends an unrelated process.
 */
export function listProcesses() {
  const r = run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    `Get-CimInstance Win32_Process | ForEach-Object { '{0},{1},{2},{3}' -f $_.ProcessId, $_.ParentProcessId, ${CIM_CREATED}, $_.Name }`]);
  return r.stdout.split(/\r?\n/).map((l) => /^(\d+),(\d+),(\d+),(.*)$/.exec(l.trim())).filter(Boolean)
    .map((m) => ({ pid: Number(m[1]), ppid: Number(m[2]), created: m[3], name: m[4] }));
}

/** This process and its ancestors: never matched as a leftover, never killed. */
function selfAndAncestors(procs) {
  const out = new Set([process.pid]);
  let cur = procs.find((p) => p.pid === process.pid);
  for (let i = 0; cur && i < 64; i += 1) {
    out.add(cur.ppid);
    cur = procs.find((p) => p.pid === cur.ppid && BigInt(p.created) <= BigInt(cur.created));
  }
  return out;
}

const normPath = (p) => String(p ?? '').replace(/\//g, '\\').replace(/\\{2,}/g, '\\').toLowerCase();
/** Image names whose command line pointing into our host folder marks them as part of our host. */
export const HOST_IMAGE_NAMES = ['code-tunnel.exe', 'cmd.exe', 'node.exe', 'copilot-runtime.exe', 'copilot.exe'];

/** True when `text` names `root` itself or a path inside it (not a sibling such as `<root>2`). */
function mentionsFolder(text, root) {
  const hay = normPath(text);
  const needle = normPath(root).replace(/\\$/, '');
  for (let i = hay.indexOf(needle); i !== -1; i = hay.indexOf(needle, i + 1)) {
    const next = hay[i + needle.length];
    if (next === undefined || next === '\\' || next === '"' || next === ' ' || next === "'") return true;
  }
  return false;
}

/**
 * Live processes that belong to the host folder `root`: an executable inside it (the downloaded
 * server's node.exe, copilot-runtime.exe), or one of HOST_IMAGE_NAMES whose command line names a
 * path in it (the supervisor's --user-data-dir and the cmd.exe that starts the server). Our own
 * process and its ancestors are never included. Executable paths and command lines are held in
 * memory only; the result has PID, parent PID, creation time, image name and how it matched.
 * Read-only.
 */
export function processesUnder(root, { exclude = [] } = {}) {
  if (!root) return [];
  const r = run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    `Get-CimInstance Win32_Process | ForEach-Object { '{0},{1},{2},{3},{4}' -f $_.ProcessId, $_.ParentProcessId, ${CIM_CREATED}, [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes([string]$_.ExecutablePath + [char]0 + [string]$_.CommandLine)), $_.Name }`]);
  const procs = r.stdout.split(/\r?\n/).map((l) => /^(\d+),(\d+),(\d+),([A-Za-z0-9+/=]*),(.*)$/.exec(l.trim())).filter(Boolean)
    .map((m) => {
      const [exe, cmd] = Buffer.from(m[4], 'base64').toString('utf8').split('\0');
      return { pid: Number(m[1]), ppid: Number(m[2]), created: m[3], name: m[5], exe, cmd };
    });
  const skip = new Set([...selfAndAncestors(procs), ...exclude]);
  const out = [];
  for (const p of procs) {
    if (skip.has(p.pid)) continue;
    const byExe = p.exe && mentionsFolder(p.exe, root);
    const byCmd = !byExe && HOST_IMAGE_NAMES.includes(String(p.name).toLowerCase()) && mentionsFolder(p.cmd, root);
    if (byExe || byCmd) out.push({ pid: p.pid, ppid: p.ppid, created: p.created, name: p.name, matchedBy: byExe ? 'executable in the host folder' : 'command line names the host folder' });
  }
  return out;
}

/**
 * The PIDs of one host's process tree, recorded as identities (PID plus creation time) as soon as
 * they are seen, so the stop can end every one of them by PID even after the supervisor has exited
 * and `taskkill /T` on its PID finds nothing (run 20261129T171145Z-P0-6: the runner died, the
 * supervisor ended with it, and cmd.exe, two node.exe and copilot-runtime.exe kept running).
 * refresh() adds: the given root PIDs, every descendant of a recorded process (by parent PID, never
 * older than its parent), and with `folder` the processes processesUnder(root) finds.
 */
export function createTreeTracker({ root = null } = {}) {
  const tracked = new Map();
  const add = (p, via) => {
    if (!tracked.has(p.pid)) tracked.set(p.pid, { pid: p.pid, ppid: p.ppid, name: p.name, created: p.created, via, firstSeen: new Date().toISOString() });
  };
  const same = (t, procs) => procs.find((p) => p.pid === t.pid && p.created === t.created) ?? null;
  return {
    root,
    tracked,
    refresh({ rootPids = [], procs = listProcesses(), folder = true } = {}) {
      const before = tracked.size;
      for (const pid of rootPids.filter((x) => Number.isInteger(x) && x > 0)) {
        const p = procs.find((x) => x.pid === pid);
        if (p) add(p, 'spawned or registry entry');
      }
      for (let grew = true; grew;) {
        grew = false;
        for (const p of procs) {
          if (tracked.has(p.pid) || p.pid === process.pid) continue;
          const parent = tracked.get(p.ppid);
          if (!parent || BigInt(p.created) < BigInt(parent.created)) continue;
          // The parent's PID now held by another process: only children older than that one are ours.
          const holder = procs.find((x) => x.pid === parent.pid);
          if (holder && holder.created !== parent.created && BigInt(p.created) >= BigInt(holder.created)) continue;
          add(p, 'descendant');
          grew = true;
        }
      }
      if (folder && root) for (const p of processesUnder(root)) add(p, p.matchedBy);
      return { added: tracked.size - before, total: tracked.size };
    },
    /** Recorded processes still alive as the same process (PID and creation time). */
    alive(procs = listProcesses()) {
      return [...tracked.values()].filter((t) => same(t, procs));
    },
    list() {
      return [...tracked.values()];
    },
  };
}

/** A blocking sleep, for the synchronous stop used in exit handlers. */
const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * Ends every recorded process that is still the same process, by PID (`taskkill /PID <pid> /T /F`),
 * picking up descendants started meanwhile, then verifies: nothing recorded is alive and nothing
 * else runs from the host folder. Synchronous, so it also works in an exit handler.
 */
export function endTrackedSync(tracker, { rounds = 3, waitMs = 700 } = {}) {
  const killedByPid = [];
  for (let i = 0; i < rounds; i += 1) {
    const procs = listProcesses();
    tracker.refresh({ procs, folder: true });
    const alive = tracker.alive(procs);
    if (!alive.length) break;
    for (const p of alive) {
      const r = run('taskkill', ['/PID', String(p.pid), '/T', '/F']);
      killedByPid.push({ pid: p.pid, name: p.name, taskkillExitCode: r.status });
    }
    sleepSync(waitMs);
  }
  const procs = listProcesses();
  const stillAlive = tracker.alive(procs).map(({ pid, name }) => ({ pid, name }));
  const leftInFolder = tracker.root ? processesUnder(tracker.root).map(({ pid, name, matchedBy }) => ({ pid, name, matchedBy })) : [];
  return { killedByPid, stillAlive, leftInFolder, verifiedAt: new Date().toISOString() };
}

/**
 * Before a host starts: live processes left in our own host folder by an earlier runner that was
 * killed hard (so it could not run its handlers), and a leftover token file. Reports them, ends
 * them by PID and deletes the token file. Only processes processesUnder(root) finds are touched:
 * never another host.
 */
export function endLeftoverHosts({ root, tokenFile = null }) {
  const found = processesUnder(root);
  const rec = { found: found.map(({ pid, ppid, name, matchedBy }) => ({ pid, ppid, name, matchedBy })), killedByPid: [], stillAlive: [], leftInFolder: [] };
  if (found.length) {
    const tracker = createTreeTracker({ root });
    const procs = listProcesses();
    for (const p of found) tracker.tracked.set(p.pid, { ...p, via: p.matchedBy, firstSeen: new Date().toISOString() });
    tracker.refresh({ procs, folder: false });
    Object.assign(rec, endTrackedSync(tracker));
  }
  rec.tokenFileFound = Boolean(tokenFile && existsSync(tokenFile));
  if (rec.tokenFileFound) rmSync(tokenFile, { force: true });
  rec.tokenFileDeleted = tokenFile ? !existsSync(tokenFile) : null;
  return rec;
}

/** Long option names in a command line, values dropped (lowercase, as CLI flags are; a token never matches). */
export const flagNamesOf = (commandLine) => [...new Set([...String(commandLine ?? '').matchAll(/(?<=^|[\s"])--[a-z][a-z0-9-]{1,40}(?==|[\s"]|$)/g)].map((m) => m[0]))];

/**
 * The long option names on each given process's command line (values dropped), read via CIM.
 * Command lines are held in memory only for this; nothing but the flag names is returned.
 */
export function processFlagNames(pids) {
  const ids = [...new Set(pids.filter((p) => Number.isInteger(p) && p > 0))];
  if (!ids.length) return {};
  const filter = ids.map((p) => `ProcessId=${p}`).join(' OR ');
  const r = run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    `Get-CimInstance Win32_Process -Filter '${filter}' | ForEach-Object { '{0},{1}' -f $_.ProcessId, [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes([string]$_.CommandLine)) }`]);
  const out = {};
  for (const line of r.stdout.split(/\r?\n/)) {
    const m = /^(\d+),([A-Za-z0-9+/=]*)$/.exec(line.trim());
    if (m) out[m[1]] = flagNamesOf(Buffer.from(m[2], 'base64').toString('utf8'));
  }
  return out;
}

/** rootPid and its descendants. */
export function processTree(rootPid, procs = listProcesses()) {
  if (!rootPid) return [];
  const out = [];
  const root = procs.find((p) => p.pid === rootPid);
  if (root) out.push(root);
  const queue = [rootPid];
  while (queue.length) {
    const parent = queue.shift();
    for (const p of procs) {
      if (p.ppid === parent && p.pid !== parent && !out.some((o) => o.pid === p.pid)) {
        out.push(p);
        queue.push(p.pid);
      }
    }
  }
  return out;
}

/**
 * Stops our host: `taskkill /PID <recorded PID> /T /F` (the PID and its own descendants, nothing
 * else) while the supervisor lives; then every process the tracker recorded (the spawned tree, the
 * registry entry's PID proved ours by the token, their descendants and anything running from the
 * host folder) that is still the same process is ended by PID, and the stop verifies that none
 * survives (endTrackedSync). Never `code agent kill` or `stop`. Deletes the token file.
 *
 * This relies on --foreground: a supervisor detaches by default (CLI help), and a detached one
 * would not be under our PID, so taskkill /T would miss it. The registry-entry PID is the fallback
 * for that case, and C1 step 4 records whether the entry's PID was in our tree. A forced kill
 * leaves the entry file behind in the host's own folder; the next run's token no longer matches it.
 * `code agent kill` stays unused: the staged 1.148.0 help shows `--user-data-dir` and
 * `--instance-id` for choosing a standalone host, but not what happens when the id matches nothing.
 */
export async function stopHost(host, { paths = null, entryPid = null, timeoutMs = 15_000, tracker = null } = {}) {
  const rec = { pid: host.pid, requestedAt: new Date().toISOString(), method: 'taskkill /PID <recorded PID> /T /F while the supervisor lives; then every recorded process of the tree that is still the same process (PID and creation time), by PID; then a check that nothing of the tree and nothing from the host folder survives' };
  const requested = Date.now();
  const t = tracker ?? createTreeTracker({ root: paths?.root ?? null });
  const procs = listProcesses();
  t.refresh({ rootPids: [host.pid, entryPid], procs });
  const aliveBefore = t.alive(procs);
  // Flag names only (values dropped): on 1.148.0 they showed how the supervisor starts its server.
  const flags = processFlagNames(aliveBefore.map((p) => p.pid));
  rec.treeBefore = t.list().map(({ pid, ppid, name, via }) => ({ pid, ppid, name, via, aliveAtStop: aliveBefore.some((a) => a.pid === pid), flags: flags[pid] ?? [] }));
  const supervisorAlive = aliveBefore.some((p) => p.pid === host.pid);
  rec.alreadyExited = Boolean(host.exitInfo) || !supervisorAlive;
  if (supervisorAlive) {
    const r = run('taskkill', ['/PID', String(host.pid), '/T', '/F']);
    rec.taskkillExitCode = r.status;
    await Promise.race([host.exited, sleep(timeoutMs)]);
    await sleep(500);
  } else {
    rec.taskkillSkipped = 'the supervisor had already exited, so taskkill /T on its PID would find nothing; its recorded children are ended by PID';
  }
  const end = endTrackedSync(t);
  rec.killedByPid = end.killedByPid;
  rec.survivorsKilled = end.killedByPid.map(({ pid, name }) => ({ pid, name }));
  rec.stillAlive = end.stillAlive;
  rec.leftInFolder = end.leftInFolder;
  rec.exitInfo = host.exitInfo;
  rec.stopMs = Date.now() - requested;
  host.child?.stdin?.destroy();
  host.rawLog?.end();
  if (paths) rec.tokenFileDeleted = deleteTokenFile(paths);
  return rec;
}

// ---------------------------------------------------------------- dry run and file listings

/** Relative path, size and modification time of every file under dir (no contents, no hashes). */
export function listFiles(dir) {
  const files = [];
  const walk = (d) => {
    let entries;
    try {
      entries = readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile()) {
        try {
          const st = statSync(full);
          files.push({ path: path.relative(dir, full).split(path.sep).join('/'), size: st.size, mtime: st.mtime.toISOString() });
        } catch {
          // vanished
        }
      }
    }
  };
  if (existsSync(dir)) walk(dir);
  return { exists: existsSync(dir), fileCount: files.length, totalBytes: files.reduce((n, f) => n + f.size, 0), files };
}

/**
 * Files under dir that contain `secret` (UTF-8 or UTF-16LE), as relative paths; the secret itself
 * is never returned or written. Used after a stop to see whether the host copied our connection
 * token into its own files (its registry entry holds it by design). Files larger than
 * maxFileBytes are counted, not read.
 */
export function filesContaining(dir, secret, { maxFileBytes = 64 * 1024 * 1024, maxTotalBytes = 1024 * 1024 * 1024 } = {}) {
  const out = { scanned: 0, skippedLarge: 0, truncated: false, bytesRead: 0, hits: [] };
  if (typeof secret !== 'string' || !secret || !existsSync(dir)) return out;
  const needles = [Buffer.from(secret, 'utf8'), Buffer.from(secret, 'utf16le')];
  const walk = (d) => {
    let entries;
    try {
      entries = readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (out.truncated) return;
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile()) {
        let size;
        try {
          size = statSync(full).size;
        } catch {
          continue;
        }
        if (size > maxFileBytes) {
          out.skippedLarge += 1;
          continue;
        }
        if (out.bytesRead + size > maxTotalBytes) {
          out.truncated = true;
          return;
        }
        try {
          const buf = readFileSync(full);
          out.bytesRead += buf.length;
          out.scanned += 1;
          if (needles.some((n) => buf.includes(n))) out.hits.push(path.relative(dir, full).split(path.sep).join('/'));
        } catch {
          // locked or vanished
        }
      }
    }
  };
  walk(dir);
  return out;
}

/** The lines a dry run prints for C1 steps 1 to 4 and the stop. Spawns nothing. */
export function describeC1(vscode, paths, { port = null, idleTimeoutS = HOST_CLI.idleTimeoutS.default, agentFolderEnv = false } = {}) {
  const cmd = buildHostCommand(vscode, paths, { port, idleTimeoutS, agentFolderEnv });
  const userData = vscode.userData?.dir ?? '%APPDATA%\\Code';
  const optInFlag = HOST_CLI.env.optIn.VSCODE_AGENT_FOLDER.flag;
  return [
    'C1 step 1: create (if missing)',
    ...hostDirKeys({ agentFolderEnv }).map((k) => `  ${paths[k]}`),
    `C1 step 2: write 32 random bytes, base64url, to ${paths.tokenFile}  (token [REDACTED]; held in memory, deleted at the end)`,
    `C1 step 3: spawn, cwd ${cmd.cwd}`,
    `  ${cmd.display}`,
    `  environment: + ${Object.entries(cmd.envSet).map(([k, v]) => `${k}=${v}`).join(' + ')}; - ${cmd.envRemove.join(', - ')}`,
    agentFolderEnv
      ? `  VSCODE_AGENT_FOLDER set (${optInFlag} given: the owner approved this undocumented variable, found in the CLI binary)`
      : `  VSCODE_AGENT_FOLDER not set (undocumented, found by reading strings in the CLI binary; only with ${optInFlag} after the owner approves it)`,
    '  stdin: a pipe that is never written; stdout and stderr: redacted to evidence/.raw/<runId>/host-output.jsonl',
    `  never passed: ${HOST_CLI.never.join(' ')}`,
    `  --foreground keeps the supervisor our child (it detaches by default); --idle-timeout ${idleTimeoutS} ends a host we lose track of`,
    'C1 step 4: poll for the registry entry whose token equals ours (compared in memory, then dropped):',
    `  first ${path.join(paths.userDataDir, 'agent-host', 'local-endpoint', 'entries')}\\*.json  (expected here: --user-data-dir homes the registry)`,
    `  then ${path.join(userData, 'agent-host', 'local-endpoint', 'entries')}\\*.json with type 'standalone'  (only to detect a host that ignores it; check fails)`,
    '  checks: entry in the host\'s own registry; endpoint tcp on loopback (no pipe option in the help); entry PID in our process tree',
    '  terms or a prompt in the output or in the supervisor\'s log file (which it names on its first line): nothing is answered; the text and its id are relayed, the host stopped, the run ends (exit 3); terms whose id is given with --owner-accepted-terms are recorded instead',
    'Tree: recorded as PID plus creation time at the spawn, at readiness and before sign-in (descendants by parent PID, and anything running from the host folder)',
    'Stop: record the flag names (values dropped) of every live process of the tree; taskkill /PID <recorded PID> /T /F while the supervisor lives; then every recorded process still the same process, by PID (also when the supervisor has exited); verify none survives and nothing runs from the host folder; delete the token file',
    `After the stop: the CLI's default folder (${DEFAULT_CLI_DATA_DIR}) must be unchanged; in the default agent folder (${DEFAULT_AGENT_FOLDER}) only the supervisor's own log may change (recorded as an observation naming the file), anything else fails; our token must be in no host file but its registry entry`,
  ];
}

/**
 * What changed in the default agent folder (%USERPROFILE%\.vscode-server) between two listings
 * (listFiles), and whether only the supervisor's own log did. logRelPath is the log's path
 * relative to that folder, from the supervisor's first output line; when the supervisor named no
 * log there, the name the 1.148.0 supervisor used (`cli/agent-host-<quality>.log`) is accepted.
 */
export function classifyAgentFolderChange(before, after, { logRelPath = null } = {}) {
  const key = (f) => f.path.toLowerCase();
  const was = new Map(before.files.map((f) => [key(f), f]));
  const now = new Map(after.files.map((f) => [key(f), f]));
  const added = after.files.filter((f) => !was.has(key(f))).map((f) => f.path);
  const removed = before.files.filter((f) => !now.has(key(f))).map((f) => f.path);
  const changed = after.files.filter((f) => was.has(key(f)) && (was.get(key(f)).size !== f.size || was.get(key(f)).mtime !== f.mtime)).map((f) => f.path);
  const touched = [...added, ...changed];
  const isLog = (p) => (logRelPath ? p.toLowerCase() === logRelPath.toLowerCase().replace(/\\/g, '/') : /^cli\/agent-host-[a-z]+\.log$/i.test(p));
  const unchanged = touched.length === 0 && removed.length === 0 && before.exists === after.exists;
  const onlySupervisorLog = !unchanged && removed.length === 0 && touched.length > 0 && touched.every(isLog);
  const log = touched.find(isLog) ?? null;
  const logBytes = log ? { before: was.get(log.toLowerCase())?.size ?? null, after: now.get(log.toLowerCase())?.size ?? null } : null;
  return { unchanged, onlySupervisorLog, log, logBytes, added, changed, removed, other: touched.filter((p) => !isLog(p)) };
}
