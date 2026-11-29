#!/usr/bin/env node
// Preflight P0, operator part: steps 1 to 5 of "Before the first run (preflight P0)" in
// docs/12-proof-of-concept-plan.md, the ones that need neither the owner nor a Copilot account.
//
//   node poc/preflight/p0.mjs                all operator steps, 1 to 5
//   node poc/preflight/p0.mjs --steps 1,4    re-record versions and agent CLI help (after a VS Code update)
//   node poc/preflight/p0.mjs --plan         print the steps and stop; runs nothing
//
// Evidence: poc/evidence/preflight/<runId>/ and poc/evidence/safety/<runId>/, redacted.
// Limits (docs/12, "Safety rules for the proof of concept"): starts, stops and connects to no
// agent host; the only `code` commands are `code --version`, `code agent --help` and
// `code agent <subcommand> --help` for each subcommand that help lists (`--help` is always the
// last argument, so `kill`, `stop` and the rest only print their help); registry entries are
// parsed in memory and only non-secret fields are kept; nothing under %USERPROFILE%\.copilot is
// written; the only registry value read is LongPathsEnabled. Step 1 also lists
// <install>\bin\copilot-shim\ (new with the 1.148.0 installer) and reads copilot.exe's version
// resource and signature with Get-Item and Get-AuthenticodeSignature; it never runs copilot. It writes only: a throwaway Git repository in the temp folder (deleted at
// once), the demo repository, poc/node_modules and poc/package-lock.json (only when the pinned
// package is missing), %LOCALAPPDATA%\co-team\poc\ and the evidence folders.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { generateDemoRepo } from '../demo/generate.mjs';
import { EvidenceWriter, helpTextForEvidence, newRunId, redact, registerSecret, scanTree } from '../lib/evidence.mjs';
import { findOnPath, run, runLauncher } from '../lib/exec.mjs';
import { inspectStagedUpdate } from '../lib/host.mjs';
import { DEMO_REPO_DIR, EVIDENCE_DIR, HOME, LOCAL_POC_DIR, POC_DIR, USER_COPILOT_DIR, vscodeUserDataDir } from '../lib/paths.mjs';
import { compareRegistryEntries, countEntries, describeRegistryComparison, listEndpointEntries } from '../lib/registry.mjs';
import { compareSnapshots, snapshotDir } from '../lib/snapshot.mjs';

const STEPS = {
  1: 'Versions: code, node and git; Windows build; pwsh and copilot on PATH; LongPathsEnabled; core.longpaths (global); git merge-tree --write-tree in a throwaway repository',
  2: 'Agent host registry: schema version, type, PID, liveness, protocol version, endpoint type (secret fields dropped on read)',
  3: 'Snapshot of %USERPROFILE%\\.copilot: relative path, size, modification time, SHA-256 (read-only)',
  4: 'Help of `code agent --help` and of `code agent <subcommand> --help` for every subcommand it lists (the read-only part of plan step 4)',
  5: 'Demo repository; @microsoft/agent-host-protocol 1.1.0 pinned with a lockfile; %LOCALAPPDATA%\\co-team\\poc\\ and its ACL',
};
const MIN_VSCODE = '1.148.0';
const MIN_NODE = '22.12.0';
const AHP = { name: '@microsoft/agent-host-protocol', version: '1.1.0' };
const AHP_EXPORTS = [['./client', 'AhpClient'], ['./ws', 'WebSocketTransport'], ['./hosts', 'MultiHostClient']];
const EXPECTED_AGENT_SUBCOMMANDS = ['host', 'ps', 'stop', 'kill', 'logs', 'endpoints'];
const EXPECTED_HOST_FLAGS = ['--new-instance', '--connection-token-file', '--user-data-dir', '--server-data-dir', '--foreground', '--cli-data-dir', '--idle-timeout', '--port'];

const cmpVersion = (a, b) => {
  const pa = String(a).split(/[.-]/).map(Number);
  const pb = String(b).split(/[.-]/).map(Number);
  for (let i = 0; i < 3; i += 1) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
};
const readJson = (file) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
};
const firstLine = (e) => String(e?.message ?? e).split(/\r?\n/)[0];

// ---------------------------------------------------------------- VS Code install (read-only)

function vscodeCli() {
  const cli = findOnPath('code').find((p) => !/\.ps1$/i.test(p)) ?? null;
  const installRoot = cli && /\\bin\\code\.cmd$/i.test(cli) ? path.dirname(path.dirname(cli)) : null;
  return { cli, installRoot };
}

/** Which version folder the launcher runs, and whether an update is staged. Reads files only. */
function readInstall(installRoot) {
  if (!installRoot) return null;
  const launcherTarget = (name) => {
    try {
      return /\\([0-9a-f]{6,})\\resources\\app\\out\\cli\.js/i.exec(readFileSync(path.join(installRoot, 'bin', name), 'utf8'))?.[1] ?? null;
    } catch {
      return null;
    }
  };
  const versionOf = (folder) => (folder ? readJson(path.join(installRoot, folder, 'resources', 'app', 'package.json'))?.version ?? null : null);
  const active = launcherTarget('code.cmd');
  // Pending only with updating_version, new_Code.exe, or a staged copy of another build; staged
  // copies identical to the installed files are leftovers (lib/host.mjs, inspectStagedUpdate).
  const s = inspectStagedUpdate(installRoot);
  const versionFolders = readdirSync(installRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory() && versionOf(d.name))
    .map((d) => ({ folder: d.name, version: versionOf(d.name) }))
    .sort((a, b) => cmpVersion(a.version, b.version));
  return {
    installRoot,
    activeFolder: active,
    activeVersion: versionOf(active),
    stagedUpdate: s?.pending
      ? { folder: s.stagedLauncherFolder, version: versionOf(s.stagedLauncherFolder), newCodeExePresent: s.newCodeExePresent, updatingVersionFile: s.updatingVersion, stagedFiles: s.stagedFiles, reasons: s.reasons }
      : null,
    stagedLeftovers: s?.leftovers ?? [],
    stagedLeftoversNote: s?.leftovers?.length ? 'Byte-identical to the installed files (new_code.cmd also runs the installed version folder): leftovers of an applied update, not a pending update. Never run.' : undefined,
    versionFolders,
  };
}

/**
 * bin\copilot-shim\ (first seen after the 1.148.0 installer, 2026-11-29): file names, sizes and
 * times, the version resource and Authenticode status of copilot.exe, and whether the folder is on
 * PATH. Reads only; nothing in it is ever run.
 */
function readCopilotShim(installRoot) {
  if (!installRoot) return null;
  const dir = path.join(installRoot, 'bin', 'copilot-shim');
  if (!existsSync(dir)) return { dir, exists: false };
  const files = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isFile()).map((d) => {
    const st = statSync(path.join(dir, d.name));
    return { name: d.name, size: st.size, mtime: st.mtime.toISOString() };
  });
  const norm = (p) => p.replace(/^"|"$/g, '').replace(/[\\/]+$/, '').toLowerCase();
  const onPath = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean).some((p) => norm(p) === norm(dir));
  let exe = null;
  const exePath = path.join(dir, 'copilot.exe');
  if (existsSync(exePath) && /^[\w\\:. ()-]+$/.test(exePath)) {
    const r = run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      `$i = (Get-Item -LiteralPath '${exePath}').VersionInfo; $s = Get-AuthenticodeSignature -LiteralPath '${exePath}'; [pscustomobject]@{ fileVersion = $i.FileVersion; productVersion = $i.ProductVersion; fileDescription = $i.FileDescription; productName = $i.ProductName; companyName = $i.CompanyName; signature = [string]$s.Status; signer = [string]$s.SignerCertificate.Subject } | ConvertTo-Json -Compress`]);
    try {
      exe = JSON.parse(r.stdout.trim());
    } catch {
      exe = { error: `version read failed (exit ${r.status})` };
    }
  }
  return { dir, exists: true, files, copilotExe: exe, folderOnPath: onPath, copilotOnPath: findOnPath('copilot'), note: 'Read only (listing, version resource, signature); never run.' };
}

function vscodeVersion(ctx) {
  if (ctx.vscodeVersion !== undefined) return ctx.vscodeVersion;
  if (!ctx.vscode.cli) return (ctx.vscodeVersion = { ok: false, error: 'code is not on PATH' });
  const r = runLauncher(ctx.vscode.cli, ['--version']);
  const [version, commit, arch] = r.stdout.trim().split(/\r?\n/);
  ctx.vscodeVersion = { command: 'code --version', ok: r.ok, exitCode: r.status, version: version ?? null, commit: commit ?? null, arch: arch ?? null };
  return ctx.vscodeVersion;
}

// ---------------------------------------------------------------- step 1

function testMergeTree() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'coteam-p0-merge-tree-'));
  const git = (...args) => run('git', ['-C', dir, '-c', 'user.name=co-team PoC', '-c', 'user.email=poc@co-team.invalid', ...args]);
  const must = (r) => {
    if (!r.ok) throw new Error(r.stderr.trim() || r.error || 'git failed');
    return r;
  };
  const out = { where: 'throwaway repository in the temp folder' };
  try {
    must(git('init', '-q', '-b', 'main'));
    writeFileSync(path.join(dir, 'f.txt'), 'one\ntwo\nthree\n');
    must(git('add', 'f.txt'));
    must(git('commit', '-q', '-m', 'base'));
    const branch = (name, file, content) => {
      must(git('checkout', '-q', '-b', name, 'main'));
      writeFileSync(path.join(dir, file), content);
      must(git('add', file));
      must(git('commit', '-q', '-m', name));
    };
    branch('a', 'a.txt', 'a\n');
    branch('b', 'b.txt', 'b\n');
    branch('c', 'f.txt', 'one\nc\nthree\n');
    branch('d', 'f.txt', 'one\nd\nthree\n');
    const clean = git('merge-tree', '--write-tree', 'a', 'b');
    const conflict = git('merge-tree', '--write-tree', '--name-only', 'c', 'd');
    // With --name-only the output is: tree id, conflicted file names, a blank line, messages.
    const conflictLines = conflict.stdout.split(/\r?\n/);
    const blank = conflictLines.indexOf('', 1);
    out.clean = { command: 'git merge-tree --write-tree a b', exitCode: clean.status, treeId: /^[0-9a-f]{40,64}$/.exec(clean.stdout.trim())?.[0] ?? null };
    out.conflict = {
      command: 'git merge-tree --write-tree --name-only c d',
      exitCode: conflict.status,
      treeId: /^[0-9a-f]{40,64}$/.exec(conflictLines[0] ?? '')?.[0] ?? null,
      conflictedFiles: conflictLines.slice(1, blank === -1 ? undefined : blank).filter(Boolean),
      reportsConflict: /CONFLICT/.test(conflict.stdout),
    };
    out.supported = clean.status === 0 && Boolean(out.clean.treeId) && conflict.status === 1 && out.conflict.reportsConflict;
  } catch (e) {
    out.error = firstLine(e);
    out.supported = false;
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
    out.deleted = !existsSync(dir);
  }
  return out;
}

function step1(ctx) {
  const v = { recordedAt: new Date().toISOString() };
  v.vscode = { cli: ctx.vscode.cli, ...vscodeVersion(ctx), install: readInstall(ctx.vscode.installRoot), copilotShim: readCopilotShim(ctx.vscode.installRoot) };

  const node = run('node', ['--version']);
  v.node = { command: 'node --version', onPath: node.stdout.trim() || null, runningThisScript: process.version };

  const git = run('git', ['--version'], { cwd: os.tmpdir() });
  v.git = { command: 'git --version', output: git.stdout.trim(), version: /git version (\S+)/.exec(git.stdout)?.[1] ?? null };
  ctx.gitVersion = v.git.version;

  const ver = run('cmd.exe', ['/d', '/c', 'ver']);
  v.windows = { command: 'ver', output: ver.stdout.trim(), build: /Version ([\d.]+)/.exec(ver.stdout)?.[1] ?? null, arch: os.arch() };

  v.onPath = Object.fromEntries(['pwsh', 'copilot'].map((name) => {
    const matches = findOnPath(name);
    return [name, { onPath: matches.length > 0, matches }];
  }));

  const key = 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\FileSystem';
  const reg = run('reg', ['query', key, '/v', 'LongPathsEnabled']);
  const hex = /LongPathsEnabled\s+REG_DWORD\s+0x([0-9a-f]+)/i.exec(reg.stdout)?.[1];
  v.longPaths = { command: `reg query ${key} /v LongPathsEnabled`, valuePresent: hex !== undefined, LongPathsEnabled: hex === undefined ? null : parseInt(hex, 16) };

  const gl = run('git', ['config', '--global', '--get', 'core.longpaths'], { cwd: os.tmpdir() });
  v.gitGlobal = { command: 'git config --global --get core.longpaths', 'core.longpaths': gl.status === 0 ? gl.stdout.trim() : gl.status === 1 ? 'unset' : `error (exit ${gl.status})` };

  v.mergeTreeWriteTree = testMergeTree();
  ctx.out.writeJson('versions.json', v);

  const vs = v.vscode.version;
  const staged = v.vscode.install?.stagedUpdate;
  const leftovers = v.vscode.install?.stagedLeftovers ?? [];
  ctx.check('P0-01-vscode-version', `${MIN_VSCODE} or later (owner updates in step 4)`,
    `${vs ?? 'unknown'}${staged ? `; an update is pending: ${staged.reasons.join('; ')}` : ''}${leftovers.length ? `; leftover staged copies identical to the installed files (not an update): ${leftovers.join(', ')}` : ''}`,
    vs && cmpVersion(vs, MIN_VSCODE) >= 0, 'versions.json#vscode');
  const shim = v.vscode.copilotShim;
  if (shim?.exists) {
    ctx.check('P0-01-copilot-shim', 'recorded, read only (bin\\copilot-shim, never run)',
      `${shim.files.map((f) => `${f.name} ${f.size} bytes`).join(', ')}; copilot.exe ${shim.copilotExe?.fileVersion ?? '?'} "${shim.copilotExe?.fileDescription ?? '?'}", signature ${shim.copilotExe?.signature ?? '?'}; folder on PATH ${shim.folderOnPath}; copilot resolves on PATH ${shim.copilotOnPath.length > 0}`,
      true, 'versions.json#vscode.copilotShim');
  }
  const nodeV = v.node.onPath?.replace(/^v/, '');
  ctx.check('P0-01-node-version', `${MIN_NODE} or later`, v.node.onPath ?? 'not found', nodeV && cmpVersion(nodeV, MIN_NODE) >= 0, 'versions.json#node');
  ctx.check('P0-01-git-version', 'recorded', v.git.version ?? 'not found', Boolean(v.git.version), 'versions.json#git');
  ctx.check('P0-01-windows-build', 'recorded', v.windows.build ?? 'unknown', Boolean(v.windows.build), 'versions.json#windows');
  ctx.check('P0-01-pwsh', 'recorded (absent until owner step 9)', v.onPath.pwsh.onPath ? 'on PATH' : 'not on PATH', true, 'versions.json#onPath');
  ctx.check('P0-01-copilot-cli', 'recorded (not needed)', v.onPath.copilot.onPath ? 'on PATH' : 'not on PATH', true, 'versions.json#onPath');
  ctx.check('P0-01-long-paths-os', 'LongPathsEnabled = 0 (left off at OS level)', String(v.longPaths.LongPathsEnabled ?? 'value absent'),
    (v.longPaths.LongPathsEnabled ?? 0) === 0, 'versions.json#longPaths');
  ctx.check('P0-01-core-longpaths-global', 'unset at global scope', v.gitGlobal['core.longpaths'], v.gitGlobal['core.longpaths'] === 'unset', 'versions.json#gitGlobal');
  const mt = v.mergeTreeWriteTree;
  ctx.check('P0-01-merge-tree-write-tree', 'clean merge exits 0 with a tree id; conflicting merge exits 1 naming the file; throwaway repository deleted',
    mt.error ? `error: ${mt.error}` : `clean exit ${mt.clean.exitCode}, conflict exit ${mt.conflict.exitCode} (${mt.conflict.conflictedFiles.join(', ')}), deleted ${mt.deleted}`,
    mt.supported && mt.deleted, 'versions.json#mergeTreeWriteTree');
}

// ---------------------------------------------------------------- step 2

function step2(ctx) {
  const reg = listEndpointEntries(ctx.userData.dir, registerSecret);
  const counts = countEntries(reg.entries);
  ctx.out.writeJson('registry.json', {
    recordedAt: new Date().toISOString(),
    userDataDir: ctx.userData.dir,
    userDataDirRule: ctx.userData.rule,
    keptFields: ['schemaVersion', 'type', 'pid', 'pidAlive', 'protocolVersion', 'endpointType', 'file (id: SHA-256 of the file name, first 16 hex; bytes; sha256: of the content, first 16 hex; modifiedAt)'],
    note: 'Parsed in memory; secret fields and the endpoint address were dropped on read; the file name is kept only as a hash. pidAlive means a process with that PID exists (a reused PID can look alive). Nothing was connected to.',
    ...reg,
    counts,
  });
  const summary = Object.entries(counts.byType).map(([t, c]) => `${t}: ${c.alive} alive, ${c.dead} dead`).join('; ');
  ctx.check('P0-02-registry-listed', 'entries listed with secret fields dropped on read; nothing connected to',
    reg.entriesDirExists ? `${counts.total} entries (${summary || 'none'})` : 'entries folder absent', true, 'registry.json');
}

// ---------------------------------------------------------------- step 3

async function step3(ctx) {
  const snap = await snapshotDir(USER_COPILOT_DIR);
  ctx.out.writeJson('copilot-snapshot.json', snap);
  ctx.check('P0-03-copilot-snapshot', 'every file hashed, or the folder recorded as absent',
    snap.exists ? `${snap.fileCount} files, ${snap.totalBytes} bytes, ${snap.links.length} links, ${snap.errors.length} errors` : 'folder absent',
    !snap.exists || snap.errors.length === 0, 'copilot-snapshot.json');
  return snap;
}

// ---------------------------------------------------------------- step 4

const parseSubcommands = (help) => {
  const lines = help.split(/\r?\n/);
  const start = lines.findIndex((l) => /^Commands:/.test(l.trim()));
  if (start === -1) return [];
  const names = [];
  for (const l of lines.slice(start + 1)) {
    if (!l.trim()) break;
    const m = /^\s{2,}([a-z][\w-]*)\b/.exec(l);
    if (m && m[1] !== 'help') names.push(m[1]);
  }
  return names;
};
const parseFlags = (help) => [...new Set([...help.matchAll(/^\s+(?:-\w,\s+)?(--[a-z0-9][a-z0-9-]*)/gm)].map((m) => m[1]))];

function step4(ctx) {
  if (!ctx.vscode.cli) throw new Error('code is not on PATH');
  const vs = vscodeVersion(ctx);
  const capture = (args) => {
    // Only help is ever asked for: --help is the last argument of every command run here.
    if (args.at(-1) !== '--help' || args.slice(0, -1).some((a) => a.startsWith('-'))) throw new Error(`refusing to run code ${args.join(' ')}`);
    const r = runLauncher(ctx.vscode.cli, args);
    return { r, text: `$ code ${args.join(' ')}\n# VS Code ${vs.version ?? 'unknown'}, exit ${r.status}\n\n${r.stdout}${r.stderr ? `\n[stderr]\n${r.stderr}` : ''}` };
  };
  const agent = capture(['agent', '--help']);
  ctx.out.writeText('code-agent-help.txt', helpTextForEvidence(agent.text));
  const subcommands = parseSubcommands(agent.r.stdout);
  // Every listed subcommand's help, host first (as recorded before) and then the others, so the
  // installed text can be compared with the staged build's in evidence/preflight/staged-*/.
  const helps = {};
  for (const sub of ['host', ...subcommands.filter((s) => s !== 'host')]) {
    if (!/^[a-z][a-z-]*$/.test(sub)) continue;
    helps[sub] = capture(['agent', sub, '--help']);
    ctx.out.writeText(`code-agent-${sub}-help.txt`, helpTextForEvidence(helps[sub].text));
  }
  const host = helps.host;
  const flags = parseFlags(host.r.stdout);
  const cli = {
    recordedAt: new Date().toISOString(),
    vscodeVersion: vs.version ?? null,
    commands: { 'code agent --help': agent.r.status, ...Object.fromEntries(Object.entries(helps).map(([s, h]) => [`code agent ${s} --help`, h.r.status])) },
    agentSubcommands: subcommands,
    hostFlags: flags,
    missingSubcommands: EXPECTED_AGENT_SUBCOMMANDS.filter((s) => !subcommands.includes(s)),
    newSubcommands: subcommands.filter((s) => !EXPECTED_AGENT_SUBCOMMANDS.includes(s)),
    missingHostFlags: EXPECTED_HOST_FLAGS.filter((f) => !flags.includes(f)),
    subcommandFlags: Object.fromEntries(Object.entries(helps).filter(([s]) => s !== 'host').map(([s, h]) => [s, parseFlags(h.r.stdout)])),
    expectedFrom: 'docs/12-proof-of-concept-plan.md, "Integration mechanisms to investigate" and common procedure C1',
  };
  ctx.out.writeJson('code-agent-cli.json', cli);
  const allHelpOk = Object.values(helps).every((h) => h.r.ok);
  ctx.check('P0-04-agent-help-recorded', 'help of code agent and of each listed subcommand recorded, exit 0',
    `code agent exit ${agent.r.status}; ${Object.entries(helps).map(([s, h]) => `${s} ${h.r.status}`).join(', ')} on VS Code ${vs.version}`, agent.r.ok && allHelpOk, 'code-agent-help.txt, code-agent-<subcommand>-help.txt');
  ctx.check('P0-04-agent-subcommands', EXPECTED_AGENT_SUBCOMMANDS.join(', '),
    `${cli.missingSubcommands.length ? `missing ${cli.missingSubcommands.join(', ')}` : 'all present'}${cli.newSubcommands.length ? `; also listed (never run, help recorded): ${cli.newSubcommands.join(', ')}` : ''}`, cli.missingSubcommands.length === 0, 'code-agent-cli.json');
  ctx.check('P0-04-host-flags', `${EXPECTED_HOST_FLAGS.join(', ')} (C1)`,
    cli.missingHostFlags.length ? `missing ${cli.missingHostFlags.join(', ')} on VS Code ${vs.version}` : 'all present', cli.missingHostFlags.length === 0, 'code-agent-cli.json');
}

// ---------------------------------------------------------------- step 5

function dirSize(dir) {
  let total = 0;
  for (const d of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, d.name);
    total += d.isDirectory() ? dirSize(full) : statSync(full).size;
  }
  return total;
}

async function ensureDependency() {
  const manifest = readJson(path.join(POC_DIR, 'package.json'));
  const installedManifest = path.join(POC_DIR, 'node_modules', ...AHP.name.split('/'), 'package.json');
  const lockFile = path.join(POC_DIR, 'package-lock.json');
  const out = { package: AHP.name, pinnedInPackageJson: manifest?.dependencies?.[AHP.name] ?? null };

  if (readJson(installedManifest)?.version === AHP.version && existsSync(lockFile)) {
    out.install = { ran: false, reason: 'already installed at the pinned version with a lockfile; nothing downloaded' };
  } else {
    const npm = findOnPath('npm').find((p) => /\.cmd$/i.test(p));
    if (!npm) throw new Error('npm.cmd is not on PATH');
    const args = ['install', '--ignore-scripts', '--no-audit', '--no-fund'];
    const r = runLauncher(npm, args, { cwd: POC_DIR, timeout: 600_000 });
    out.install = { ran: true, ranAt: new Date().toISOString(), command: `npm ${args.join(' ')}`, cwd: POC_DIR, exitCode: r.status, output: `${r.stdout}\n${r.stderr}`.trim().split(/\r?\n/).slice(-8) };
  }

  const lock = readJson(lockFile);
  const entry = lock?.packages?.[`node_modules/${AHP.name}`];
  const installed = readJson(installedManifest);
  out.installedVersion = installed?.version ?? null;
  out.lockfile = {
    present: Boolean(lock),
    lockfileVersion: lock?.lockfileVersion ?? null,
    version: entry?.version ?? null,
    resolved: entry?.resolved ?? null,
    integrityRecorded: Boolean(entry?.integrity),
    packages: Object.keys(lock?.packages ?? {}).filter(Boolean),
  };
  out.installedBytes = installed ? dirSize(path.dirname(installedManifest)) : null;
  out.exportSubpaths = Object.keys(installed?.exports ?? {});
  out.namedExports = [];
  for (const [subpath, name] of AHP_EXPORTS) {
    try {
      const mod = await import(`${AHP.name}/${subpath.slice(2)}`);
      out.namedExports.push({ subpath, name, present: typeof mod[name] === 'function' });
    } catch (e) {
      out.namedExports.push({ subpath, name, present: false, error: e.code ?? firstLine(e) });
    }
  }
  out.copilotSdkInstalled = existsSync(path.join(POC_DIR, 'node_modules', '@microsoft', 'copilot-sdk'));
  return out;
}

/** Parses `icacls <dir>`, which only displays the ACL. The current user is shown as <current user>. */
function readAcl(dir) {
  const r = run('icacls', [dir]);
  const me = `${process.env.USERDOMAIN}\\${process.env.USERNAME}`.toLowerCase();
  const aces = [];
  for (const raw of r.stdout.split(/\r?\n/)) {
    let line = raw.trim();
    if (line.toLowerCase().startsWith(dir.toLowerCase())) line = line.slice(dir.length).trim();
    const m = /^(.+?):((?:\([^)]*\))+)$/.exec(line);
    if (!m) continue;
    const principal = m[1].trim();
    const cls = principal.toLowerCase() === me ? 'current user'
      : /^NT AUTHORITY\\SYSTEM$/i.test(principal) ? 'SYSTEM'
        : /^BUILTIN\\Administrators$/i.test(principal) ? 'Administrators' : 'other';
    aces.push({ principal: cls === 'current user' ? '<current user>' : principal, class: cls, rights: m[2], inherited: m[2].includes('(I)') });
  }
  return { exitCode: r.status, aces };
}

function localPocAcl() {
  const existed = existsSync(LOCAL_POC_DIR);
  mkdirSync(LOCAL_POC_DIR, { recursive: true }); // no explicit ACL: it inherits from the profile
  const { exitCode, aces } = readAcl(LOCAL_POC_DIR);
  // For an inherited principal other than the user, SYSTEM and Administrators, name the
  // nearest ancestor (up to %USERPROFILE%) that grants it explicitly.
  const parents = new Map();
  for (const ace of aces.filter((a) => a.class === 'other' && a.inherited)) {
    for (let dir = path.dirname(LOCAL_POC_DIR); dir.length >= HOME.length && dir !== path.dirname(dir); dir = path.dirname(dir)) {
      if (!parents.has(dir)) parents.set(dir, readAcl(dir).aces);
      if (parents.get(dir).some((a) => a.principal === ace.principal && !a.inherited)) {
        ace.grantedExplicitlyOn = dir;
        break;
      }
    }
  }
  return {
    recordedAt: new Date().toISOString(),
    path: LOCAL_POC_DIR,
    createdByThisRun: !existed,
    explicitAclSet: false,
    command: 'icacls <path> (display only)',
    exitCode,
    aces,
    onlyUserSystemAdministrators: aces.length > 0 && aces.every((a) => a.class !== 'other'),
    note: 'A principal of class "other" is a finding for docs/10-security-and-enterprise.md (local persistence); S-1-15-3-* SIDs are app container capability SIDs.',
  };
}

async function step5(ctx) {
  try {
    const demo = generateDemoRepo({ target: DEMO_REPO_DIR });
    ctx.out.writeJson('demo-repo.json', { recordedAt: new Date().toISOString(), ...demo });
    const t = demo.tests;
    ctx.check('P0-05-demo-repo', 'at %USERPROFILE%\\.ct\\poc\\demo: clean, no remote, repo-local PoC identity and core.longpaths=true, PROJ canary in AGENTS.md, node --test passes',
      `${demo.action}; HEAD ${demo.head.slice(0, 12)} on ${demo.branch}; clean ${demo.clean}; remotes ${demo.remotes}; core.longpaths ${demo.localConfig['core.longpaths']}; tests ${t.pass} pass, ${t.fail} fail`,
      demo.clean && demo.remotes === 0 && demo.localConfig['core.longpaths'] === 'true' && demo.localConfig['user.email'] && demo.canaryInAgentsMd && t.exitCode === 0 && t.fail === 0,
      'demo-repo.json');
  } catch (e) {
    ctx.check('P0-05-demo-repo', 'demo repository generated or verified', `error: ${firstLine(e)}`, false, null);
  }

  try {
    const dep = await ensureDependency();
    ctx.out.writeJson('dependencies.json', { recordedAt: new Date().toISOString(), ...dep });
    ctx.ahpVersion = dep.installedVersion;
    ctx.check('P0-05-ahp-package', `${AHP.name} ${AHP.version} pinned exactly, with a lockfile, installed with --ignore-scripts; @microsoft/copilot-sdk not installed`,
      `package.json ${dep.pinnedInPackageJson}; installed ${dep.installedVersion}; lock ${dep.lockfile.version} (v${dep.lockfile.lockfileVersion}, ${dep.lockfile.packages.length} package); install ${dep.install.ran ? `ran, exit ${dep.install.exitCode}` : 'not needed'}; copilot-sdk installed ${dep.copilotSdkInstalled}`,
      dep.pinnedInPackageJson === AHP.version && dep.installedVersion === AHP.version && dep.lockfile.version === AHP.version && !dep.copilotSdkInstalled,
      'dependencies.json');
    const missing = dep.namedExports.filter((x) => !x.present);
    ctx.check('P0-05-ahp-exports', AHP_EXPORTS.map(([s, n]) => `${n} from ${s}`).join('; '),
      missing.length ? `missing ${missing.map((x) => `${x.name} from ${x.subpath}`).join(', ')}` : 'all present', missing.length === 0, 'dependencies.json#namedExports');
  } catch (e) {
    ctx.check('P0-05-ahp-package', `${AHP.name} ${AHP.version} installed`, `error: ${firstLine(e)}`, false, null);
  }

  const acl = localPocAcl();
  ctx.out.writeJson('acl.json', acl);
  const classes = [...new Set(acl.aces.map((a) => a.class))].join(', ');
  const others = acl.aces.filter((a) => a.class === 'other');
  const sources = [...new Set(others.map((a) => a.grantedExplicitlyOn).filter(Boolean))];
  ctx.check('P0-05-local-poc-acl', 'only the current user, SYSTEM and Administrators, inherited from the profile',
    `${classes || `icacls exit ${acl.exitCode}`}${others.length ? `; finding: ${others.length} ACE(s) for another principal, inherited${sources.length ? ` from ${sources.join(', ')}` : ''}` : ''}`,
    acl.onlyUserSystemAdministrators, 'acl.json');
}

// ---------------------------------------------------------------- main

const STEP_FNS = { 1: step1, 2: step2, 3: step3, 4: step4, 5: step5 };

function parseArgs(argv) {
  const opts = { steps: [1, 2, 3, 4, 5] };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--plan') opts.plan = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--steps' || a.startsWith('--steps=')) {
      const list = a === '--steps' ? argv[++i] : a.slice('--steps='.length);
      opts.steps = [...new Set(String(list).split(',').map((s) => Number(s.trim())))].sort();
      if (!opts.steps.length || opts.steps.some((n) => !STEP_FNS[n])) throw new Error('--steps takes a comma-separated subset of 1,2,3,4,5');
    } else throw new Error(`unknown argument: ${a}`);
  }
  return opts;
}

function printPlan(steps) {
  console.log('Preflight P0, operator steps (docs/12-proof-of-concept-plan.md). Connects to nothing; sends no turns (turn budget 0).');
  for (const n of steps) console.log(`  ${n}  ${STEPS[n]}`);
  console.log('Steps 6 to 10 need the owner; see poc/README.md.');
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log('Usage: node poc/preflight/p0.mjs [--steps 1,2,3,4,5] [--plan]');
    return 0;
  }
  if (opts.plan) {
    printPlan(opts.steps);
    return 0;
  }

  const runId = newRunId('P0', path.join(EVIDENCE_DIR, 'preflight'));
  const out = new EvidenceWriter(path.join(EVIDENCE_DIR, 'preflight', runId));
  const safety = new EvidenceWriter(path.join(EVIDENCE_DIR, 'safety', runId));
  const checks = [];
  const vscode = vscodeCli();
  const ctx = {
    out,
    vscode,
    userData: vscodeUserDataDir(vscode.installRoot),
    check(id, expected, observed, ok, artefact) {
      checks.push({ id, expected, observed: String(observed), result: ok === 'inconclusive' ? 'inconclusive' : ok ? 'pass' : 'fail', artefact });
    },
  };
  const startedAt = new Date().toISOString();
  console.log(`P0 run ${runId}, steps ${opts.steps.join(',')}`);

  // Safety baseline: the other hosts and the VS Code version this run starts with.
  const launcherBefore = readInstall(vscode.installRoot)?.activeFolder ?? null;
  const hostsBefore = listEndpointEntries(ctx.userData.dir, registerSecret);
  safety.writeJson('hosts-before.json', { takenAt: startedAt, entries: hostsBefore.entries, counts: countEntries(hostsBefore.entries) });

  const errors = [];
  let copilotBefore = null;
  for (const n of opts.steps) {
    console.log(`  step ${n}: ${STEPS[n]}`);
    try {
      const r = await STEP_FNS[n](ctx);
      if (n === 3) copilotBefore = r;
    } catch (e) {
      errors.push({ step: n, error: firstLine(e) });
      ctx.check(`P0-0${n}-step`, 'step completes', `error: ${firstLine(e)}`, false, null);
    }
  }

  // Safety after the run.
  const hostsAfter = listEndpointEntries(ctx.userData.dir, registerSecret);
  // Compared by entry file (id, size, content hash); a PID turning alive or dead is an observation.
  const cmp = compareRegistryEntries(hostsBefore.entries, hostsAfter.entries);
  safety.writeJson('hosts-after.json', { takenAt: new Date().toISOString(), entries: hostsAfter.entries, counts: countEntries(hostsAfter.entries), comparison: cmp });
  const otherHostsUnchanged = cmp.unchanged;
  ctx.check('P0-S-hosts-unchanged', 'agent host registry: no entry file added, removed or changed between the start and the end of the run (name id, size, content hash); a change of a PID\'s liveness is only an observation', describeRegistryComparison(cmp),
    otherHostsUnchanged, `../../safety/${runId}/hosts-after.json`);

  let copilotFolderUnchanged = null;
  if (copilotBefore) {
    const after = await snapshotDir(USER_COPILOT_DIR);
    const diff = compareSnapshots(copilotBefore, after);
    safety.writeJson('copilot-after.json', { before: `preflight/${runId}/copilot-snapshot.json`, ...diff, snapshot: after });
    copilotFolderUnchanged = diff.unchanged;
    ctx.check('P0-S-copilot-unchanged', '%USERPROFILE%\\.copilot unchanged between step 3 and the end of the run',
      diff.unchanged ? 'unchanged' : `added ${diff.added.length}, removed ${diff.removed.length}, changed ${diff.changed.length}`,
      diff.unchanged, `../../safety/${runId}/copilot-after.json`);
  }

  const launcherAfter = readInstall(vscode.installRoot)?.activeFolder ?? null;
  const valid = launcherBefore === launcherAfter;
  ctx.check('P0-S-vscode-unchanged', 'VS Code launcher target unchanged during the run (run validity)', valid ? `unchanged (${launcherAfter})` : `${launcherBefore} -> ${launcherAfter}`, valid, null);

  const writeRecords = (scan) => {
    const allChecks = scan
      ? [...checks, { id: 'P0-S-token-scan', expected: '0 token-like hits in poc/evidence (excluding .raw)', observed: `${scan.totalHits} hits in ${scan.filesScanned} files`, result: scan.totalHits === 0 ? 'pass' : 'fail', artefact: `../../safety/${runId}/token-scan.json` }]
      : checks;
    out.writeJson('checks.json', allChecks);
    out.writeJson('run.json', {
      experiment: 'P0',
      runId,
      route: null,
      account: null,
      steps: opts.steps,
      startedAt,
      finishedAt: new Date().toISOString(),
      versions: { vscode: ctx.vscodeVersion?.version ?? null, ahpPackage: ctx.ahpVersion ?? null, protocol: null, node: process.versions.node, git: ctx.gitVersion ?? null },
      valid,
      result: allChecks.some((c) => c.result === 'fail') ? 'fail' : 'pass',
      failedChecks: allChecks.filter((c) => c.result === 'fail').map((c) => c.id),
      turns: 0,
      tokens: { input: 0, output: 0 },
      safety: { copilotFolderUnchanged, tokenScanHits: scan?.totalHits ?? null, otherHostsUnchanged },
      errors,
      artefacts: { preflight: out.files, safety: [...new Set([...safety.files, 'token-scan.json'])] },
    });
    return allChecks;
  };

  writeRecords(null);
  const scan = scanTree(EVIDENCE_DIR);
  safety.writeJson('token-scan.json', scan);
  const finalChecks = writeRecords(scan);

  console.log(`\nEvidence: poc/evidence/preflight/${runId}/ and poc/evidence/safety/${runId}/`);
  for (const c of finalChecks) console.log(redact(`  ${c.result.padEnd(12)} ${c.id.padEnd(30)} ${c.observed}`));
  return errors.length || scan.totalHits ? 1 : 0;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (e) => {
    console.error(`p0.mjs: ${firstLine(e)}`);
    process.exitCode = 1;
  },
);
