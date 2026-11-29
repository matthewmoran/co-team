#!/usr/bin/env node
// A short, fully redacted summary of the latest run on this computer (2026-11-29), for an owner
// who runs the proof of concept alone and wants to show the result: safe to paste into a chat or
// an issue, and it says so at the top.
//
//   node poc\tools\report.mjs                 the newest run of this computer's account
//   node poc\tools\report.mjs --run <runId>   a given run
//
// What it prints: the run id, steps, account binding, result and timings; every check with its
// id, result and redacted observed text; the model; the cost; the plan after sign-in and the
// quota shape after the turn; the ledger total (for the work account without its ceiling).
//
// Safety: it reads only the run's evidence (run.json, checks.json, session.json, c1-host.json,
// turn.json) from this computer's evidence folder (poc\evidence\ for the personal account,
// poc\evidence-private\enterprise\ for the work account), registers this computer's logins and
// private names with the redactor first, redacts the whole text again, and scans it with exactly
// the rules applied to committed evidence (lib/evidence.mjs scanText, the encoded forms
// included). If any hit remains it prints nothing but the rule counts and exits 2.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bindingLib from '../token-bridge/binding.js';
import rendezvous from '../token-bridge/rendezvous.js';
import { EVIDENCE_PRIVATE_DIR, readEnterpriseBinding } from '../lib/enterprise.mjs';
import { redact, registerIdentifier, scanText } from '../lib/evidence.mjs';
import { NANO_AIU_PER_CREDIT, ledgerFile, ledgerTotals, readLedger } from '../lib/ledger.mjs';
import { ACCOUNT_LABEL, SETUP_MACHINE_COMMAND } from '../lib/machine.mjs';
import { EVIDENCE_DIR, LOCALAPPDATA } from '../lib/paths.mjs';

const SCRIPT = 'report.mjs';
export const REPORT_HEADER = 'co-team PoC run report: redacted, and it passed the same scans as committed evidence, so it is safe to paste into a chat or an issue.';
const MAX_OBSERVED = 300;
const RUN_ID = /^\d{8}T\d{6}Z-[A-Za-z0-9]+-\d+$/;

const readJson = (file) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
};

/** The newest run folder (run ids sort by time) under evidenceDir\preflight that has a run.json, or null. */
export function latestRun(evidenceDir) {
  const dir = path.join(evidenceDir, 'preflight');
  if (!existsSync(dir)) return null;
  return readdirSync(dir).filter((d) => RUN_ID.test(d) && existsSync(path.join(dir, d, 'run.json'))).sort().reverse()[0] ?? null;
}

const clip = (s, n = MAX_OBSERVED) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
const secs = (ms) => (typeof ms === 'number' ? `${(ms / 1000).toFixed(1)} s` : '?');

/** The report's lines for one run folder (not yet redacted or scanned). */
export function reportLines({ runDir, evidenceDir, binding }) {
  const run = readJson(path.join(runDir, 'run.json')) ?? {};
  const checks = readJson(path.join(runDir, 'checks.json')) ?? [];
  const session = readJson(path.join(runDir, 'session.json')) ?? {};
  const c1 = readJson(path.join(runDir, 'c1-host.json')) ?? {};
  const turn = readJson(path.join(runDir, 'turn.json'));
  const list = Array.isArray(checks) ? checks : checks.checks ?? [];
  const by = (r) => list.filter((c) => c.result === r);
  const lines = [REPORT_HEADER, ''];
  const took = run.startedAt && run.finishedAt ? Date.parse(run.finishedAt) - Date.parse(run.startedAt) : null;
  // run.json names its binding since 2026-11-29; every earlier run was the personal account's.
  const runBinding = run.binding ?? (typeof run.account === 'string' ? run.account : null);
  lines.push(`Run ${run.runId ?? path.basename(runDir)}: steps ${JSON.stringify(run.steps ?? null)}; account ${runBinding ? ACCOUNT_LABEL[runBinding] ?? runBinding : 'personal (individual; recorded before run.json named its binding)'}${run.signInOnly ? '; sign-in only (no session, no turn)' : ''}`);
  lines.push(`Result: ${run.result ?? '?'} (valid ${run.valid ?? '?'}); started ${run.startedAt ?? '?'}; took ${secs(took)}; turns ${run.turns ?? 0}`);
  const v = run.versions ?? {};
  lines.push(`Versions: VS Code ${v.vscode ?? '?'}, agent-host-protocol package ${v.ahpPackage ?? '?'}, protocol ${v.protocol ?? '?'}, Node ${v.node ?? '?'}`);
  lines.push(`Model: ${run.model ?? session.model?.usageModel ?? 'none recorded'}`);
  lines.push('');
  lines.push(`Checks: ${by('pass').length} passed, ${by('fail').length} failed, ${by('inconclusive').length} inconclusive (${list.length} in all)`);
  for (const r of ['fail', 'inconclusive', 'pass']) {
    for (const c of by(r)) lines.push(`  ${r.toUpperCase().padEnd(12)} ${c.id}: ${clip(c.observed)}`);
  }
  if ((run.errors ?? []).length) lines.push(`Errors: ${run.errors.map((e) => `${e.step}: ${clip(e.error, 200)}`).join('; ')}`);
  lines.push('');
  const t = c1.timings ?? {};
  lines.push(`Timings: host ready ${t.readyMs ?? '?'} ms, initialize ${t.initializeMs ?? '?'} ms; token bridge ${secs(session.bridge?.waitedMs)}; model list ${session.modelsAfterAuth?.waitedMs ?? '?'} ms (${session.modelsAfterAuth?.models?.length ?? '?'} models)${session.ready ? `; session ready ${session.ready.readyAfterTurnStartedMs ?? '?'} ms after the turn started` : ''}${turn ? `; turn ${secs(turn.ms)} (${turn.end?.type ?? '?'})` : ''}`);
  const plan = session.account?.plan;
  lines.push(`Plan after sign-in: ${plan ? (plan.reason ?? (plan.plan ? `plan ${plan.plan}` : `not exposed by the host (${(plan.signals ?? []).length} signals)`)) : 'not recorded'}`);
  const q = session.planAfterTurn;
  if (q) {
    const p = q.premium ?? {};
    lines.push(`Plan after the turn: ${q.mode ?? 'pro-check'}, ${q.result ?? (q.consistentWithPro ? 'pass' : 'inconclusive')}: ${clip(q.reason, 400)}`);
    lines.push(`  quota shape (premium_interactions): entitlement ${p.entitlementRequests ?? '?'}, unlimited ${p.isUnlimitedEntitlement ?? '?'}, overage allowed when exhausted ${p.overageAllowedWithExhaustedQuota ?? '?'}, used ${p.usedRequestsFirst ?? '?'} -> ${p.usedRequestsLast ?? '?'}, reset ${p.resetDate ?? '?'}; ${q.snapshotsSeen ?? 0} snapshots`);
  } else {
    lines.push('Plan after the turn: no turn in this run');
  }
  const cost = run.cost;
  lines.push(cost ? `Cost: ${cost.modelCalls} model calls; tokens input ${cost.tokens?.input ?? '?'}, cached ${cost.tokens?.cached ?? '?'}, output ${cost.tokens?.output ?? '?'}; ${cost.nanoAiu} nano-AIU = ${(cost.nanoAiu / NANO_AIU_PER_CREDIT).toFixed(2)} credits if 1e9 = 1 (Unverified)` : 'Cost: nothing spent (no turn)');
  const ledger = readLedger(ledgerFile(evidenceDir));
  if (ledger.ok) {
    const tot = ledgerTotals(ledger.rows);
    lines.push(`Ledger (${binding === 'enterprise' ? 'the work account\'s own, ceiling not shown' : 'poc/evidence/ledger.json'}): ${tot.runs} runs, ${tot.turns} turns, ${(tot.nanoAiu / NANO_AIU_PER_CREDIT).toFixed(2)} credits spent${binding === 'enterprise' ? '' : ` of ${run.ledgerGate?.beforeStart?.ceilingCredits ?? '?'}`}`);
  } else {
    lines.push(`Ledger: ${ledger.error}`);
  }
  if (run.safety) lines.push(`Safety: token scan hits ${run.safety.tokenScanHits ?? '?'}; %USERPROFILE%\\.copilot unchanged ${run.safety.copilotFolderUnchanged ?? '?'}; other hosts unchanged ${run.safety.otherHostsUnchanged ?? '?'}`);
  return lines;
}

/** Registers every login and private name this computer holds, so the redactor and the scan know them. */
export function registerThisComputer(localAppData = LOCALAPPDATA) {
  const personal = rendezvous.readExpectedLoginFile(bindingLib.expectedLoginFilePath(localAppData));
  if (personal.ok) registerIdentifier(personal.login);
  readEnterpriseBinding({ localAppData });
}

/**
 * Builds the report for this computer's newest run (or `runId`). Returns { ok, code, text } or,
 * when a scan hit remains, { ok: false, code: 2, counts } and no text. Injected for the
 * self-test: localAppData, evidenceDir.
 */
export function buildReport({ runId = null, localAppData = LOCALAPPDATA, evidenceDir = null } = {}) {
  const machine = bindingLib.resolveAccount(null, bindingLib.readMachineAccount(localAppData));
  if (!machine.ok) return { ok: false, code: 2, message: machine.reason };
  const binding = machine.account;
  registerThisComputer(localAppData);
  const dir = evidenceDir ?? (binding === 'enterprise' ? EVIDENCE_PRIVATE_DIR : EVIDENCE_DIR);
  if (runId && !RUN_ID.test(runId)) return { ok: false, code: 2, message: `--run takes a run id such as 20261129T202203Z-P0-9 (the folder name under the evidence folder's preflight\\)` };
  const id = runId ?? latestRun(dir);
  if (!id || !existsSync(path.join(dir, 'preflight', id, 'run.json'))) return { ok: false, code: 2, message: `no run ${runId ? runId : 'yet'} on this computer for the ${ACCOUNT_LABEL[binding]} account: run node poc\\preflight\\p0-step8.mjs --sign-in-only first` };
  const text = redact(reportLines({ runDir: path.join(dir, 'preflight', id), evidenceDir: dir, binding }).join('\n'));
  const scan = scanText(text, { name: 'report' });
  if (scan.totalHits) return { ok: false, code: 2, counts: Object.fromEntries(Object.entries(scan.counts).filter(([, n]) => n)), message: 'the report still matches the evidence scans, so nothing was printed' };
  return { ok: true, code: 0, text, runId: id };
}

export function main(argv = process.argv.slice(2)) {
  let runId = null;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--run') runId = String(argv[++i] ?? '');
    else if (argv[i] === '--help' || argv[i] === '-h') {
      console.log('Usage: node poc\\tools\\report.mjs [--run <runId>]   a redacted summary of this computer\'s newest run (or that run), safe to paste');
      return 0;
    } else {
      console.error(`${SCRIPT}: unknown argument ${argv[i]}; run it without arguments, or with --run <runId>`);
      return 2;
    }
  }
  const r = buildReport({ runId });
  if (r.ok) {
    console.log(r.text);
    return 0;
  }
  console.error(`${SCRIPT}: refused: ${r.message}.`);
  if (r.counts) {
    console.error(`  scan hits by rule (no values): ${Object.entries(r.counts).map(([k, n]) => `${k} ${n}`).join(', ')}`);
    console.error('  Fix: do not paste anything from this run; send only its run id, and look at the run folder yourself (or with the operator).');
  } else if (/not set up/.test(r.message)) {
    console.error(`  Fix: run ${SETUP_MACHINE_COMMAND} first.`);
  }
  return r.code;
}

if (process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) process.exitCode = main();
