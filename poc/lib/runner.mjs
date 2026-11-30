// Run scaffolding shared by the preflight steps that start a host (p0-step6.mjs, p0-step8.mjs)
// and, later, the experiments: run folder and id, checks, the safety records before and after a
// run, and run.json / checks.json in the record formats of docs/12-proof-of-concept-plan.md
// ("Expected evidence"). Built on lib/evidence.mjs, lib/registry.mjs and lib/snapshot.mjs.
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { EvidenceWriter, VSCODE_SERVER_FOLDER, maskListedSessionIds, newRunId, redact, registerSecret, scanTree } from './evidence.mjs';
import { listProcesses } from './host.mjs';
import { EVIDENCE_DIR, POC_DIR, USER_COPILOT_DIR } from './paths.mjs';
import { compareRegistryEntries, countEntries, describeRegistryComparison, listEndpointEntries } from './registry.mjs';
import { compareSnapshots, snapshotDir } from './snapshot.mjs';

export const firstLine = (e) => String(e?.message ?? e).split(/\r?\n/)[0];
const readJson = (file) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
};

/**
 * Host output made safe for committed evidence: redacted, and with pipe paths, tkn= values,
 * the token field name and long base64-like strings removed (the token scan's own rules). The
 * query parameter is written `<tkn>=[REDACTED]`, as in help text, so the scan's tkn-parameter
 * rule keeps meaning "a real address leaked" (the 1.148.0 supervisor prints its address with the
 * token on stdout, run 20261129T145444Z-P0-4).
 */
export function scrubForEvidence(text) {
  return redact(String(text))
    .replace(/[\\/]{2,4}[.?][\\/]{1,2}pipe[\\/][^\s"'`]*/gi, '[pipe]')
    .replace(/vscode-agent-host-[0-9a-f]{8,}[^\s"'`]*/gi, '[pipe-name]')
    .replace(/([?&])tkn=[^\s&"'`]*/gi, '$1<tkn>=[REDACTED]')
    .replace(/connectiontoken/gi, 'connection-token')
    .replace(/[A-Za-z0-9+/_-]{32,}={0,2}/g, (m) => {
      const rest = m.replace(VSCODE_SERVER_FOLDER, '/');
      return /\d/.test(rest) && /[a-z]/.test(rest) && /[A-Z]/.test(rest) && rest.length >= 32 ? '[long-token-like]' : m;
    });
}

/**
 * Starts a run: folders, run id, check recorder. group is the evidence folder (preflight, E1, ...).
 * evidenceDir is poc/evidence except in the self-test, whose stand-in runs write elsewhere.
 */
export function startRun({ experiment, group, steps = null, account = null, route = null, evidenceDir = EVIDENCE_DIR }) {
  const parent = path.join(evidenceDir, group);
  const runId = newRunId(experiment, parent);
  const ctx = {
    experiment,
    group,
    runId,
    steps,
    account,
    route,
    evidenceDir,
    startedAt: new Date().toISOString(),
    out: new EvidenceWriter(path.join(parent, runId)),
    safety: new EvidenceWriter(path.join(evidenceDir, 'safety', runId)),
    rawDir: path.join(evidenceDir, '.raw', runId),
    checks: [],
    errors: [],
    versions: { vscode: null, ahpPackage: null, protocol: null, node: process.versions.node, git: null },
    turns: 0,
    tokens: { input: 0, output: 0 },
    check(id, expected, observed, ok, artefact = null) {
      const result = ok === 'inconclusive' ? 'inconclusive' : ok === 'not-run' ? 'not-run' : ok ? 'pass' : 'fail';
      // Listed session ids (for example in -copilot-unchanged) are masked on the terminal as in
      // checks.json, so what the operator reads is what the evidence holds.
      const shown = maskListedSessionIds(redact(String(observed)), runId);
      ctx.checks.push({ id, expected, observed: shown, result, artefact });
      console.log(`  ${result.padEnd(12)} ${id.padEnd(34)} ${shown}`);
      return result;
    },
  };
  mkdirSync(ctx.rawDir, { recursive: true });
  return ctx;
}

/**
 * The newest copilot-snapshot.json from earlier P0 runs (the safety rule 5 baseline), from this
 * computer's evidence folder (on the work computer the private one, never this repository's
 * personal runs).
 */
export function newestCopilotBaseline(evidenceDir = EVIDENCE_DIR) {
  const dir = path.join(evidenceDir, 'preflight');
  if (!existsSync(dir)) return null;
  for (const runId of readdirSync(dir).sort().reverse()) {
    const file = path.join(dir, runId, 'copilot-snapshot.json');
    if (existsSync(file)) return { runId, snapshot: readJson(file) };
  }
  return null;
}

/**
 * Newest recorded `code agent host --help` text of an installed build, for offline flag checks
 * (dry runs). With `version`, the newest one recorded on that VS Code version (its `# VS Code`
 * header line).
 */
export function newestRecordedHostHelp({ version = null } = {}) {
  const dir = path.join(EVIDENCE_DIR, 'preflight');
  if (!existsSync(dir)) return null;
  for (const runId of readdirSync(dir).filter((d) => !d.startsWith('staged-')).sort().reverse()) {
    const file = path.join(dir, runId, 'code-agent-host-help.txt');
    if (!existsSync(file)) continue;
    const text = readFileSync(file, 'utf8');
    const recordedOn = /^# VS Code (\d+\.\d+\.\d+)/m.exec(text)?.[1] ?? null;
    if (version && recordedOn !== version) continue;
    return { runId, file, text, version: recordedOn };
  }
  return null;
}

/**
 * The newest help captured from a staged, not installed build (help text only), in
 * evidence/preflight/staged-<version>-not-installed-help-only/. For offline comparison in dry runs
 * and the self-test only: the live gates always read the installed build's help.
 */
export function recordedStagedHostHelp() {
  const dir = path.join(EVIDENCE_DIR, 'preflight');
  if (!existsSync(dir)) return null;
  const tags = readdirSync(dir).filter((d) => /^staged-\d+\.\d+\.\d+-not-installed-help-only$/.test(d))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).reverse();
  for (const tag of tags) {
    const file = path.join(dir, tag, `${tag}.agent-host-help.txt`);
    if (existsSync(file)) return { tag, version: /^staged-([\d.]+)-/.exec(tag)[1], dir: path.join(dir, tag), file, text: readFileSync(file, 'utf8') };
  }
  return null;
}

/** Safety records before a run: other hosts, and a fresh %USERPROFILE%\.copilot snapshot. */
export async function safetyBefore(ctx, { defaultUserDataDir }) {
  const hosts = listEndpointEntries(defaultUserDataDir, registerSecret);
  ctx.safety.writeJson('hosts-before.json', { takenAt: new Date().toISOString(), entries: hosts.entries, counts: countEntries(hosts.entries) });
  const copilot = await snapshotDir(USER_COPILOT_DIR);
  ctx.safety.writeJson('copilot-before.json', copilot);
  ctx.before = { hosts, copilot, baseline: newestCopilotBaseline(ctx.evidenceDir ?? EVIDENCE_DIR) };
  return ctx.before;
}

/**
 * A Copilot process log, `logs/process-<number>-<pid>.log`: the runtime that writes it puts its own
 * PID in the name (seen in %USERPROFILE%\.copilot and in our hosts' COPILOT_HOME on 1.148.0).
 */
export const COPILOT_PROCESS_LOG = /^logs\/process-(\d+)-(\d+)\.log$/i;

/**
 * A live process by PID, names only (image and parent image; never a command line), or null.
 * `procs` is lib/host.mjs listProcesses() output; the parent must not be younger than the child.
 */
export function processNamesFor(pid, procs) {
  const p = procs.find((x) => x.pid === pid);
  if (!p) return null;
  const parent = procs.find((x) => x.pid === p.ppid && BigInt(x.created) <= BigInt(p.created));
  return { pid, name: p.name, parentPid: p.ppid, parentName: parent?.name ?? null };
}

/**
 * Splits .copilot changes (safety rule 5): `attributable` (a path naming one of our session ids
 * or one of our recorded host PIDs), `otherProcess` (an added or changed process log whose PID is
 * a live process outside our tree: written by that process, recorded by image name and parent
 * image name) and `notAttributable` (anything else). VS Code's own Copilot harness also writes
 * there: in run 20261129T202203Z-P0-9 the one changed file was `logs/process-<n>-9932.log`, and PID
 * 9932 was a `copilot-runtime.exe` whose parent was VS Code's own `Code.exe` (operator, by hand).
 * `lookup(pid)` returns processNamesFor's shape or null; without it no change is "another process".
 */
export function classifyCopilotChanges(diff, { sessionIds = [], pids = [], lookup = null } = {}) {
  const ours = new Set(pids.filter(Boolean).map(Number));
  const marks = [...sessionIds.filter(Boolean), ...[...ours].map(String)];
  const named = (p) => marks.some((m) => new RegExp(`(^|[^0-9a-z])${m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^0-9a-z]|$)`, 'i').test(p));
  const tag = (change, p) => {
    const log = COPILOT_PROCESS_LOG.exec(p);
    const pid = log ? Number(log[2]) : null;
    if (log && ours.has(pid)) return { change, path: p, attributable: true, by: `process log of PID ${pid}, which is in our recorded host tree` };
    if (named(p)) return { change, path: p, attributable: true, by: 'names one of our session ids or host PIDs' };
    if (log && change !== 'removed' && lookup) {
      const proc = lookup(pid);
      if (proc) return { change, path: p, attributable: false, otherProcess: proc, by: `process log written by PID ${pid} (${proc.name}, parent ${proc.parentName ?? 'not found'}), a live process outside our tree` };
      return { change, path: p, attributable: false, by: `process log of PID ${pid}, which is not alive any more and not in our tree` };
    }
    return { change, path: p, attributable: false, by: log ? 'process log, PID not looked up' : 'not tied to our host' };
  };
  const all = [...diff.added.map((p) => tag('added', p)), ...diff.removed.map((p) => tag('removed', p)), ...diff.changed.map((p) => tag('changed', p))];
  return { attributable: all.filter((c) => c.attributable), otherProcess: all.filter((c) => !c.attributable && c.otherProcess), notAttributable: all.filter((c) => !c.attributable && !c.otherProcess) };
}

/**
 * The check result for the .copilot comparison: fail if attributable, inconclusive if unexplained,
 * else pass. With `windowOpened` (the runner opened the bridge's VS Code window in this run) the
 * observation says so: VS Code's own Copilot writes here when a window starts (run P0-13). The
 * result and the attribution do not change.
 */
export function copilotCheckResult(diff, cls, { windowOpened = false } = {}) {
  if (diff.unchanged) return { result: true, observed: 'unchanged' };
  const other = cls.otherProcess.map((c) => `${c.path} (${c.otherProcess.name}, parent ${c.otherProcess.parentName ?? 'not found'})`);
  const observed = `${cls.attributable.length} attributable${cls.attributable.length ? ` (${cls.attributable.map((c) => c.path).join(', ')})` : ''}; ${cls.otherProcess.length} written by another process${other.length ? ` (${other.join('; ')})` : ''}; ${cls.notAttributable.length} not attributable${cls.notAttributable.length ? ` (${[...new Set(cls.notAttributable.map((c) => c.path.split('/')[0]))].join(', ')})` : ''}${windowOpened ? ' (the runner opened a VS Code window in this run; VS Code\'s own Copilot writes here when a window starts)' : ''}`;
  return { result: cls.attributable.length ? false : cls.notAttributable.length ? 'inconclusive' : true, observed };
}

/**
 * Safety records after a run, with the checks they decide. ourPids are excluded from the host
 * comparison. For %USERPROFILE%\.copilot, every PID the host tree tracker recorded
 * (ctx.hostGuard.tracker) counts as ours too, and a process log's PID is looked up among the live
 * processes (`listProcs`, names only). `windowOpened`: the runner opened the bridge's VS Code
 * window in this run (recorded, and named in the observation).
 */
export async function safetyAfter(ctx, { defaultUserDataDir, ourPids = [], sessionIds = [], listProcs = listProcesses, windowOpened = false }) {
  const hostsAfter = listEndpointEntries(defaultUserDataDir, registerSecret);
  // Compared by entry file (id, size, content hash); a PID of another host turning alive or dead
  // is an observation, not a change (run 20261129T193715Z-P0-8: a VS Code window was reloaded).
  const cmp = compareRegistryEntries(ctx.before.hosts.entries, hostsAfter.entries, { ourPids });
  ctx.safety.writeJson('hosts-after.json', { takenAt: new Date().toISOString(), entries: hostsAfter.entries, counts: countEntries(hostsAfter.entries), comparison: cmp });
  const otherHostsUnchanged = cmp.unchanged;
  ctx.check(`${ctx.experiment}-S-hosts-unchanged`, 'default agent host registry: no entry file of another host added, removed or changed (name id, size, content hash); a change of another host\'s PID liveness is only an observation', describeRegistryComparison(cmp), otherHostsUnchanged, `../../safety/${ctx.runId}/hosts-after.json`);

  const after = await snapshotDir(USER_COPILOT_DIR);
  const diff = compareSnapshots(ctx.before.copilot, after);
  const recorded = [...new Set([...ourPids, ...(ctx.hostGuard?.tracker?.list?.() ?? []).map((p) => p.pid)].filter(Boolean))];
  let procs = null;
  const lookup = (pid) => {
    try {
      procs ??= listProcs();
      return processNamesFor(pid, procs);
    } catch {
      return null;
    }
  };
  const cls = classifyCopilotChanges(diff, { sessionIds, pids: recorded, lookup });
  // The baseline may be written with its listed session ids masked (since 2026-11-30): both sides
  // are masked with the baseline's run id before they are compared, so the ids still line up.
  const maskFor = (snap, id) => JSON.parse(maskListedSessionIds(JSON.stringify(snap), id));
  const baselineDiff = ctx.before.baseline?.snapshot ? compareSnapshots(maskFor(ctx.before.baseline.snapshot, ctx.before.baseline.runId), maskFor(after, ctx.before.baseline.runId)) : null;
  ctx.safety.writeJson('copilot-after.json', {
    before: `safety/${ctx.runId}/copilot-before.json`,
    ...diff,
    attributable: cls.attributable,
    otherProcess: cls.otherProcess,
    notAttributable: cls.notAttributable,
    ourRecordedPids: recorded,
    runnerOpenedVsCodeWindow: Boolean(windowOpened),
    note: 'A change is attributable when its path names one of our session ids or recorded host PIDs (a process log logs/process-<n>-<pid>.log of a PID in our tree included). A process log whose PID is a live process outside our tree was written by that process (image and parent image recorded, names only). Anything else is "not attributable": VS Code\'s own Copilot harness also writes here. The owner keeps native Copilot chat idle during a run.',
    againstP0Baseline: baselineDiff ? { baselineRun: ctx.before.baseline.runId, unchanged: baselineDiff.unchanged, added: baselineDiff.added.length, removed: baselineDiff.removed.length, changed: baselineDiff.changed.length } : null,
    snapshot: after,
  });
  const verdict = copilotCheckResult(diff, cls, { windowOpened });
  ctx.check(`${ctx.experiment}-S-copilot-unchanged`, '%USERPROFILE%\\.copilot: no change attributable to our host (safety rule 5); a process log written by a live process outside our tree is an observation; anything unexplained is inconclusive', verdict.observed, verdict.result, `../../safety/${ctx.runId}/copilot-after.json`);
  ctx.safetyResult = { copilotFolderUnchanged: diff.unchanged, copilotAttributableChanges: cls.attributable.length, copilotOtherProcessChanges: cls.otherProcess.length, copilotNotAttributableChanges: cls.notAttributable.length, otherHostsUnchanged };
  return ctx.safetyResult;
}

/** Appends one line per turn to poc/evidence/usage.jsonl ("Credits", Recorded). */
export function appendUsage(line, { evidenceDir = EVIDENCE_DIR } = {}) {
  appendFileSync(path.join(evidenceDir, 'usage.jsonl'), `${redact(JSON.stringify(line))}\n`);
}

/** Writes checks.json and run.json, runs the token scans, and returns the process exit code. */
export function finishRun(ctx, { valid = true, extra = {}, exitCode = null } = {}) {
  const write = (scan, rawScan) => {
    const all = [...ctx.checks];
    if (scan) {
      all.push({ id: `${ctx.experiment}-S-token-scan`, expected: '0 token-like hits in poc/evidence (excluding .raw)', observed: `${scan.totalHits} hits in ${scan.filesScanned} files`, result: scan.totalHits === 0 ? 'pass' : 'fail', artefact: `../../safety/${ctx.runId}/token-scan.json` });
      const rawHits = (rawScan?.counts?.['known-secret'] ?? 0) + (rawScan?.counts?.['github-token-prefix'] ?? 0);
      all.push({ id: `${ctx.experiment}-S-raw-secret-scan`, expected: `no known secret or GitHub token in evidence/.raw/${ctx.runId}`, observed: `${rawHits} hits in ${rawScan?.filesScanned ?? 0} files`, result: rawHits === 0 ? 'pass' : 'fail', artefact: `../../safety/${ctx.runId}/raw-secret-scan.json` });
    }
    ctx.out.writeJson('checks.json', all);
    ctx.out.writeJson('run.json', {
      experiment: ctx.experiment,
      runId: ctx.runId,
      route: ctx.route,
      account: ctx.account,
      steps: ctx.steps,
      startedAt: ctx.startedAt,
      finishedAt: new Date().toISOString(),
      versions: ctx.versions,
      valid,
      result: all.some((c) => c.result === 'fail') ? 'fail' : all.some((c) => c.result === 'inconclusive') ? 'inconclusive' : 'pass',
      failedChecks: all.filter((c) => c.result === 'fail').map((c) => c.id),
      turns: ctx.turns,
      tokens: ctx.tokens,
      ...(ctx.cost ? { cost: { modelCalls: ctx.cost.modelCalls, tokens: ctx.cost.tokens, nanoAiu: ctx.cost.nanoAiu, credits: ctx.cost.credits, creditsAssumption: ctx.cost.creditsAssumption, perTurn: ctx.cost.turns, ledger: ctx.cost.ledger ?? null } } : {}),
      safety: { ...(ctx.safetyResult ?? {}), tokenScanHits: scan?.totalHits ?? null },
      errors: ctx.errors,
      ...extra,
      artefacts: { [ctx.group]: ctx.out.files, safety: [...new Set([...ctx.safety.files, 'token-scan.json', 'raw-secret-scan.json'])] },
    });
    return all;
  };
  write(null, null);
  const scan = scanTree(ctx.evidenceDir ?? EVIDENCE_DIR);
  ctx.safety.writeJson('token-scan.json', scan);
  const rawScan = existsSync(ctx.rawDir) ? scanTree(ctx.rawDir, { skip: [] }) : { filesScanned: 0, counts: {}, hits: [] };
  ctx.safety.writeJson('raw-secret-scan.json', { ...rawScan, note: 'Only known-secret and github-token-prefix hits count here; .raw/ holds redacted traffic and host output.', hits: rawScan.hits.filter((h) => h.rule === 'known-secret' || h.rule === 'github-token-prefix') });
  const all = write(scan, rawScan);
  // poc/evidence/ for the personal account; poc/evidence-private/enterprise/ on the work computer.
  const ev = `poc/${path.relative(POC_DIR, ctx.evidenceDir ?? EVIDENCE_DIR).split(path.sep).join('/')}`;
  console.log(`\nEvidence: ${ev}/${ctx.group}/${ctx.runId}/ and ${ev}/safety/${ctx.runId}/ (raw: ${ev}/.raw/${ctx.runId}/, git-ignored)`);
  if (exitCode !== null) return exitCode;
  return all.some((c) => c.result === 'fail') ? 1 : 0;
}

/** Removes an empty raw folder (dry runs and refusals write nothing). */
export function dropEmptyRawDir(ctx) {
  try {
    if (existsSync(ctx.rawDir) && readdirSync(ctx.rawDir).length === 0) rmSync(ctx.rawDir, { recursive: true });
  } catch {
    // leave it
  }
}
