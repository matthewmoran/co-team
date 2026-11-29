#!/usr/bin/env node
// Preflight P0 step 6 (docs/12-proof-of-concept-plan.md, "Before the first run (preflight P0)"):
// a first run of C1 steps 1 to 6 without authentication, with PowerShell 5.1 only, recording
// first-run behaviour (output, downloads, prompts, timings). The owner accepts any terms it
// presents, or stops the proof of concept.
//
//   node poc/preflight/p0-step6.mjs --dry-run           print exactly what would run; spawns nothing
//   node poc/preflight/p0-step6.mjs --plan              print the steps and turn budget (0)
//   node poc/preflight/p0-step6.mjs --owner-present     run it (the owner is at the machine)
//
// Options for the owner's decisions: --owner-accepted-terms <id> (the owner accepted exactly that
// terms text); --owner-allows-vscode-agent-folder (the owner approved setting the undocumented
// VSCODE_AGENT_FOLDER for the host; off by default). It runs only on a computer set up for the
// personal account (machine.json, lib/machine.mjs): on the work computer the enterprise binding's
// first contact is p0-step8.mjs --sign-in-only, and a computer that is not set up refuses.
//
// Refuses unless --owner-present is given and `code --version` reports 1.148 or later, and when a
// flag of HOST_CLI (poc/lib/host.mjs) is missing from the live `code agent host --help` or is no
// longer described the way HOST_CLI expects, or when the CLI found is a staged update copy. If the host
// shows terms or waits for input, nothing is answered: the text is relayed, the host is stopped
// and the script exits with code 3. Exit codes: 0 pass, 1 a check failed, 2 refused, 3 stopped
// for the owner.
//
// Evidence: poc/evidence/preflight/<runId>/ (first-run.json, c1-host.json, endpoint.json,
// initialize.json, root-state.json, host-output.txt, host-cli.json, code-agent-host-help.txt,
// run.json, checks.json) and poc/evidence/safety/<runId>/; redacted host output and traffic in
// poc/evidence/.raw/<runId>/ (git-ignored).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describeGatesAndC1, liveGates, promptForEvidence, recordGates, refuse, relayText, runC1 } from '../lib/c1.mjs';
import { installRunGuard } from '../lib/cleanup.mjs';
import { clientIdFor } from '../lib/client.mjs';
import { checkAccountBinding, hostPaths, launcherTarget, resolveVscode, sleep } from '../lib/host.mjs';
import { resolveRunAccount } from '../lib/machine.mjs';
import { POC_DIR } from '../lib/paths.mjs';
import { dropEmptyRawDir, finishRun, firstLine, safetyAfter, safetyBefore, scrubForEvidence, startRun } from '../lib/runner.mjs';

const SCRIPT = 'p0-step6.mjs';
const PREFIX = 'P0-06';
const STEPS = [
  'Gates: --owner-present; runner outside VS Code; installed build, not a staged copy; code --version >= 1.148.0; HOST_CLI flags in live code agent host --help, each described as expected',
  'Safety before: default registry listing; %USERPROFILE%\\.copilot snapshot',
  'C1 step 1: host folders under %LOCALAPPDATA%\\co-team\\poc\\hosts\\<account>\\ (user-data, server-data, copilot-home, cli-data)',
  'C1 step 2: per-run connection token in a file',
  'C1 step 3: spawn code agent host (via code-tunnel.exe) with --new-instance --foreground --idle-timeout 1800 and isolated folders, COPILOT_HOME set',
  'C1 step 4: find our registry entry (token compared in memory); check it is in our own registry, loopback tcp, PID in our tree; terms or a prompt stop the run unanswered',
  'C1 step 5: connect, initialize offering 1.1.0, clientId coteam-poc-p0',
  'C1 step 6: subscribe ahp-root://; record providers, protected resources, models',
  'Settle period collecting output; stop the host by its PID; delete the token file',
  'Safety after; token scans; run.json and checks.json',
];

function parseArgs(argv) {
  const opts = { account: null, readyTimeoutS: 300, settleS: 15, stallS: 20, acceptedTermsIds: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--plan') opts.plan = true;
    else if (a === '--owner-present') opts.ownerPresent = true;
    else if (a === '--owner-accepted-terms') {
      // Only after the owner has said, in their own words, that they accept the terms text with this id.
      const id = String(argv[++i] ?? '').toLowerCase();
      if (!/^[0-9a-f]{12}$/.test(id)) throw new Error('--owner-accepted-terms takes the 12-digit terms text id the runner printed');
      opts.acceptedTermsIds.push(id);
    }
    else if (a === '--owner-allows-vscode-agent-folder') opts.agentFolderEnv = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--account') opts.account = String(argv[++i] ?? '');
    else if (a === '--ready-timeout') opts.readyTimeoutS = Number(argv[++i]);
    else if (a === '--settle') opts.settleS = Number(argv[++i]);
    else if (a === '--stall') opts.stallS = Number(argv[++i]);
    else throw new Error(`unknown argument: ${a}`);
  }
  if (opts.account !== null) checkAccountBinding(opts.account);
  for (const k of ['readyTimeoutS', 'settleS', 'stallS']) if (!Number.isFinite(opts[k]) || opts[k] < 0) throw new Error(`bad value for ${k}`);
  return opts;
}

function printDryRun(vscode, opts) {
  const paths = hostPaths(opts.account);
  console.log(`P0 step 6 dry run (${opts.account}): nothing is spawned, connected or written. Turn budget 0.\n`);
  for (const l of describeGatesAndC1(vscode, paths, { ownerFlag: true, agentFolderEnv: Boolean(opts.agentFolderEnv) })) console.log(l);
  console.log(`  readiness timeout ${opts.readyTimeoutS} s; a question-like last line silent for ${opts.stallS} s counts as waiting for input`);
  console.log('Run guard: uncaught exception, unhandled rejection, SIGINT, SIGTERM, SIGBREAK -> one cleanup (end the host tree by recorded PID, verify, delete the token file, write cleanup.json, run.json, checks.json), then exit non-zero');
  console.log(`C1 step 5: AhpClient over the endpoint from the entry: tcp -> WebSocketTransport ws://<loopback host>:<port>/?tkn=[REDACTED]; socket -> PipeWebSocketTransport on the entry's pipe with /?tkn=[REDACTED]`);
  console.log(`  initialize { clientId: '${clientIdFor('P0')}', protocolVersions: ['1.1.0'] }`);
  console.log("C1 step 6: subscribe { channel: 'ahp-root://' }");
  console.log(`Settle ${opts.settleS} s, then stop. No authenticate, no session, no turn.`);
  return 0;
}

const packageVersion = () => {
  try {
    return JSON.parse(readFileSync(path.join(POC_DIR, 'node_modules', '@microsoft', 'agent-host-protocol', 'package.json'), 'utf8')).version;
  } catch {
    return null;
  }
};

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (e) {
    return refuse(SCRIPT, [firstLine(e)]);
  }
  if (opts.help) {
    console.log('Usage: node poc/preflight/p0-step6.mjs (--dry-run | --plan | --owner-present) [--owner-accepted-terms <id>]... [--owner-allows-vscode-agent-folder] [--account individual] [--ready-timeout 300] [--settle 15] [--stall 20]');
    return 0;
  }
  if (opts.plan) {
    console.log('Preflight P0 step 6 (docs/12). Turn budget 0; no authentication.');
    STEPS.forEach((s, i) => console.log(`  ${String(i + 1).padStart(2)}  ${s}`));
    return 0;
  }
  // One machine, one account: the computer's setting decides; step 6 writes its evidence under
  // poc\evidence\ (public) and runs only on a computer set up for the personal account.
  const machine = resolveRunAccount(opts.account);
  const refusal = !machine.ok ? machine.reason
    : machine.account !== 'individual' ? 'step 6 runs only on a computer set up for the personal account; on this work computer the first contact is node poc\\preflight\\p0-step8.mjs --sign-in-only'
      : null;
  if (refusal) {
    if (opts.dryRun) {
      console.log('P0 step 6 dry run: nothing is spawned, connected or written.\n');
      console.log(`A real run refuses here, before anything starts (exit 2): ${refusal}.`);
      return 0;
    }
    return refuse(SCRIPT, [refusal]);
  }
  opts.account = machine.account;
  const vscode = resolveVscode();
  if (opts.dryRun) return printDryRun(vscode, opts);
  if (!opts.ownerPresent) {
    return refuse(SCRIPT, ['--owner-present is required: the host may show first-run terms that only the owner may accept. Run it with the owner at the machine.']);
  }
  const gates = liveGates(vscode);
  if (!gates.ok) return refuse(SCRIPT, gates.reasons);

  const ctx = startRun({ experiment: 'P0', group: 'preflight', steps: [6], account: opts.account, route: 'dedicated' });
  console.log(`P0 run ${ctx.runId}, step 6 (${opts.account})`);
  let exitCode = null;
  let c1 = null;
  let relayed = null;
  let launcherBefore = null;
  // One finish for the normal end and for the run guard's cleanup (lib/cleanup.mjs): any uncaught
  // error, unhandled rejection or signal ends the host tree by recorded PID, deletes the token
  // file, writes the evidence and exits non-zero.
  let finalizing = null;
  const finalize = () => (finalizing ??= (async () => {
    const rec = c1?.rec ?? {};
    const firstRun = {
      recordedAt: new Date().toISOString(),
      shell: 'Windows PowerShell 5.1 only (P0 step 6); PowerShell 7 not installed yet',
      account: opts.account,
      foldersBefore: rec.foldersBefore ?? null,
      status: c1?.status ?? 'error',
      timingsMs: rec.timings ?? null,
      stopMs: rec.stop?.stopMs ?? null,
      output: rec.output ?? null,
      promptOrTerms: relayed ? promptForEvidence(relayed) : null,
      termsAcceptedByOwner: rec.supervisorLog?.termsAccepted ?? [],
      supervisorLog: rec.supervisorLog ? { path: rec.supervisorLog.path, insideHostFolder: rec.supervisorLog.insideHostFolder, linesThisRun: rec.supervisorLog.linesThisRun, serverDownload: rec.supervisorLog.serverDownload } : null,
      defaultAgentFolder: rec.defaultAgentFolder ? { unchanged: rec.defaultAgentFolder.unchanged, onlySupervisorLog: rec.defaultAgentFolder.onlySupervisorLog, supervisorLog: rec.defaultAgentFolder.supervisorLog, vscodeAgentFolderSet: rec.defaultAgentFolder.vscodeAgentFolderSet } : null,
      processTree: rec.stop?.treeBefore ?? null,
      dataDirsAfter: rec.dataDirsAfter ? Object.fromEntries(Object.entries(rec.dataDirsAfter).map(([k, v]) => [k, { fileCount: v.fileCount, totalBytes: v.totalBytes }])) : null,
      progressNotifications: rec.traffic?.notifications ?? [],
      note: 'Downloads are inferred from output lines (downloadHints in output), the supervisor log (serverDownload) and the files the host created in its own folders (c1-host.json#dataDirsAfter). The lazy first-use download of the provider runtime is expected at the first createSession (step 8), reported through progress notifications.',
    };
    ctx.out.writeJson('first-run.json', firstRun);
    ctx.check(`${PREFIX}-first-run-recorded`, 'first-run output, prompts, timings and created files recorded', `${rec.output?.lines ?? 0} output lines, ${rec.output?.downloadHints?.length ?? 0} download-like, folders after: ${firstRun.dataDirsAfter ? Object.entries(firstRun.dataDirsAfter).map(([k, v]) => `${k} ${v.fileCount} files`).join(', ') : 'n/a'}`, Boolean(c1), 'first-run.json');
    ctx.check(`${PREFIX}-no-terms-or-prompt`, 'no terms shown and no input awaited (otherwise the owner decides)', relayed ? `${relayed.kind}: not answered; host stopped; owner decision needed` : 'none seen', relayed ? 'inconclusive' : true, 'first-run.json#promptOrTerms');
    if (ctx.before) await safetyAfter(ctx, { defaultUserDataDir: vscode.userData.dir, ourPids: ctx.ourPids ?? (rec.pid ? [rec.pid] : []) });
    const launcherAfter = launcherTarget(vscode.installRoot);
    const valid = launcherBefore === launcherAfter;
    ctx.check(`${PREFIX}-S-vscode-unchanged`, 'VS Code launcher target unchanged during the run (run validity)', valid ? `unchanged (${launcherAfter})` : `${launcherBefore} -> ${launcherAfter}`, valid);
    if (relayed) exitCode = 3;
    const code = finishRun(ctx, { valid, exitCode });
    dropEmptyRawDir(ctx);
    return code;
  })());
  installRunGuard(ctx, { script: SCRIPT, prefix: PREFIX, finish: finalize });
  ctx.versions.vscode = gates.version.version;
  ctx.versions.ahpPackage = packageVersion();
  ctx.check(`${PREFIX}-gate-owner-present`, '--owner-present given', `given${opts.acceptedTermsIds.length ? `; terms text ids the owner accepted: ${opts.acceptedTermsIds.join(', ')}` : ''}; VSCODE_AGENT_FOLDER ${opts.agentFolderEnv ? 'set (owner opted in)' : 'not set (default)'}`, true);
  recordGates(ctx, PREFIX, gates);
  launcherBefore = launcherTarget(vscode.installRoot);
  await safetyBefore(ctx, { defaultUserDataDir: vscode.userData.dir });

  try {
    c1 = await runC1(ctx, { prefix: PREFIX, account: opts.account, clientId: clientIdFor('P0'), vscode, readyTimeoutMs: opts.readyTimeoutS * 1000, stallLimitMs: opts.stallS * 1000, acceptedTermsIds: opts.acceptedTermsIds, agentFolderEnv: Boolean(opts.agentFolderEnv) });
    if (c1.status === 'prompt') relayed = c1.prompt;
    if (c1.status === 'ready') {
      const until = Date.now() + opts.settleS * 1000;
      while (Date.now() < until && !relayed) {
        relayed = c1.checkPrompt();
        await sleep(500);
      }
      await c1.stop(relayed ? 'terms or prompt after readiness' : 'step 6 complete');
    }
  } catch (e) {
    ctx.errors.push({ step: 6, error: firstLine(e) });
    ctx.check(`${PREFIX}-step`, 'step 6 completes', `error: ${firstLine(e)}`, false);
  } finally {
    await ctx.emergencyStop?.('end of run');
  }

  const code = await finalize();
  if (c1 && !['ready', 'prompt'].includes(c1.status) && c1.tail?.length) {
    console.log(`\nThe host was not ready (${c1.status}). Last output lines (scrubbed; all of it in host-output.txt):`);
    for (const l of c1.tail) console.log(`  | ${l}`);
  }

  if (relayed) {
    console.log('\nThe agent host showed terms or is waiting for input. Nothing was answered and the host was stopped.');
    console.log('Text shown by the host (scrubbed of tokens and pipe paths):');
    console.log(relayText(relayed));
    console.log('\nOwner: read the text above (also in first-run.json). If it is acceptable, accept it yourself by the means it names;');
    console.log('the runner never answers prompts or accepts terms. Then ask the operator to re-run this step.');
    if (relayed.terms) console.log(`If you accept exactly this terms text, the operator re-runs with --owner-accepted-terms ${relayed.terms.id}; any other text still stops the run.`);
    console.log('If it is not acceptable, stop the proof of concept (docs/12, preflight step 6).');
  }
  return code;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (e) => {
    console.error(`${SCRIPT}: ${firstLine(e)}`);
    process.exitCode = 1;
  },
);
