// Common procedure C1 end to end (docs/12-proof-of-concept-plan.md, "Common procedures"):
// steps 1 to 6 always, step 7 (authenticate) when the caller passes a token provider. Built on
// lib/host.mjs (steps 1 to 4, stop) and lib/client.mjs (steps 5 to 7). Records checks with the
// caller's id prefix and writes the C1 artefacts into the run folder:
//   c1-host.json      folders, command (no token), PID, readiness, timings, stop record
//   endpoint.json     where the registry entry was found, transport kind, loopback address, and
//                     the step-4 assessment (own registry, loopback tcp, PID in our tree)
//   initialize.json   InitializeResult summary (protocol version selected)
//   root-state.json   RootState.agents[]: providers, protectedResources, models
//   host-output.txt   the host's stdout and stderr, scrubbed for evidence
import path from 'node:path';
import { redact } from './evidence.mjs';
import { COPILOT_PROVIDER, authenticate, connectAndInitialize, subscribeRoot, summarizeInit, summarizeRoot, trafficRecorder } from './client.mjs';
import {
  HOST_CLI, MIN_VSCODE, assessEndpoint, buildHostCommand, checkHostFlags, classifyAgentFolderChange, cmpVersion, createTreeTracker, deleteTokenFile, describeC1, detectUnacceptedPrompt,
  endLeftoverHosts, endTrackedSync, filesContaining, hostDirKeys, hostPaths, insideVsCode, isStagedCopy, listFiles, prepareHostDirs, readHostHelp, readSupervisorLog, startHost, stopHost,
  supervisorLogPath, vscodeVersion, waitForReady, writeConnectionToken,
} from './host.mjs';
import { DEFAULT_AGENT_FOLDER, DEFAULT_CLI_DATA_DIR } from './paths.mjs';
import { withProgress } from './progress.mjs';
import { detectRedirectedView, redirectedViewReason } from './real-view.mjs';
import { firstLine, newestRecordedHostHelp, recordedStagedHostHelp, scrubForEvidence } from './runner.mjs';

const sameListing = (a, b) => JSON.stringify(a.files) === JSON.stringify(b.files) && a.exists === b.exists;

const DOWNLOAD_HINT = /\b(download|downloading|fetch(ing)?|install(ing)?|extract(ing)?|unpack(ing)?)\b|\d+(\.\d+)?\s?(KB|MB|GB)\b|\b\d{1,3}%/i;

/** Text block relayed to the owner when the host shows terms or waits for input. */
export function relayText(prompt) {
  const body = prompt.lines.map((l) => `  | ${scrubForEvidence(l.text)}`).join('\n');
  const where = prompt.source ? `  (seen in the ${prompt.source})\n` : '';
  const terms = prompt.terms ? `\n  Terms text (exact, log prefixes removed), id ${prompt.terms.id}:\n${prompt.terms.text.split('\n').map((l) => `  > ${scrubForEvidence(l)}`).join('\n')}` : '';
  return `${where}${body}${terms}`;
}

/** Notable flags on the processes of our tree: how the supervisor starts its server (values never recorded). */
const NOTABLE_FLAGS = ['--without-connection-token', '--connection-token', '--accept-server-license-terms', '--socket-path', '--host', '--tunnel'];

/** This run's supervisor log made safe for evidence; download progress lines are reduced to the last one. */
function supervisorLogForEvidence(lines) {
  const progress = /Downloading server: \d+\/\d+/;
  const lastProgress = lines.filter((l) => progress.test(l.text)).at(-1);
  return lines.filter((l) => !progress.test(l.text) || l === lastProgress).map((l) => scrubForEvidence(l.text)).join('\n');
}

/**
 * Runs C1 steps 1 to 6. Returns { status, ... }. status 'ready' carries host, client, root and a
 * stop() that closes the client and stops the host; any other status has already stopped it.
 *
 * From the spawn on, `ctx.hostGuard` holds the host's tree tracker and a synchronous stop, so the
 * run guard (lib/cleanup.mjs) can end the whole tree by recorded PID and delete the token file on
 * any failure path, even in an exit handler. `hostOverride` ({ paths, command }) is for the
 * self-test's stand-in host only.
 */
export async function runC1(ctx, { prefix, account, clientId, vscode, readyTimeoutMs, stallLimitMs = 20_000, port = null, idleTimeoutS = HOST_CLI.idleTimeoutS.default, requestTimeoutMs = 60_000, acceptedTermsIds = [], agentFolderEnv = false, hostOverride = null }) {
  const paths = hostOverride?.paths ?? hostPaths(account);
  const timings = {};
  const dirKeys = hostDirKeys({ agentFolderEnv });
  const rec = { account, clientId, paths: Object.fromEntries(['root', ...dirKeys, 'tokenFile'].map((k) => [k, paths[k]])), acceptedTermsIdsGiven: acceptedTermsIds, vscodeAgentFolderSet: agentFolderEnv };

  // Before anything: a host an earlier runner left behind in our own folder (a runner killed hard
  // cannot run its handlers), and a leftover token file. Ended by PID; another host is never touched.
  const leftover = endLeftoverHosts({ root: paths.root, tokenFile: paths.tokenFile });
  rec.leftover = leftover;
  const leftoverAlive = leftover.stillAlive.length + leftover.leftInFolder.length;
  ctx.check(`${prefix}-c1-leftover-host`, 'before the spawn, no process runs from our own host folder and no token file is left (an earlier runner killed hard); any found is reported, ended by PID and the token file deleted',
    leftover.found.length || leftover.tokenFileFound
      ? `found ${leftover.found.length} leftover processes (${leftover.found.map((p) => `${p.name} ${p.pid}`).join(', ') || 'none'}), ended by PID ${leftover.killedByPid.length}, still alive ${leftoverAlive}; leftover token file ${leftover.tokenFileFound ? `deleted ${leftover.tokenFileDeleted}` : 'none'}`
      : 'none found',
    leftoverAlive ? false : leftover.found.length || leftover.tokenFileFound ? 'inconclusive' : true, 'c1-host.json#leftover');
  if (leftoverAlive) {
    ctx.errors.push({ step: 'C1-0', error: `${leftoverAlive} leftover processes in the host folder could not be ended` });
    ctx.out.writeJson('c1-host.json', rec);
    return { status: 'leftover-alive', rec, paths };
  }

  // Steps 1 and 2.
  rec.foldersBefore = prepareHostDirs(paths, dirKeys);
  const { token, leftoverReplaced } = writeConnectionToken(paths);
  rec.tokenFile = { written: true, leftoverReplaced, bytes: 32, encoding: 'base64url' };
  // The CLI's default metadata folder and the default agent folder, listed (never written) to show
  // whether --cli-data-dir is honoured and what the supervisor writes under the owner's profile.
  const cliDefaultBefore = listFiles(DEFAULT_CLI_DATA_DIR);
  const agentDefaultBefore = listFiles(DEFAULT_AGENT_FOLDER);

  // Step 3.
  const cmd = hostOverride?.command ?? buildHostCommand(vscode, paths, { port, idleTimeoutS, agentFolderEnv });
  rec.command = { file: cmd.file, args: cmd.args, cwd: cmd.cwd, envSet: Object.keys(cmd.envSet), envRemoved: cmd.envRemove, display: cmd.display, idleTimeoutS };
  const host = startHost(cmd, { rawLogFile: path.join(ctx.rawDir, 'host-output.jsonl') });
  rec.pid = host.pid;
  rec.spawnedAt = host.spawnedAtIso;
  rec.command.envVarsRemovedThatWerePresent = host.envVarsRemoved;
  // The tree is recorded from the spawn on (refreshed at readiness and before sign-in), so the
  // stop can end it by PID even if the supervisor exits first.
  const tracker = createTreeTracker({ root: paths.root });
  tracker.refresh({ rootPids: [host.pid], folder: false });
  rec.treeRefreshes = [{ reason: 'spawned', at: new Date().toISOString(), pids: tracker.list().map((p) => p.pid) }];
  ctx.hostGuard = {
    tracker,
    paths,
    stopped: false,
    /** Synchronous last resort (exit handlers): ends the recorded tree by PID, deletes the token file. */
    stopSync() {
      if (this.stopped) return null;
      const r = endTrackedSync(tracker);
      r.tokenFileDeleted = deleteTokenFile(paths);
      this.stopped = r.stillAlive.length === 0 && r.leftInFolder.length === 0;
      return r;
    },
  };
  console.log(`  host spawned, PID ${host.pid ?? 'none'}; waiting up to ${Math.round(readyTimeoutMs / 1000)} s for its registry entry`);
  const recorder = trafficRecorder(path.join(ctx.rawDir, 'traffic.jsonl'));
  let client = null;
  let entry = null;
  let serverRequests = null;

  // Terms or a prompt, in the host's own output and in the supervisor's log file (where the
  // server's stdout goes on 1.148.0). Terms whose exact text the owner accepted (by id) are
  // recorded and do not stop the run; anything else does.
  let logFile = null;
  const logLines = () => {
    logFile ??= supervisorLogPath(host.lines);
    return logFile ? readSupervisorLog(logFile, host.spawnedAt) : [];
  };
  const termsAccepted = new Map();
  const findPrompt = (stall = {}) => {
    const out = detectUnacceptedPrompt(host.lines, { acceptedTermsIds, ...stall });
    const log = out.prompt ? { prompt: null, accepted: [] } : detectUnacceptedPrompt(logLines(), { acceptedTermsIds });
    for (const t of [...out.accepted, ...log.accepted]) termsAccepted.set(t.id, t);
    if (out.prompt) return { ...out.prompt, source: 'host output' };
    return log.prompt ? { ...log.prompt, source: 'supervisor log' } : null;
  };

  const writeHostOutput = () => {
    ctx.out.writeText('host-output.txt', host.lines.map((l) => `${String(l.ms).padStart(7)} ms ${l.stream.padEnd(6)} ${scrubForEvidence(l.text)}`).join('\n') + (host.lines.length ? '\n' : ''));
    const hints = host.lines.filter((l) => DOWNLOAD_HINT.test(l.text));
    rec.output = { lines: host.lines.length, stdoutLines: host.lines.filter((l) => l.stream === 'stdout').length, stderrLines: host.lines.filter((l) => l.stream === 'stderr').length, firstOutputMs: host.firstOutputMs, downloadHints: hints.slice(0, 50).map((l) => ({ ms: l.ms, text: scrubForEvidence(l.text) })) };
  };

  const stop = async (reason) => {
    if (rec.stop) return rec.stop;
    if (rec.stopping) return rec.stopping;
    rec.stopping = stopInner(reason);
    return rec.stopping;
  };
  ctx.emergencyStop = stop;

  const stopInner = async (reason) => {
    if (client) {
      await client.shutdown().catch(() => {});
      client = null;
    }
    console.log(`  stopping host PID ${host.pid} (${reason})`);
    rec.stop = { reason, ...(await stopHost(host, { paths, entryPid: entry?.public?.pid ?? null, tracker })) };
    ctx.hostGuard.stopped = rec.stop.stillAlive.length === 0 && rec.stop.leftInFolder.length === 0;
    recorder.close();
    // Did the host copy our connection token into its own files? Its registry entry holds it by
    // design (expected); any other file is an observation for docs/10 (the files stay in our
    // isolated folder, and the token is dead once the host has stopped). Paths only, never values.
    const tokenScan = filesContaining(paths.root, token);
    const isRegistryEntry = (p) => /^user-data\/agent-host\/local-endpoint\/entries\/[^/]+\.json$/i.test(p);
    rec.tokenInHostFiles = {
      scanned: tokenScan.scanned, skippedLarge: tokenScan.skippedLarge, truncated: tokenScan.truncated,
      registryEntryFiles: tokenScan.hits.filter(isRegistryEntry).map(scrubForEvidence),
      otherFiles: tokenScan.hits.filter((p) => !isRegistryEntry(p)).map(scrubForEvidence),
    };
    ctx.check(`${prefix}-c1-token-in-host-files`, 'after the stop, our connection token is in no host file other than its registry entry (observation; files stay in our folder)',
      `${tokenScan.scanned} files scanned${tokenScan.skippedLarge ? `, ${tokenScan.skippedLarge} large skipped` : ''}; registry entry files with it ${rec.tokenInHostFiles.registryEntryFiles.length}; other files ${rec.tokenInHostFiles.otherFiles.length}${rec.tokenInHostFiles.otherFiles.length ? ` (${rec.tokenInHostFiles.otherFiles.slice(0, 5).join(', ')})` : ''}`,
      rec.tokenInHostFiles.otherFiles.length === 0 && !tokenScan.truncated ? true : 'inconclusive', 'c1-host.json#tokenInHostFiles');
    rec.dataDirsAfter = Object.fromEntries(dirKeys.map((k) => {
      const l = listFiles(paths[k]);
      return [k, { fileCount: l.fileCount, totalBytes: l.totalBytes, files: l.files.slice(0, 500).map((f) => ({ ...f, path: scrubForEvidence(f.path) })) }];
    }));
    const cliDefaultAfter = listFiles(DEFAULT_CLI_DATA_DIR);
    const cliUnchanged = sameListing(cliDefaultBefore, cliDefaultAfter);
    rec.defaultCliDataDir = { path: DEFAULT_CLI_DATA_DIR, before: { exists: cliDefaultBefore.exists, fileCount: cliDefaultBefore.fileCount }, after: { exists: cliDefaultAfter.exists, fileCount: cliDefaultAfter.fileCount, files: cliUnchanged ? [] : cliDefaultAfter.files.slice(0, 200).map((f) => ({ ...f, path: scrubForEvidence(f.path) })) }, unchanged: cliUnchanged };
    ctx.check(`${prefix}-c1-cli-data-isolated`, 'the CLI\'s default metadata folder is unchanged (--cli-data-dir honoured)',
      cliUnchanged ? `unchanged (${cliDefaultAfter.exists ? `${cliDefaultAfter.fileCount} files` : 'absent'})` : `changed: ${cliDefaultBefore.fileCount} -> ${cliDefaultAfter.fileCount} files (VS Code's own CLI features also write there)`,
      cliUnchanged ? true : 'inconclusive', 'c1-host.json#defaultCliDataDir');
    // The default agent folder: on 1.148.0 the supervisor logs there whatever data folders it is
    // given (run 20261129T145444Z-P0-4). A change of that log alone is recorded as an observation
    // naming the file; any other change fails (safety rule 8). VSCODE_AGENT_FOLDER is set only
    // when the owner approved it, and then this shows whether it moved the log.
    const agentDefaultAfter = listFiles(DEFAULT_AGENT_FOLDER);
    const logAbs = logFile ?? supervisorLogPath(host.lines);
    const logRel = logAbs && logAbs.toLowerCase().startsWith(`${DEFAULT_AGENT_FOLDER.toLowerCase()}${path.sep}`) ? path.relative(DEFAULT_AGENT_FOLDER, logAbs).split(path.sep).join('/') : null;
    const agentChange = classifyAgentFolderChange(agentDefaultBefore, agentDefaultAfter, { logRelPath: logRel });
    const logShown = agentChange.log ? scrubForEvidence(path.join(DEFAULT_AGENT_FOLDER, ...agentChange.log.split('/'))) : null;
    rec.defaultAgentFolder = {
      path: scrubForEvidence(DEFAULT_AGENT_FOLDER), vscodeAgentFolderSet: agentFolderEnv,
      before: { exists: agentDefaultBefore.exists, fileCount: agentDefaultBefore.fileCount, files: agentDefaultBefore.files.slice(0, 50) },
      after: { exists: agentDefaultAfter.exists, fileCount: agentDefaultAfter.fileCount, files: agentDefaultAfter.files.slice(0, 50) },
      unchanged: agentChange.unchanged, onlySupervisorLog: agentChange.onlySupervisorLog, supervisorLog: logShown, supervisorLogBytes: agentChange.logBytes,
      added: agentChange.added.slice(0, 50), changed: agentChange.changed.slice(0, 50), removed: agentChange.removed.slice(0, 50),
    };
    const agentObserved = agentChange.unchanged
      ? `unchanged (${agentDefaultAfter.exists ? `${agentDefaultAfter.fileCount} files` : 'absent'})${agentFolderEnv ? '; VSCODE_AGENT_FOLDER was set' : ''}`
      : agentChange.onlySupervisorLog
        ? `observation: only the supervisor's log changed, ${logShown} (${agentChange.logBytes?.before ?? 'new'} -> ${agentChange.logBytes?.after} bytes)${agentFolderEnv ? '; VSCODE_AGENT_FOLDER was set and did not move it' : '; VSCODE_AGENT_FOLDER not set (owner decision pending)'}`
        : `changed beyond the supervisor's log: ${agentChange.other.length + agentChange.removed.length} other paths (${[...agentChange.other, ...agentChange.removed].slice(0, 5).join(', ')})`;
    ctx.check(`${prefix}-c1-default-agent-folder`, 'in the default agent folder (%USERPROFILE%\\.vscode-server) nothing changes except the supervisor\'s own log, which is recorded as an observation (safety rule 8)',
      agentObserved, agentChange.unchanged || agentChange.onlySupervisorLog, 'c1-host.json#defaultAgentFolder');
    // How the supervisor started its children (flag names only).
    const notable = (rec.stop.treeBefore ?? []).map((p) => ({ ...p, notable: p.flags.filter((f) => NOTABLE_FLAGS.includes(f)) })).filter((p) => p.notable.length);
    ctx.check(`${prefix}-c1-tree-flags`, 'flag names of every process in our tree recorded (values dropped)',
      `${rec.stop.treeBefore?.length ?? 0} processes${notable.length ? `; ${notable.map((p) => `${p.name} ${p.pid}: ${p.notable.join(' ')}`).join('; ')}` : '; no token, terms or address flags'}`, true, 'c1-host.json#stop.treeBefore');
    // The supervisor's own log: this run's lines, made safe, and what they say about the download and terms.
    const sup = logFile ? readSupervisorLog(logFile, host.spawnedAt) : [];
    if (logFile) ctx.out.writeText('supervisor-log.txt', `# The supervisor's log file (${scrubForEvidence(logFile)}), this run's lines, scrubbed; download progress reduced to the last line.\n${supervisorLogForEvidence(sup)}\n`);
    const progress = sup.map((l) => /Downloading server: (\d+)\/(\d+)/.exec(l.text)).filter(Boolean).at(-1);
    rec.supervisorLog = {
      path: logFile ? scrubForEvidence(logFile) : null,
      insideHostFolder: logFile ? logFile.toLowerCase().startsWith(paths.root.toLowerCase()) : null,
      linesThisRun: sup.length,
      serverDownload: progress ? { bytesTotal: Number(progress[2]), bytesLastReported: Number(progress[1]), line: scrubForEvidence(sup.find((l) => /Downloading server [0-9a-f]{7,}/.test(l.text))?.text ?? '') } : null,
      termsAccepted: [...termsAccepted.values()].map((t) => ({ id: t.id, text: scrubForEvidence(t.text) })),
    };
    writeHostOutput();
    rec.timings = timings;
    delete rec.stopping;
    rec.traffic = { framesIn: recorder.stats.framesIn, framesOut: recorder.stats.framesOut, methods: recorder.stats.methods, actions: recorder.stats.actions, notifications: recorder.stats.notifications, pings: recorder.stats.pings, serverRequestsAnswered: serverRequests };
    // The host's ping requests (about every 10 s on 1.148.0): each must get a result, never an error.
    const pings = recorder.stats.pings;
    if (serverRequests) {
      ctx.check(`${prefix}-c1-server-pings`, 'every ping the host sends gets a null result, never an error (counted; only the first exchange is in the raw traffic)',
        pings.received ? `${pings.received} received, ${pings.answeredWithResult} answered with a result, ${pings.answeredWithError} with an error${pings.minIntervalMs != null ? `; every ${Math.round(pings.minIntervalMs / 1000)} to ${Math.round(pings.maxIntervalMs / 1000)} s` : ''}${Object.keys(serverRequests.other).length ? `; other server requests answered MethodNotFound: ${Object.entries(serverRequests.other).map(([m, n]) => `${m} ${n}`).join(', ')}` : ''}` : 'none received',
        pings.answeredWithError === 0, 'c1-host.json#traffic.pings');
    }
    ctx.out.writeJson('c1-host.json', rec);
    const alive = rec.stop.stillAlive.length + rec.stop.leftInFolder.length;
    ctx.check(`${prefix}-c1-host-stopped`, 'our host stopped: the supervisor by its PID (tree) and every recorded process of its tree by PID; nothing of the tree and nothing from the host folder alive; token file deleted',
      `taskkill exit ${rec.stop.taskkillExitCode ?? 'n/a'}${rec.stop.alreadyExited ? ' (supervisor had exited)' : ''}; ${rec.stop.treeBefore.length} processes recorded, ${rec.stop.killedByPid.length} ended by PID afterwards; still alive ${rec.stop.stillAlive.length}, left in the host folder ${rec.stop.leftInFolder.length}; token file deleted ${rec.stop.tokenFileDeleted}`,
      alive === 0 && rec.stop.tokenFileDeleted, 'c1-host.json#stop');
    return rec.stop;
  };

  // Step 4 (a wait of up to readyTimeoutMs; a progress line about every 15 s after the first 10 s).
  const ready = await withProgress(() => `the host's registry entry (PID ${host.pid}; ${host.lines.length} output lines so far)`, waitForReady(host, { paths, defaultUserDataDir: vscode.userData.dir, token, timeoutMs: readyTimeoutMs, stallLimitMs, detect: findPrompt }), { maxMs: readyTimeoutMs });
  timings.firstOutputMs = host.firstOutputMs;
  timings.readyMs = ready.ms;
  rec.readiness = { status: ready.status, ms: ready.ms, exitInfo: ready.exitInfo ?? null, searched: ready.searched ?? ready.entry?.searched ?? null };
  if (ready.status !== 'ready') {
    if (ready.status === 'prompt') rec.readiness.prompt = promptForEvidence(ready.prompt);
    ctx.check(`${prefix}-c1-step4-registry-entry`, 'our registry entry appears (token matched in memory)', `${ready.status} after ${ready.ms} ms${ready.exitInfo ? `; exit ${ready.exitInfo.code ?? ready.exitInfo.error}` : ''}`, ready.status === 'prompt' ? 'inconclusive' : false, 'c1-host.json#readiness');
    await stop(`not ready: ${ready.status}`);
    return { status: ready.status, prompt: ready.prompt ?? null, rec, paths, tail: host.lines.slice(-20).map((l) => scrubForEvidence(l.text)) };
  }
  entry = ready.entry;
  tracker.refresh({ rootPids: [host.pid, entry.public.pid] });
  const treePids = tracker.list().map((p) => p.pid);
  rec.processTreeAtReady = treePids;
  rec.treeRefreshes.push({ reason: 'ready', at: new Date().toISOString(), pids: treePids });
  ctx.ourPids = [...new Set([host.pid, entry.public.pid, ...treePids].filter(Boolean))];
  const assessed = assessEndpoint(entry.public, { treePids });
  ctx.out.writeJson('endpoint.json', {
    ...entry.public,
    pidInSpawnedTree: entry.public.pid != null && treePids.includes(entry.public.pid),
    loopback: entry.public.endpointType === 'tcp' ? ['127.0.0.1', '::1', 'localhost', '[::1]'].includes(String(entry.public.tcpHost).toLowerCase()) : entry.public.endpointType === 'socket' ? 'named pipe (local only)' : null,
    assessment: Object.fromEntries(Object.entries(assessed).map(([k, [ok, observed]]) => [k, { result: ok === 'inconclusive' ? 'inconclusive' : ok ? 'pass' : 'fail', observed }])),
    expectedFrom: 'CLI help of 1.142.0 and of the staged 1.148.0 build (help text only): --user-data-dir homes the registry; --host defaults to localhost, --port to an OS-chosen port recorded in the registry; no pipe option; --foreground keeps the supervisor attached',
    searched: entry.searched,
    note: 'Endpoint address of a named pipe and the token are never recorded.',
  });
  ctx.check(`${prefix}-c1-step4-registry-entry`, 'our registry entry appears (token matched in memory)', `${entry.public.where}, type ${entry.public.type}, ${entry.public.endpointType}${entry.public.tcpPort ? ` port ${entry.public.tcpPort}` : ''}, PID ${entry.public.pid}${entry.public.pidIsSpawned ? ' (spawned)' : entry.public.pidInSpawnedTree || treePids.includes(entry.public.pid) ? ' (in our tree)' : ' (not in our tree)'}, after ${ready.ms} ms`, true, 'endpoint.json');
  ctx.check(`${prefix}-c1-step4-registry-isolated`, 'entry written under the host\'s own --user-data-dir, not the owner\'s registry', assessed.registryIsolated[1], assessed.registryIsolated[0], 'endpoint.json#assessment');
  ctx.check(`${prefix}-c1-step4-endpoint-loopback-tcp`, 'endpoint is tcp on loopback (the help offers --host/--port only)', assessed.transport[1], assessed.transport[0], 'endpoint.json#assessment');
  ctx.check(`${prefix}-c1-step4-foreground-in-tree`, 'entry PID is the spawned process or a descendant (--foreground kept the supervisor attached)', assessed.foreground[1], assessed.foreground[0], 'endpoint.json#assessment');

  // Step 5.
  try {
    const t5 = Date.now();
    const conn = await connectAndInitialize({ endpoint: entry.endpoint, connectionToken: token, clientId, onFrame: recorder.onFrame, requestTimeoutMs });
    client = conn.client;
    serverRequests = conn.serverRequests;
    timings.initializeMs = Date.now() - t5;
    ctx.versions.protocol = conn.init.protocolVersion;
    ctx.out.writeJson('initialize.json', { transport: conn.transportKind, via: conn.transportVia, clientId, ...summarizeInit(conn.init) });
    ctx.check(`${prefix}-c1-step5-initialize`, 'initialize offering 1.1.0 succeeds', `protocol ${conn.init.protocolVersion} over ${conn.transportKind} (${conn.transportVia})`, conn.init.protocolVersion === '1.1.0' ? true : 'inconclusive', 'initialize.json');
  } catch (e) {
    ctx.errors.push({ step: 'C1-5', error: firstLine(redact(e.message)) });
    ctx.check(`${prefix}-c1-step5-initialize`, 'initialize offering 1.1.0 succeeds', redact(e.message), false, 'initialize.json');
    ctx.out.writeJson('initialize.json', { error: e.info ?? { message: redact(e.message) } });
    await stop('initialize failed');
    return { status: 'initialize-failed', rec, paths };
  }

  // Step 6.
  let root;
  try {
    const t6 = Date.now();
    const r = await subscribeRoot(client);
    root = r.root;
    r.subscription.close().catch(() => {});
    timings.rootSnapshotMs = Date.now() - t6;
    const summary = summarizeRoot(root);
    ctx.out.writeJson('root-state.json', { fromSeq: r.fromSeq, ...summary });
    const agents = summary.agents.map((a) => `${a.provider} (${a.models.length} models, ${a.protectedResources.length} protected resources)`).join('; ');
    // Without authentication the 1.148.0 host lists no models (run 20261129T145444Z-P0-4), so only
    // the provider and its protected resources decide here; models are recorded after C1 step 7.
    const copilot = summary.agents.find((a) => a.provider === COPILOT_PROVIDER);
    ctx.check(`${prefix}-c1-step6-root-state`, `root state lists the ${COPILOT_PROVIDER} provider with its protected resources`, agents || 'no agents', Boolean(copilot && copilot.protectedResources.length), 'root-state.json');
  } catch (e) {
    ctx.errors.push({ step: 'C1-6', error: firstLine(redact(e.message)) });
    ctx.check(`${prefix}-c1-step6-root-state`, 'subscribe ahp-root:// returns the root state', redact(e.message), false, 'root-state.json');
    await stop('root subscribe failed');
    return { status: 'root-failed', rec, paths };
  }

  return {
    status: 'ready',
    host,
    get client() {
      return client;
    },
    root,
    entry: entry.public,
    rec,
    paths,
    recorder,
    timings,
    /** C1 step 7 with a token provider and the account guard's confirmation; records the check. */
    async authenticate({ resource, tokenProvider, account }) {
      const r = await authenticate(client, { resource, tokenProvider, account });
      // The host's result object is returned for the plan check, never stored: key names only.
      rec.authenticate = { ...r, result: r.result && typeof r.result === 'object' ? { keys: Object.keys(r.result) } : r.result ?? null };
      ctx.check(`${prefix}-c1-step7-authenticate`, 'authenticate with the bridge token for the protected resource succeeds', r.ok ? `ok for ${r.resource} in ${r.ms} ms` : `error ${r.error.code ?? ''} ${r.error.message}`, r.ok, 'c1-host.json#authenticate');
      return r;
    },
    /**
     * Terms or a prompt that appeared after readiness (callers check between steps). Explicit
     * patterns only: a ready host that is quiet is not waiting for input.
     */
    checkPrompt: () => findPrompt(),
    /** Records the host tree again (callers do it before sign-in); returns the recorded PIDs. */
    refreshTree(reason) {
      tracker.refresh({ rootPids: [host.pid, entry.public.pid] });
      const pids = tracker.list().map((p) => p.pid);
      rec.treeRefreshes.push({ reason, at: new Date().toISOString(), pids });
      ctx.ourPids = [...new Set([...(ctx.ourPids ?? []), ...pids])];
      return pids;
    },
    stop,
  };
}

/** A detected prompt or terms block made safe for evidence. */
export function promptForEvidence(p) {
  return {
    kind: p.kind,
    source: p.source ?? null,
    terms: p.terms ? { id: p.terms.id, text: scrubForEvidence(p.terms.text) } : null,
    lines: p.lines.map((l) => ({ ms: l.ms, stream: l.stream, text: scrubForEvidence(l.text) })),
    answered: false,
  };
}

// ---------------------------------------------------------------- gates and dry runs

/**
 * The live gates every script built on C1 passes before it spawns a host: runner outside VS
 * Code, the installed VS Code only (never the updater's staged new_* copies), `code --version` at
 * MIN_VSCODE or later, and every required HOST_CLI flag in the live `code agent host --help`, with
 * its description still saying what we rely on (and a Usage line naming the binary we spawn).
 * Runs only `code --version` and `code agent host --help`.
 */
export function liveGates(vscode) {
  const out = { ok: false, reasons: [], stagedUpdate: vscode.stagedUpdate ?? null, stagedLeftovers: vscode.stagedLeftovers ?? [] };
  if (insideVsCode()) out.reasons.push('the runner must run in a terminal outside VS Code (plan runner rule); this terminal belongs to VS Code');
  if (!vscode.cli) out.reasons.push('code is not on PATH');
  if (isStagedCopy(vscode.cli) || isStagedCopy(vscode.tunnelExe)) out.reasons.push('the resolved VS Code CLI is a staged update copy (new_*); the runner uses the installed build only');
  if (!vscode.tunnelExeExists) out.reasons.push(`${HOST_CLI.tunnelExe} not found under the VS Code install's bin folder`);
  if (out.reasons.length) return out;
  out.version = vscodeVersion(vscode);
  if (!out.version.ok || cmpVersion(out.version.version, MIN_VSCODE) < 0) out.reasons.push(`code --version reports ${out.version.version ?? 'nothing'}; ${MIN_VSCODE} or later is required (owner updates VS Code, P0 step 4)`);
  out.help = readHostHelp(vscode);
  out.flags = checkHostFlags(out.help.stdout);
  if (!out.help.ok) out.reasons.push(`code agent host --help failed (exit ${out.help.exitCode})`);
  if (out.flags.missingRequired.length) out.reasons.push(`code agent host --help lacks ${out.flags.missingRequired.join(', ')}; correct HOST_CLI in poc/lib/host.mjs`);
  if (out.flags.meaningChanged.length) out.reasons.push(`the help no longer describes ${out.flags.meaningChanged.join(', ')} as HOST_CLI expects (${out.flags.meaningChanged.map((f) => `${f}: /${out.flags.expectedPhrases[f]}/`).join('; ')}); read the new text, then correct HOST_CLI`);
  if (!out.flags.usageMatches) out.reasons.push(`the help's Usage line names ${out.flags.usageBinary ?? 'no binary'}, not ${HOST_CLI.tunnelExe}; check how code agent delegates before spawning it directly`);
  // The machine's real %LOCALAPPDATA%, not a packaged app's private copy (lib/real-view.mjs).
  out.view = detectRedirectedView();
  if (out.view.redirected !== false) out.reasons.push(redirectedViewReason(out.view));
  out.ok = out.reasons.length === 0;
  return out;
}

/** Records the gate results in the run folder (help text and flag comparison). */
export function recordGates(ctx, prefix, gates) {
  ctx.out.writeText('code-agent-host-help.txt', `$ ${gates.help.command}\n# VS Code ${gates.version.version}, exit ${gates.help.exitCode}\n\n${gates.help.text}`);
  const table = { ...HOST_CLI, flags: HOST_CLI.flags.map((f) => ({ ...f, expect: f.expect?.source ?? null })) };
  ctx.out.writeJson('host-cli.json', {
    recordedAt: new Date().toISOString(),
    vscode: gates.version,
    stagedUpdate: gates.stagedUpdate,
    stagedLeftovers: gates.stagedLeftovers,
    stagedLeftoversNote: gates.stagedLeftovers?.length ? 'Staged copies byte-identical to the installed files (new_code.cmd also runs the installed version folder): leftovers of an applied update, not a pending one. Never spawned.' : undefined,
    table,
    check: gates.flags,
    view: gates.view ?? null,
  });
  const leftovers = gates.stagedLeftovers?.length ? `; leftover staged copies identical to the installed files, not an update: ${gates.stagedLeftovers.join(', ')}` : '';
  ctx.check(`${prefix}-gate-vscode-version`, `${MIN_VSCODE} or later`, `${gates.version.version}${gates.stagedUpdate ? `; an update is pending (${gates.stagedUpdate.reasons.join('; ')}): the launcher is compared before and after the run` : ''}${leftovers}`, true, 'host-cli.json#vscode');
  ctx.check(`${prefix}-gate-host-flags`, `${gates.flags.required.join(', ')} in live help, each described as HOST_CLI expects; Usage names ${HOST_CLI.tunnelExe}`, `all present and as described${gates.flags.missingOptional.length ? `; optional missing: ${gates.flags.missingOptional.join(', ')}` : ''}${gates.flags.meaningChangedOptional.length ? `; optional described differently: ${gates.flags.meaningChangedOptional.join(', ')}` : ''}; Usage ${gates.flags.usageBinary}`, true, 'host-cli.json#check');
  ctx.check(`${prefix}-gate-real-view`, 'the runner sees the real %LOCALAPPDATA%, not a packaged app\'s private copy (a probe file written to our folder appears in no package\'s LocalCache)',
    `real view; private copies of co-team found in ${gates.view?.privateCopies?.length ? gates.view.privateCopies.join(', ') : 'no package'} (the owner decides about them)`, true, 'host-cli.json#view');
}

/** Refusal: prints why and returns exit code 2. Nothing has been spawned or written. */
export function refuse(script, reasons) {
  console.error(`${script}: refused; nothing was started.`);
  for (const r of reasons) console.error(`  - ${r}`);
  return 2;
}

/** The dry-run lines for the gates and C1. Spawns nothing and reads only files. */
export function describeGatesAndC1(vscode, paths, { ownerFlag = false, agentFolderEnv = false } = {}) {
  const recorded = newestRecordedHostHelp();
  const offline = recorded ? checkHostFlags(recorded.text) : null;
  const staged = recordedStagedHostHelp();
  const stagedCheck = staged ? checkHostFlags(staged.text) : null;
  const summary = (c) => `required flags ${c.missingRequired.length ? `MISSING ${c.missingRequired.join(', ')}` : 'all present'}, ${c.meaningChanged.length ? `DESCRIBED DIFFERENTLY ${c.meaningChanged.join(', ')}` : 'each described as expected'}; Usage ${c.usageBinary}`;
  const lines = [
    'Gates, checked live at run time (nothing below is run now):',
    ...(ownerFlag ? ['  --owner-present must be given: only the owner may accept terms the host shows'] : []),
    '  the runner runs in a terminal outside VS Code',
    '  the runner sees the real %LOCALAPPDATA%: a probe file written to %LOCALAPPDATA%\\co-team\\poc\\ must appear in no packaged app\'s private copy (%LOCALAPPDATA%\\Packages\\<package>\\LocalCache\\Local\\); an agent\'s shell inside a packaged app is refused',
    '  no process runs from our host folder (a leftover of a runner killed hard is reported, ended by PID; a leftover token file is deleted)',
    '  the installed VS Code only: never a staged update copy (new_*)',
    `  ${quoteCmd(vscode.cli)} --version must report ${MIN_VSCODE} or later`,
    `  ${quoteCmd(vscode.cli)} ${HOST_CLI.subcommand.join(' ')} --help must list ${HOST_CLI.flags.filter((f) => f.required).map((f) => f.flag).join(' ')}, each described as HOST_CLI expects, and name ${HOST_CLI.tunnelExe} in Usage`,
    offline
      ? `  offline against the newest recorded help of an installed build (${recorded.runId}, VS Code ${/# VS Code ([\d.]+)/.exec(recorded.text)?.[1] ?? '?'}): ${summary(offline)}`
      : '  no recorded help found for an offline comparison',
    ...(stagedCheck ? [`  offline against the help of the staged, not installed ${staged.version} (help text only): ${summary(stagedCheck)}${stagedCheck.usageMatches ? '' : ' (the staged file name; refused live)'}`] : []),
    ...(vscode.stagedUpdate ? [`  now: an update is pending (${vscode.stagedUpdate.reasons.join('; ')}); the run compares the launcher before and after`] : []),
    ...(vscode.stagedLeftovers?.length ? [`  now: leftover staged copies identical to the installed files (not a pending update; never spawned): ${vscode.stagedLeftovers.join(', ')}`] : []),
    `  ${HOST_CLI.tunnelExe}: ${vscode.tunnelExe ?? 'install not found'}${vscode.tunnelExe ? (vscode.tunnelExeExists ? ' (exists)' : ' (missing)') : ''}`,
    ...describeC1(vscode, paths, { agentFolderEnv }),
  ];
  return lines;
}

const quoteCmd = (p) => (p ? `"${p}"` : '<code.cmd not on PATH>');
