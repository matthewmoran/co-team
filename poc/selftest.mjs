#!/usr/bin/env node
// Self-test of the PoC tooling that needs no VS Code, no agent host and no account:
//
//   1  node --check on every script under poc/ (node_modules and evidence excluded)
//   2  units: HOST_CLI flag check against the recorded 1.142 help and the staged 1.148.0 help
//      (help text only), including refusal when a flag is removed, a flag's description no longer
//      says what we rely on, or the Usage line names another binary; the staged evidence files'
//      names and first lines; command building (idle timeout, CLI data folder, staged copies
//      refused); the C1 step-4 endpoint assessment; help text made safe for evidence; prompt and
//      terms detection, the C4 policy, PowerShell detection
//   3  token bridge over a real named pipe between lib/token-bridge-listener.mjs and the bridge's
//      own client code (token-bridge/protocol.js) with a fake token: a wrong pairing code, a bad
//      proof, a pipe squatter that does not know the code, a scope outside ALLOWED_SCOPES, the
//      good path, and reuse of a used code
//   4  C1 steps 5 to 7, C2, C3 and C4 against a fake AHP host over TCP (the package's own
//      WebSocketTransport) and over a named pipe (lib/ws-pipe.mjs); wrong connection token
//      refused; invalid GitHub token reported; traffic written redacted
//   5  --dry-run and --plan of p0-step6.mjs and p0-step8.mjs, and step 6 without
//      --owner-present, each with child_process, net and WebSocket blocked in the child (with a
//      positive control showing the block works)
//   5b C1 steps 2 to 4 and the stop with a stand-in host process (plain Node reading the same
//      flags; not an agent host): terms detected and not answered, registry entry matched by
//      token, stop by PID, token file deleted
//   5c cleanup on every failure path (2026-11-29, after run 20261129T171145Z-P0-6 left a signed-in
//      host tree running): leftover processes in our own host folder found and ended by PID, a
//      sibling folder untouched; the tree tracker ending the children of a supervisor that
//      exited; and child runs (selftest/cleanup-child.mjs, with the run guard) for an RPC error
//      from createSession, an exception and an unhandled rejection after sign-in, a supervisor
//      that exits while its children live, and a crash while the bridge's request file exists:
//      each must end with no stand-in process alive, the token (and request) file gone, a
//      non-zero exit and written evidence
//   6  a byte scan proving the fake tokens and fake logins appear in no file under poc/ (UTF-8
//      and UTF-16LE)
//
// Also (2026-11-29): the session address forms tried in order against a fake host that rejects a
// wrong form as the 1.148.0 host did, exactly one session, the bounded wait for the model list
// after sign-in, the approval rule for VS Code's `default`, the redirected-view probe, and the
// bridge rendezvous (request file, automatic flow, standing consent).
//
// Account guard (lib/account-guard.mjs, 2026-11-29): the expectation sources and their refusals,
// the label check, the confirmation authenticate, createSession and turns require, the keyed login
// hash, the plan check after sign-in, the bridge's version 2 (provider and label), the fake host
// flow with a wrong account and with a pooled plan, exit 5 without an expectation and the
// redaction and scan of logins, machine name, Windows account name, user SIDs and profile paths.
// Agent folder: VSCODE_AGENT_FOLDER only with the owner's opt-in; a change of the supervisor's log
// alone is an observation.
//
// After run 20261129T202203Z-P0-9 (13 tests): service request identifiers replaced by the evidence
// writer and counted by the scan; the %USERPROFILE%\.copilot process-log attribution (our PID
// fails, a live process outside our tree passes with its names, anything else inconclusive); the
// plan after the first turn from quota snapshots, and the block on further turns; the cost per
// turn from P0-9's own turn.json; the credit ledger and its gate (missing, malformed, over the
// ceiling, a lowered ceiling, a refused turn); the file-edit C4 policy; the file change's verify
// and restore on temporary git repositories (never the demo); the file-change flow against the
// fake host's edit play (confirmed, auto-confirmed, by a shell, none); the plan check refusing a
// second turn; the file-change dry run and refusal; the ledger refusal (exit 6) of both signed-in
// scripts; and a child run whose run guard restores the target after a crash.
//
//   node poc/selftest.mjs
//
// Writes only poc/evidence/.raw/selftest-<stamp>/ (traffic of the fake host runs), removed at the
// end after the scan. Exit code 0 when every test passes.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import {
  ACCOUNT_GUARD_EXIT, LOGIN_SHAPE, PRO_PREMIUM_ENTITLEMENT, checkBridgeAccount, confirmAccount, inspectPlanSignals, inspectQuotaAfterTurn, loginHash, readExpectedLogin, requireConfirmedAccount, terminalLines,
} from './lib/account-guard.mjs';
import { checkPrivateEvidenceIgnored, readEnterpriseBinding } from './lib/enterprise.mjs';
import {
  EvidenceWriter, LISTED_SESSION_ID, PUBLIC_UNMASKED_EVIDENCE, SERVICE_ID_KEYS, SERVICE_ID_MARKER, countListedSessionIds, decodeRun, helpTextForEvidence, listedIdPlaceholder, maskEvidenceFile, maskListedSessionIds, redact, registerIdentifier, registerSecret, scanText, scanTree,
  scrubServiceIds, scrubServiceIdsText,
} from './lib/evidence.mjs';
import {
  FILE_CHANGE_LINE, classifyEditOutcome, compareContent, expectedContent, fileChangeTurn, headContent, porcelain, recordFileChangeChecks, recordRestore, restoreTarget, verifyFileChange,
} from './lib/file-change.mjs';
import {
  BudgetGateError, LEDGER_EXIT, POC_CREDIT_CEILING, addTurnCost, appendLedgerRow, createEmptyLedger, describeGate, ledgerFile, ledgerGate, ledgerRowFor, ledgerTotals, modelCallsOf, parseCreditCeiling, projectTurnNanoAiu, readLedger, turnCost,
} from './lib/ledger.mjs';
import { COPILOT_PROVIDER, authenticate, connectAndInitialize, openTransport, pickProtectedResource, subscribeRoot, trafficRecorder, waitForModels } from './lib/client.mjs';
import {
  HOST_CLI, HOST_DIR_KEYS, assessEndpoint, buildHostCommand, checkAccountBinding, checkHostFlags, classifyAgentFolderChange, createTreeTracker, detectPrompt, detectUnacceptedPrompt,
  endLeftoverHosts, filesContaining, findEndpointEntry, flagNamesOf, hostDirKeys, hostPaths, inspectStagedUpdate, isStagedCopy, listProcesses, parseHelpFlagText, prepareHostDirs, processesUnder,
  readSupervisorLog, stagedUpdate, startHost, stopHost, supervisorLogPath, termsText, waitForReady, writeConnectionToken,
} from './lib/host.mjs';
import { DEMO_REPO_DIR, EVIDENCE_DIR, HOME, POC_DIR } from './lib/paths.mjs';
import { reportSlowRequests, reportWait, withProgress } from './lib/progress.mjs';
import { detectRedirectedView, redirectedViewReason } from './lib/real-view.mjs';
import { compareRegistryEntries, describeRegistryComparison, listEndpointEntries, pidAlive } from './lib/registry.mjs';
import { appendUsage, classifyCopilotChanges, copilotCheckResult, newestRecordedHostHelp, processNamesFor, recordedStagedHostHelp, scrubForEvidence } from './lib/runner.mjs';
import {
  NEXT_FORM_CODES, SESSION_URI_FORMS, TurnBudget, chooseIsolation, createConfigFrom, createSessionAndWait, createSessionWithCandidates, detectPowerShell, disposeSession,
  effectiveApprovalMode, extractShellCommand, isManualApproval, listSessionResources, makeC4Policy, makeFileEditPolicy, pathsNamed, pickOnceApproveOption, resolveConfig, runTurn, sessionIdFor, sessionUriFor, sessionsListedAgain, shellReason, turnIdFor,
} from './lib/session.mjs';
import { runSessionFlow } from './lib/session-flow.mjs';
import { clearRequestFile, startTokenBridgeListener } from './lib/token-bridge-listener.mjs';
import { listen, startFakeHost } from './selftest/fake-ahp-host.mjs';
import bindingLib from './token-bridge/binding.js';
import bridgeProtocol from './token-bridge/protocol.js';
import rendezvous from './token-bridge/rendezvous.js';

const { AUTH_PROVIDER_ID, LineChannel, PROTOCOL, makePairingCode, parsePairingCode, pipePathFor, proof, randomChallenge, sendTokenOverPipe } = bridgeProtocol;

const b62 = (n) => {
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  return [...randomBytes(n)].map((b) => abc[b % 62]).join('');
};
// Fake secrets for this run only. Neither may appear in any file under poc/ afterwards.
const FAKE_GITHUB_TOKEN = `gho_${b62(36)}`;
const FAKE_CONNECTION_TOKEN = randomBytes(32).toString('base64url');
registerSecret(FAKE_CONNECTION_TOKEN);
const STAMP = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
const RAW_DIR = path.join(EVIDENCE_DIR, '.raw', `selftest-${STAMP}`);
// Fake GitHub logins for the account guard, random per run so they appear in no source file
// either; neither may appear in any file under poc/ afterwards.
const FAKE_LOGIN = `octo-${randomBytes(4).toString('hex')}`;
const OTHER_LOGIN = `work-${randomBytes(4).toString('hex')}`;
// The enterprise binding's fake work login and private name (2026-11-29), random per run; neither
// may appear in any file under poc/ afterwards either.
const WORK_LOGIN = `wk-${randomBytes(4).toString('hex')}`;
const PRIVATE_NAME = `corp-${randomBytes(4).toString('hex')}`;
/** A complete enterprise binding with the fake values. */
const GOOD_BINDING = { login: WORK_LOGIN, accountKind: 'github.com', employerApproval: { approved: true, date: '2026-11-29', note: 'selftest' }, creditCeiling: 10, privateNames: [PRIVATE_NAME] };
const KEY_FILE = path.join(RAW_DIR, 'guard', 'account-hash-key');
const fakeSession = (token = FAKE_GITHUB_TOKEN, { accountLabel = FAKE_LOGIN, provider = AUTH_PROVIDER_ID, scopes = ['read:user'] } = {}) => async () => ({ token, scopes, accountLabel, provider });
/** A confirmation minted the way p0-step8 mints it: expectation, bridge label, check, confirm. */
const confirmedFor = (label = FAKE_LOGIN, expected = FAKE_LOGIN) => {
  const exp = readExpectedLogin({ cliLogin: expected, file: path.join(RAW_DIR, 'guard', 'none.txt') });
  return confirmAccount({ expected: exp, check: checkBridgeAccount({ expected: exp, delivered: { provider: 'github', accountLabel: label } }), keyFile: KEY_FILE });
};

const results = [];
async function test(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`  pass  ${name} (${Date.now() - t0} ms)`);
  } catch (e) {
    results.push({ name, ok: false, error: String(e?.message ?? e) });
    console.log(`  FAIL  ${name}: ${String(e?.message ?? e).split('\n')[0]}`);
  }
}

// ---------------------------------------------------------------- 1 node --check

function scripts(dir) {
  const out = [];
  for (const d of readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', 'evidence', '.git'].includes(d.name)) continue;
    const full = path.join(dir, d.name);
    if (d.isDirectory()) out.push(...scripts(full));
    else if (/\.(mjs|cjs|js)$/.test(d.name)) out.push(full);
  }
  return out;
}

// ---------------------------------------------------------------- 4 fake AHP host (selftest/fake-ahp-host.mjs)

/** A minimal run context for lib/session-flow.mjs: checks in memory, files in memory, prefix ST. */
const flowCtx = () => {
  const ctx = { checks: [], turns: 0, files: {} };
  ctx.out = { writeJson: (name, value) => { ctx.files[name] = value; } };
  ctx.check = (id, expected, observed, ok) => {
    const result = ok === 'inconclusive' ? 'inconclusive' : ok ? 'pass' : 'fail';
    ctx.checks.push({ id, observed: String(observed), result });
    return result;
  };
  ctx.get = (suffix) => ctx.checks.find((c) => c.id === `ST-${suffix}`) ?? null;
  ctx.failed = () => ctx.checks.filter((c) => c.result === 'fail').map((c) => c.id);
  return ctx;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A throwaway git repository under the self-test's raw folder (never the real demo repository). */
const TEMP_README = '# selftest\n\nA throwaway repository.\n\n- Tests: `node --test`.\n';
const makeTempRepo = (name) => {
  const repo = path.join(RAW_DIR, 'repos', name);
  mkdirSync(path.join(repo, 'src'), { recursive: true });
  const g = (...args) => {
    const r = spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8', windowsHide: true });
    if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
    return r.stdout;
  };
  const init = spawnSync('git', ['init', '-q', '-b', 'main', repo], { encoding: 'utf8', windowsHide: true });
  if (init.status !== 0) throw new Error(`git init: ${init.stderr}`);
  for (const [k, v] of [['user.name', 'co-team PoC selftest'], ['user.email', 'selftest@co-team.invalid'], ['core.autocrlf', 'false']]) g('config', '--local', k, v);
  writeFileSync(path.join(repo, 'README.md'), TEMP_README);
  writeFileSync(path.join(repo, 'src', 'a.js'), "'use strict';\n");
  g('add', '-A');
  g('commit', '-q', '-m', 'selftest repository');
  assert.ok(path.relative(DEMO_REPO_DIR, repo).startsWith('..'), 'never the real demo repository');
  return { repo, g, readme: path.join(repo, 'README.md'), other: path.join(repo, 'src', 'a.js') };
};
const P09 = path.join(EVIDENCE_DIR, 'preflight', '20261129T202203Z-P0-9');
const readP09 = (f) => JSON.parse(readFileSync(path.join(P09, f), 'utf8'));

const PS51 = '\r\nMajor  Minor  Build  Revision\r\n-----  -----  -----  --------\r\n5      1      26100  7462\r\n\r\n';
const PS7 = '\nMajor  Minor  Patch  PreReleaseLabel BuildLabel\n-----  -----  -----  --------------- ----------\n7      4      6\n';

/** C1 5 to 7, C2, C3, C4 against the fake host at endpoint; returns what the checks need. */
async function fullFlow(endpoint, label) {
  const recorder = trafficRecorder(path.join(RAW_DIR, `traffic-${label}.jsonl`));
  const { client, init, transportKind } = await connectAndInitialize({ endpoint, connectionToken: FAKE_CONNECTION_TOKEN, clientId: 'coteam-poc-selftest', onFrame: recorder.onFrame });
  try {
    assert.equal(init.protocolVersion, '1.1.0');
    const { root } = await subscribeRoot(client);
    const pr = pickProtectedResource(root);
    assert.equal(pr.provider, 'copilotcli', 'the default provider is the 1.148.0 id');
    assert.equal(pr.resource, 'https://api.github.com');
    assert.deepEqual(pr.scopes, ['read:user'], 'the required resource of copilotcli, not another provider\'s');
    // The token and the account label reach the runner through the bridge, as in p0-step8; the
    // account guard confirms the label against the expected login before anything is sent.
    const expected = readExpectedLogin({ cliLogin: FAKE_LOGIN, file: path.join(RAW_DIR, 'guard', 'none.txt') });
    const listener = await startTokenBridgeListener({ scopes: pr.scopes, timeoutMs: 10_000 });
    const sent = await sendTokenOverPipe({ pairingCode: listener.pairingCode, getSession: fakeSession(FAKE_GITHUB_TOKEN, { scopes: pr.scopes }) });
    assert.equal(sent.sent, true);
    let delivered = await listener.token;
    assert.equal(delivered.provider, 'github');
    const guard = checkBridgeAccount({ expected, delivered });
    assert.equal(guard.ok, true, guard.reason);
    const account = confirmAccount({ expected, check: guard, keyFile: KEY_FILE });
    const bad = await authenticate(client, { resource: pr.resource, account, tokenProvider: async () => ({ token: 'not-a-real-token' }) });
    assert.equal(bad.ok, false);
    assert.equal(bad.error.code, -32007);
    const good = await authenticate(client, { resource: pr.resource, account, tokenProvider: async () => delivered });
    delivered = null;
    assert.equal(good.ok, true, JSON.stringify(good.error));
    const after = await subscribeRoot(client);
    after.subscription.close().catch(() => {});
    const plan = inspectPlanSignals({ root: after.root, authResult: good.result });
    account.recordPlan(plan);
    assert.equal(plan.pooledOrEnterprise, false, plan.reason);
    assert.ok(plan.signals.some((s) => s.path === 'root.config.values.githubEnterpriseUri' && s.set === false), 'an empty githubEnterpriseUri is looked at and not set');

    const wd = pathToFileURL(path.join(POC_DIR, 'demo')).href;
    const first = await resolveConfig(client, { workingDirectory: wd });
    const iso = chooseIsolation(first.schema);
    assert.deepEqual(iso, { key: 'isolation', value: 'folder' });
    const config = createConfigFrom(first.values, first.schema, { [iso.key]: iso.value });
    assert.equal('effectiveApprovalMode' in config, false, 'read-only key dropped from createSession config');
    assert.equal('approvalMode' in config, false, 'approval mode left at the host default');
    // C2, the first turn and their checks through the same flow p0-step8 runs (lib/session-flow.mjs).
    const ctx = flowCtx();
    const record = {};
    let uri = null;
    const budget = new TurnBudget(1);
    const { turn } = await runSessionFlow(ctx, {
      client, prefix: 'ST', record, sessionId: sessionIdFor(`selftest-${label}`, 1), provider: COPILOT_PROVIDER, workingDirectory: wd, config, resolvedValues: first.values, resolvedSchema: first.schema,
      activeClient: { clientId: 'coteam-poc-selftest', displayName: 'co-team PoC', tools: [] }, progressToken: 'p1', account, budget, readyGraceMs: 300,
      onSessionUri: (u) => {
        uri = u;
      },
      turn: { turnId: turnIdFor(`selftest-${label}`, 1), text: 'run it', policy: makeC4Policy({ shellAllowlist: ['$PSVersionTable.PSVersion'], maxApprovalsPerCommand: 1 }), allowlist: ['$PSVersionTable.PSVersion'], timeoutMs: 10_000 },
    });
    assert.equal(record.sessionAddress.accepted, '<provider>:/<uuid>', JSON.stringify(record.sessionAddress.attempts));
    assert.deepEqual(ctx.failed(), [], JSON.stringify(ctx.checks.filter((c) => c.result !== 'pass')));
    assert.equal(record.create.lifecycle, 'provisional', 'a new session on the fake is provisional until its first turn, as on 1.148.0');
    assert.equal(record.approval.effectiveApprovalMode.value, 'manual');
    assert.throws(() => budget.take(), /budget/);
    const disposed = await disposeSession(client, uri);
    assert.equal(disposed.ok, true);
    return { turn, transportKind, recorder, ctx, record };
  } finally {
    recorder.close();
    await client.shutdown();
  }
}

// ---------------------------------------------------------------- 5 dry runs in a sandboxed child

const NO_SPAWN = `data:text/javascript,${encodeURIComponent([
  "import cp from 'node:child_process';",
  "import net from 'node:net';",
  "import { syncBuiltinESMExports } from 'node:module';",
  "const block = (n) => () => { throw new Error('selftest: ' + n + ' attempted in a dry run'); };",
  "for (const k of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) cp[k] = block('child_process.' + k);",
  "for (const k of ['connect', 'createConnection', 'createServer']) net[k] = block('net.' + k);",
  "globalThis.WebSocket = class { constructor() { throw new Error('selftest: WebSocket attempted in a dry run'); } };",
  'syncBuiltinESMExports();',
].join('\n'))}`;

const runSandboxed = (script, args, env = {}) => spawnSync(process.execPath, ['--import', NO_SPAWN, path.join(POC_DIR, 'preflight', script), ...args], {
  encoding: 'utf8', windowsHide: true, timeout: 60_000, env: { ...process.env, TERM_PROGRAM: '', ...env },
});
/** A LOCALAPPDATA with no co-team folder, so a child sees no expected-login file of the owner's. */
const EMPTY_LOCALAPPDATA = () => {
  const dir = path.join(RAW_DIR, 'empty-localappdata');
  mkdirSync(dir, { recursive: true });
  return { LOCALAPPDATA: dir };
};
/** A LOCALAPPDATA of a computer set up for one account: machine.json only (2026-11-29, one machine, one account). */
const MACHINE_LOCALAPPDATA = (account, name = account) => {
  const dir = path.join(RAW_DIR, 'machines', name);
  mkdirSync(path.join(dir, 'co-team', 'poc'), { recursive: true });
  writeFileSync(path.join(dir, 'co-team', 'poc', 'machine.json'), JSON.stringify(bindingLib.machineRecord(account)));
  return { LOCALAPPDATA: dir };
};
/** The personal computer, as the dry-run and refusal tests before 2026-11-29 assumed it: set up, no expected-login file. */
const PERSONAL_LOCALAPPDATA = () => MACHINE_LOCALAPPDATA('individual', 'personal');

const countRunDirs = () => (existsSync(path.join(EVIDENCE_DIR, 'preflight')) ? readdirSync(path.join(EVIDENCE_DIR, 'preflight')).length : 0);

// ---------------------------------------------------------------- 6 byte scan

/**
 * The hex (UTF-8 and UTF-16LE, both cases), base64 and base64url forms of a string as they appear
 * inside a longer encoded value: base64 at each of the three byte alignments, without the
 * characters that depend on the neighbouring bytes (run P0-10 leaked a path as hex inside a URI).
 */
function encodedNeedles(s) {
  const out = new Set();
  for (const enc of ['utf8', 'utf16le']) {
    const h = Buffer.from(s, enc).toString('hex');
    out.add(h);
    out.add(h.toUpperCase());
  }
  for (let pad = 0; pad < 3; pad += 1) {
    const buf = Buffer.concat([Buffer.alloc(pad, 0x20), Buffer.from(s, 'utf8')]);
    const full = Math.floor(buf.length / 3) * 4;
    for (const kind of ['base64', 'base64url']) {
      const b = buf.toString(kind).slice(pad ? 4 : 0, full);
      if (b.length >= 8) out.add(b);
    }
  }
  return [...out];
}

function scanForBytes(root, needles) {
  const patterns = needles.flatMap((n) => [Buffer.from(n, 'utf8'), Buffer.from(n, 'utf16le')]);
  const hits = [];
  let files = 0;
  const walk = (dir) => {
    for (const d of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, d.name);
      if (d.isDirectory()) walk(full);
      else if (d.isFile()) {
        files += 1;
        if (statSync(full).size > 64 * 1024 * 1024) continue;
        const buf = readFileSync(full);
        if (patterns.some((p) => buf.includes(p))) hits.push(path.relative(root, full));
      }
    }
  };
  walk(root);
  return { files, hits };
}

// ---------------------------------------------------------------- run

async function main() {
  console.log(`co-team PoC self-test (${STAMP}); no VS Code, no agent host, no account\n`);
  mkdirSync(RAW_DIR, { recursive: true });

  console.log('1 node --check');
  await test('node --check on every script under poc/', () => {
    const files = scripts(POC_DIR);
    assert.ok(files.length >= 15, `only ${files.length} scripts found`);
    const failed = files.filter((f) => spawnSync(process.execPath, ['--check', f], { encoding: 'utf8', windowsHide: true }).status !== 0);
    assert.deepEqual(failed.map((f) => path.relative(POC_DIR, f)), []);
  });

  console.log('2 units');
  await test('HOST_CLI flags present in the recorded 1.142 help; refusal when a flag, its description or the Usage binary changes', () => {
    const rec = newestRecordedHostHelp({ version: '1.142.0' });
    assert.ok(rec, 'a recorded code-agent-host-help.txt of 1.142.0 exists');
    assert.ok(/# VS Code 1\.142\.0/.test(rec.text), `1.142.0 help is ${rec.runId}`);
    const ok = checkHostFlags(rec.text);
    assert.equal(ok.ok, true, JSON.stringify({ missing: ok.missingRequired, changed: ok.meaningChanged }));
    assert.deepEqual(ok.meaningChangedOptional, []);
    const noNewInstance = rec.text.split(/\r?\n/).filter((l) => !/^\s+--new-instance\b/.test(l)).join('\n');
    const missing = checkHostFlags(noNewInstance);
    assert.equal(missing.ok, false);
    assert.deepEqual(missing.missingRequired, ['--new-instance']);
    assert.equal(checkHostFlags(rec.text.replace('Usage: code-tunnel.exe', 'Usage: code.exe')).ok, false);
    // The flag still exists but now means something else: refused.
    const detaching = checkHostFlags(rec.text.replace('in the foreground instead of detaching it', 'detached, logging to a file'));
    assert.equal(detaching.ok, false);
    assert.deepEqual(detaching.meaningChanged, ['--foreground']);
    const reuse = checkHostFlags(rec.text.replace('never kills or removes any existing registry entry', 'may replace an existing registry entry'));
    assert.deepEqual(reuse.meaningChanged, ['--new-instance']);
    assert.ok(/default: 0/.test(parseHelpFlagText(rec.text)['--port']), 'multi-line descriptions are joined');
  });
  await test('staged 1.148.0 help (help text only): every HOST_CLI flag present and described as expected; Usage names the staged file, which the live gate refuses', () => {
    const staged = recordedStagedHostHelp();
    assert.ok(staged, 'evidence/preflight/staged-*-not-installed-help-only/ exists');
    assert.equal(staged.version, '1.148.0');
    const c = checkHostFlags(staged.text);
    assert.deepEqual(c.missingRequired, []);
    assert.deepEqual(c.missingOptional, []);
    assert.deepEqual(c.meaningChanged, []);
    assert.deepEqual(c.meaningChangedOptional, []);
    assert.equal(c.usageBinary, 'new_code-tunnel.exe');
    assert.equal(c.ok, false, 'a staged copy never passes the Usage check');
    assert.equal(checkHostFlags(staged.text.replace('Usage: new_code-tunnel.exe', 'Usage: code-tunnel.exe')).ok, true, 'the same text under the installed name passes');
    for (const f of HOST_CLI.never) assert.ok(c.present.includes(f), `${f} still exists (and is never passed)`);
    assert.ok(!/pipe|socket/i.test(staged.text), 'no named-pipe or socket option in agent host --help');
  });
  await test('installed 1.148 help (recorded by p0.mjs step 4): every HOST_CLI flag present and described as expected, Usage names code-tunnel.exe; same text as the staged capture apart from the Usage name', () => {
    const rec = newestRecordedHostHelp({ version: '1.148.0' });
    assert.ok(rec, 'a code-agent-host-help.txt recorded on 1.148.0 exists');
    const c = checkHostFlags(rec.text);
    assert.equal(c.ok, true, JSON.stringify({ missing: c.missingRequired, changed: c.meaningChanged, usage: c.usageBinary }));
    assert.deepEqual([c.missingOptional, c.meaningChangedOptional], [[], []]);
    assert.equal(c.usageBinary, HOST_CLI.tunnelExe);
    const body = (t) => t.split(/\r?\n/).filter((l) => l && !/^(#|\$)/.test(l)).map((l) => l.replace(/^Usage: (new_)?code-tunnel\.exe/, 'Usage: <exe>'));
    assert.deepEqual(body(rec.text), body(recordedStagedHostHelp().text), 'installed and staged help differ beyond the Usage name');
  });
  await test('staged-update detection: copies identical to the installed files are leftovers; updating_version, new_Code.exe or a copy of another build is pending', () => {
    const root = path.join(RAW_DIR, 'fake-install');
    const bin = path.join(root, 'bin');
    mkdirSync(bin, { recursive: true });
    const cmd = (folder) => `@echo off\r\n"%~dp0..\\Code.exe" "%~dp0..\\${folder}\\resources\\app\\out\\cli.js" %*\r\n`;
    writeFileSync(path.join(bin, 'code.cmd'), cmd('661626d0e7'));
    writeFileSync(path.join(bin, 'code'), 'sh launcher');
    writeFileSync(path.join(bin, 'code-tunnel.exe'), 'tunnel build A');
    assert.equal(inspectStagedUpdate(root).pending, false, 'nothing staged');
    writeFileSync(path.join(bin, 'new_code.cmd'), cmd('661626d0e7'));
    writeFileSync(path.join(bin, 'new_code'), 'sh launcher');
    writeFileSync(path.join(bin, 'new_code-tunnel.exe'), 'tunnel build A');
    const left = inspectStagedUpdate(root);
    assert.equal(left.pending, false);
    assert.deepEqual(left.leftovers.map((f) => path.basename(f)), ['new_code.cmd', 'new_code', 'new_code-tunnel.exe']);
    assert.equal(stagedUpdate(root), null);
    writeFileSync(path.join(bin, 'new_code-tunnel.exe'), 'tunnel build B');
    assert.equal(inspectStagedUpdate(root).pending, true, 'a tunnel binary of another build');
    writeFileSync(path.join(bin, 'new_code-tunnel.exe'), 'tunnel build A');
    writeFileSync(path.join(bin, 'new_code.cmd'), cmd('8a14f0cc00'));
    const other = inspectStagedUpdate(root);
    assert.equal(other.pending, true, 'new_code.cmd runs another version folder');
    assert.equal(other.stagedLauncherFolder, '8a14f0cc00');
    writeFileSync(path.join(bin, 'new_code.cmd'), cmd('661626d0e7'));
    writeFileSync(path.join(root, 'updating_version'), '661626d0e72f97806550790a98fb87116c9db825');
    assert.equal(inspectStagedUpdate(root).pending, true, 'updating_version');
    rmSync(path.join(root, 'updating_version'));
    writeFileSync(path.join(root, 'new_Code.exe'), 'x');
    assert.deepEqual(stagedUpdate(root).stagedFiles, ['new_Code.exe']);
    rmSync(root, { recursive: true, force: true });
  });
  await test('supervisor log (1.148.0 shape): path from the first output line, this run\'s lines only, the server\'s license notice detected as terms with a stable id; an accepted id passes, other terms still stop', () => {
    const dir = path.join(RAW_DIR, 'fake-agent-folder', 'cli');
    mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'agent-host-stable.log');
    const since = Date.parse('2026-11-29T14:54:44Z') + 300;
    const notice = (commit) => [
      `[2026-11-29 14:54:56] debug [${commit} stdout]: *`,
      `[2026-11-29 14:54:56] debug [${commit} stdout]: * Visual Studio Code Server`,
      `[2026-11-29 14:54:56] debug [${commit} stdout]: *`,
      `[2026-11-29 14:54:56] debug [${commit} stdout]: * By using the software, you agree to`,
      `[2026-11-29 14:54:56] debug [${commit} stdout]: * the Visual Studio Code Server License Terms (https://aka.ms/vscode-server-license) and`,
      `[2026-11-29 14:54:56] debug [${commit} stdout]: * the Microsoft Privacy Statement (https://privacy.microsoft.com/en-US/privacystatement).`,
      `[2026-11-29 14:54:56] debug [${commit} stdout]: *`,
    ];
    writeFileSync(file, [
      '[2026-11-29 14:50:01] info an earlier run, with the license terms mentioned: not this run',
      '[2026-11-29 14:54:44] info Agent host supervisor logging to somewhere',
      '[2026-11-29 14:54:45] trace Downloading server: 2104170/218700426 (1%)',
      ...notice('661626d'),
      `[2026-11-29 14:54:56] debug [661626d stdout]: Server bound to \\\\.\\pipe\\code-00000000-0000-0000-0000-000000000000`,
      '[2026-11-29 14:54:57] info [661626d]: Server ready',
    ].join('\n'));
    const aliased = [{ ms: 359, stream: 'stdout', text: '[2026-11-29 14:54:44] info Agent host supervisor logging to %USERPROFILE%\\.vscode-server\\cli\\agent-host-stable.log' }];
    assert.equal(supervisorLogPath(aliased), path.join(HOME, '.vscode-server', 'cli', 'agent-host-stable.log'), 'the redactor\'s profile alias is expanded back');
    assert.equal(supervisorLogPath([{ text: `[2026-11-29 14:54:44] info Agent host supervisor logging to ${file}` }]), file);
    const lines = readSupervisorLog(file, since);
    assert.ok(!lines.some((l) => l.text.includes('an earlier run')), 'lines from before the spawn second are skipped');
    const first = detectUnacceptedPrompt(lines);
    assert.equal(first.prompt.kind, 'terms');
    assert.equal(first.prompt.terms.text.split('\n').length, 7, 'the whole * box, prefixes removed');
    assert.ok(first.prompt.terms.text.includes('* the Visual Studio Code Server License Terms (https://aka.ms/vscode-server-license) and'));
    assert.match(first.prompt.terms.id, /^[0-9a-f]{12}$/);
    assert.equal(termsText(notice('abcdef0').map((text) => ({ text }))).id, first.prompt.terms.id, 'the id does not depend on the server commit in the prefix');
    const ok = detectUnacceptedPrompt(lines, { acceptedTermsIds: [first.prompt.terms.id] });
    assert.equal(ok.prompt, null);
    assert.deepEqual(ok.accepted.map((a) => a.id), [first.prompt.terms.id]);
    const more = [...lines, { ms: 1, stream: 'supervisor-log', text: '[2026-11-29 14:55:00] info New terms of service apply' }];
    assert.equal(detectUnacceptedPrompt(more, { acceptedTermsIds: [first.prompt.terms.id] }).prompt.kind, 'terms', 'a different terms text still stops the run');
    assert.ok(!/pipe\\/i.test(scrubForEvidence(lines.find((l) => /Server bound/.test(l.text)).text)), 'pipe path scrubbed');
    rmSync(path.join(RAW_DIR, 'fake-agent-folder'), { recursive: true, force: true });
  });
  await test('process flag names: long options kept, values (paths, pipes, a token-like value) dropped', () => {
    const tok = randomBytes(32).toString('base64url');
    const cl = `"C:\\x\\server\\node.exe" "C:\\x\\out\\server-main.js" --socket-path \\\\.\\pipe\\code-1 --agent-host-path=\\\\.\\pipe\\x --start-server --accept-server-license-terms --server-data-dir "C:\\y z" --without-connection-token --connection-token -${tok} --log trace`;
    const f = flagNamesOf(cl);
    assert.deepEqual(f, ['--socket-path', '--agent-host-path', '--start-server', '--accept-server-license-terms', '--server-data-dir', '--without-connection-token', '--connection-token', '--log']);
    assert.ok(!JSON.stringify(f).includes(tok.slice(0, 10)));
  });
  await test('evidence scan: our long check ids and the scrubbed <tkn> address do not count; a real token-like string and a bare tkn= still do', () => {
    const dir = path.join(RAW_DIR, 'fake-evidence');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'checks.json'), ['{ "id": "P0-06-c1-step4-endpoint-loopback-tcp" }', '{ "id": "P0-06-S-vscode-unchanged" }', '{ "id": "E12-03-c1-step4-foreground-in-tree" }'].join('\n'));
    writeFileSync(path.join(dir, 'host-output.txt'), `${scrubForEvidence(`Local: ws://localhost:1?tkn=${FAKE_CONNECTION_TOKEN}`)}\n`);
    const serverExe = 'cli-data/servers/Stable-661626d0e72f97806550790a98fb87116c9db825/server/node.exe';
    assert.equal(scrubForEvidence(serverExe), serverExe, 'a server folder name is kept');
    writeFileSync(path.join(dir, 'tree.json'), `{ "exe": "${serverExe}" }\n`);
    assert.equal(scanTree(dir, { skip: [] }).totalHits, 0, JSON.stringify(scanTree(dir, { skip: [] }).hits));
    writeFileSync(path.join(dir, 'leak.txt'), `x ${randomBytes(32).toString('base64url').replace(/^/, 'Ab1')} ?tkn=abc\n`);
    const s = scanTree(dir, { skip: [] });
    assert.deepEqual([s.counts['base64-like'], s.counts['tkn-parameter']], [1, 1]);
    rmSync(dir, { recursive: true, force: true });
  });
  await test('token in host files: found as UTF-8 and UTF-16LE by path only, never returned', () => {
    const root = path.join(RAW_DIR, 'fake-host-files');
    mkdirSync(path.join(root, 'user-data', 'agent-host', 'local-endpoint', 'entries'), { recursive: true });
    mkdirSync(path.join(root, 'server-data', 'logs'), { recursive: true });
    writeFileSync(path.join(root, 'user-data', 'agent-host', 'local-endpoint', 'entries', 'e.json'), JSON.stringify({ connectionToken: FAKE_CONNECTION_TOKEN }));
    writeFileSync(path.join(root, 'server-data', 'logs', 'a.log'), Buffer.from(`started ${FAKE_CONNECTION_TOKEN}`, 'utf16le'));
    writeFileSync(path.join(root, 'server-data', 'logs', 'b.log'), 'nothing here');
    const r = filesContaining(root, FAKE_CONNECTION_TOKEN);
    assert.equal(r.scanned, 3);
    assert.deepEqual(r.hits.sort(), ['server-data/logs/a.log', 'user-data/agent-host/local-endpoint/entries/e.json']);
    assert.ok(!JSON.stringify(r).includes(FAKE_CONNECTION_TOKEN));
    rmSync(root, { recursive: true, force: true });
  });
  await test('staged 1.148.0 evidence: every file name and first line say "staged 1.148.0, not installed, help text only"; nothing token-like', () => {
    const staged = recordedStagedHostHelp();
    const files = readdirSync(staged.dir);
    assert.ok(files.length >= 10, `${files.length} files`);
    for (const f of files) {
      assert.ok(f.startsWith('staged-1.148.0-not-installed-help-only.'), f);
      const first = readFileSync(path.join(staged.dir, f), 'utf8').split(/\r?\n/)[0];
      assert.ok(first.includes('staged 1.148.0, not installed, help text only'), `${f}: ${first}`);
    }
    for (const sub of ['sandbox', 'ps', 'stop', 'kill', 'logs', 'endpoints']) assert.ok(files.includes(`staged-1.148.0-not-installed-help-only.agent-${sub}-help.txt`), sub);
    const s = scanTree(staged.dir);
    assert.equal(s.totalHits, 0, JSON.stringify(s.hits.slice(0, 5)));
  });
  await test('buildHostCommand: required flags, idle timeout, CLI data folder, COPILOT_HOME, no forbidden flag, token never on the command line, staged copies refused', () => {
    const paths = hostPaths('individual');
    const cmd = buildHostCommand({ tunnelExe: 'C:\\x\\bin\\code-tunnel.exe' }, paths);
    for (const f of HOST_CLI.flags.filter((x) => x.required)) assert.ok(cmd.args.includes(f.flag), f.flag);
    for (const f of HOST_CLI.never) assert.ok(!cmd.args.includes(f), f);
    assert.equal(cmd.args[cmd.args.indexOf('--idle-timeout') + 1], String(HOST_CLI.idleTimeoutS.default));
    assert.equal(cmd.args[cmd.args.indexOf('--cli-data-dir') + 1], paths.cliDataDir);
    assert.ok(HOST_DIR_KEYS.every((k) => paths[k].startsWith(paths.root)), 'every host folder is under the host root');
    assert.equal(cmd.envSet.COPILOT_HOME, paths.copilotHome);
    assert.ok(cmd.envRemove.includes('ELECTRON_RUN_AS_NODE'));
    assert.ok(!cmd.display.includes(FAKE_CONNECTION_TOKEN));
    assert.deepEqual(cmd.args.slice(0, 2), ['agent', 'host']);
    assert.ok(!cmd.args.includes('--port'));
    const long = buildHostCommand({ tunnelExe: 'C:\\x\\bin\\code-tunnel.exe' }, paths, { idleTimeoutS: 86_400 });
    assert.equal(long.args[long.args.indexOf('--idle-timeout') + 1], '86400');
    for (const bad of [0, 30, 59, 1.5, 86_401, null, '1800']) assert.throws(() => buildHostCommand({ tunnelExe: 'C:\\x\\bin\\code-tunnel.exe' }, paths, { idleTimeoutS: bad }), /idle timeout/, String(bad));
    assert.throws(() => buildHostCommand({ tunnelExe: 'C:\\x\\bin\\new_code-tunnel.exe' }, paths), /staged update copy/);
    assert.equal(isStagedCopy('C:\\x\\bin\\new_code.cmd'), true);
    assert.equal(isStagedCopy('C:\\x\\bin\\code.cmd'), false);
  });
  await test('C1 step 4 assessment: own registry, loopback tcp and PID in our tree pass; the default registry, a pipe or a detached PID do not', () => {
    const good = assessEndpoint({ where: 'host user-data', pid: 10, pidIsSpawned: true, pidInSpawnedTree: true, endpointType: 'tcp', tcpHost: '127.0.0.1', tcpPort: 5000 });
    assert.deepEqual([good.registryIsolated[0], good.transport[0], good.foreground[0]], [true, true, true]);
    const child = assessEndpoint({ where: 'host user-data', pid: 11, pidIsSpawned: false, pidInSpawnedTree: false, endpointType: 'tcp', tcpHost: 'localhost', tcpPort: 5000 }, { treePids: [10, 11] });
    assert.equal(child.foreground[0], true);
    const bad = assessEndpoint({ where: 'default user-data', pid: 99, pidIsSpawned: false, pidInSpawnedTree: false, endpointType: 'socket' }, { treePids: [10] });
    assert.deepEqual([bad.registryIsolated[0], bad.transport[0], bad.foreground[0]], [false, 'inconclusive', 'inconclusive']);
    assert.equal(assessEndpoint({ where: 'host user-data', pid: 10, pidIsSpawned: true, endpointType: 'tcp', tcpHost: '0.0.0.0', tcpPort: 1 }).transport[0], false);
  });
  await test('help text for evidence: the placeholder token parameter in example addresses is rewritten so the scan stays meaningful', () => {
    const out = helpTextForEvidence('--address <ADDRESS>  WebSocket address (e.g. ws://127.0.0.1:1234?tkn=secret)');
    assert.ok(!/[?&]tkn=/i.test(out), out);
    assert.ok(out.includes('?<tkn>=secret'));
  });
  await test('prompt and terms detection; benign lines pass', () => {
    const L = (texts) => texts.map((text, i) => ({ ms: i, stream: 'stdout', text }));
    assert.equal(detectPrompt(L(['Starting agent host', 'accepting connections on 127.0.0.1'])), null);
    assert.equal(detectPrompt(L(['By continuing you accept the License Terms at https://example.invalid'])).kind, 'terms');
    assert.equal(detectPrompt(L(['Download the runtime now? [Y/n]'])).kind, 'prompt');
    assert.equal(detectPrompt(L(['Which account?']), { stalledMs: 30_000, stallLimitMs: 20_000 }).kind, 'stalled-on-question');
    assert.equal(detectPrompt(L(['Which account?']), { stalledMs: 1000, stallLimitMs: 20_000 }), null);
    const scrubbed = scrubForEvidence(`ws://localhost:1/?tkn=${FAKE_CONNECTION_TOKEN} \\\\.\\pipe\\vscode-agent-host-abcdef0123 connectionToken`);
    assert.ok(!scrubbed.includes(FAKE_CONNECTION_TOKEN) && !/pipe\\/i.test(scrubbed) && !/connectiontoken/i.test(scrubbed), scrubbed);
  });
  await test('C4 policy: exact command approved once with a once-only option; anything else denied', async () => {
    const opts = [{ id: 'allow-once', label: 'Allow once', kind: 'approve' }, { id: 'allow-session-rules:[]', label: 'Allow in this session', kind: 'approve' }, { id: 'deny', label: 'Deny', kind: 'deny' }];
    const p = makeC4Policy({ shellAllowlist: ['$PSVersionTable.PSVersion'] });
    const a = await p.decide({ toolCallId: 'a', toolName: 'powershell', toolInput: JSON.stringify({ command: '$PSVersionTable.PSVersion' }), options: opts });
    assert.equal(a.approve, true);
    assert.equal(a.selectedOptionId, 'allow-once');
    const again = await p.decide({ toolCallId: 'b', toolName: 'powershell', toolInput: '$PSVersionTable.PSVersion', options: opts });
    assert.equal(again.approve, false);
    assert.equal(again.rule, 'already-approved');
    assert.equal((await p.decide({ toolCallId: 'c', toolInput: JSON.stringify({ command: '$PSVersionTable.PSVersion; whoami' }), options: opts })).approve, false);
    assert.equal((await makeC4Policy({ shellAllowlist: ['x'] }).decide({ toolCallId: 'd', toolInput: 'x', options: [{ id: 'allow-session-rules:[]', label: 'Allow in session', kind: 'approve' }] })).approve, false, 'only a standing grant offered');
    assert.equal((await makeC4Policy({ shellAllowlist: ['x'] }).decide({ toolCallId: 'e', toolInput: 'x', edits: { items: [{ after: { uri: 'file:///C:/x' } }] } })).approve, false, 'edits denied');
    assert.equal((await makeC4Policy({ shellAllowlist: ['x'] }).decide({ toolCallId: 'f', toolInput: 'x', contributor: { kind: 'client', clientId: 'z' } })).approve, false, 'client tool denied');
    assert.equal(pickOnceApproveOption([{ id: 'allow-always-rules:[]', label: 'Always', kind: 'approve' }]).ok, false);
    assert.equal(extractShellCommand(JSON.stringify({ cmd: 'ls' })).command, 'ls');
    assert.equal(p.decideResult({ toolCallId: 'a' }).approve, true);
    assert.equal(p.decideResult({ toolCallId: 'c' }).approve, false);
  });
  await test('PowerShell detection from $PSVersionTable.PSVersion output (5.1 and 7)', () => {
    const d5 = detectPowerShell({ toolCalls: [{ status: 'completed', toolName: 'powershell', output: PS51 }] });
    assert.equal(d5.edition, 'Desktop (Windows PowerShell)');
    assert.equal(d5.version, '5.1.26100.7462');
    const d7 = detectPowerShell({ toolCalls: [{ status: 'completed', toolName: 'powershell', output: PS7 }] });
    assert.equal(d7.edition, 'Core (PowerShell 7+)');
    assert.equal(d7.version, '7.4.6');
  });

  await test('evidence hygiene: the writer replaces service request identifiers (apiCallId, providerCallId, serviceRequestId, sdkSessionId, eventId) at any depth, in JSON and in JSON inside strings; redact() alone (the .raw traffic) keeps them; the scan counts any value but the marker; run P0-9\'s turn.json holds none', () => {
    const value = { usage: [{ _meta: { 'vscode.modelCall': { schemaVersion: 1, sdkSessionId: 'sdk-1', eventId: 'ev-1', apiCallId: 'msg_1', providerCallId: 'A:1', serviceRequestId: 'req-1', model: 'm' } } }], nested: { deeper: [{ eventId: 7 }] }, text: JSON.stringify({ apiCallId: 'msg_2' }), keep: { eventIdish: 'x', eventId: null } };
    const scrubbed = scrubServiceIds(value);
    const mc = scrubbed.usage[0]._meta['vscode.modelCall'];
    for (const k of SERVICE_ID_KEYS) assert.equal(mc[k], SERVICE_ID_MARKER, k);
    assert.deepEqual([mc.schemaVersion, mc.model, scrubbed.nested.deeper[0].eventId, scrubbed.keep.eventIdish, scrubbed.keep.eventId], [1, 'm', SERVICE_ID_MARKER, 'x', null]);
    const dir = path.join(RAW_DIR, 'service-ids');
    new EvidenceWriter(dir).writeJson('a.json', value);
    const written = readFileSync(path.join(dir, 'a.json'), 'utf8');
    for (const id of ['sdk-1', 'ev-1', 'msg_1', 'A:1', 'req-1', 'msg_2']) assert.ok(!written.includes(id), `${id} written`);
    assert.equal(JSON.parse(JSON.parse(written).text).apiCallId, SERVICE_ID_MARKER, 'escaped inside a string');
    assert.ok(redact(JSON.stringify(value)).includes('msg_1'), 'redact() alone, as the raw traffic is written, keeps them');
    assert.ok(scrubServiceIdsText('{"eventId": "abc", "x": 1}').includes(`"eventId": "${SERVICE_ID_MARKER}"`));
    writeFileSync(path.join(dir, 'leak.json'), `${JSON.stringify(value, null, 2)}\n`);
    const scan = scanTree(dir, { skip: [] });
    assert.equal(scan.hits.filter((h) => h.file === 'a.json' && h.rule === 'service-request-id').length, 0, 'the marker is not counted');
    assert.ok(scan.counts['service-request-id'] >= 6, `unscrubbed values counted: ${scan.counts['service-request-id']}`);
    const p09 = readFileSync(path.join(P09, 'turn.json'), 'utf8');
    assert.ok(p09.includes(SERVICE_ID_MARKER) && !/"(apiCallId|providerCallId|serviceRequestId|sdkSessionId|eventId)": "(?!\[service-id\])/.test(p09), 'P0-9 turn.json rewritten through the writer');
  });

  await test('encoded forms (run P0-10): hex (UTF-8, UTF-16LE, upper case), base64 and base64url runs whose decoding is text with a profile path, a login or a token are re-encoded redacted, also nested; hashes, UUIDs, git ids, random bytes and encoded text with nothing private are left exactly as they are; the scan counts encoded private values; base64-like no longer flags text-decoding runs or tool call ids and still flags random tokens', () => {
    registerIdentifier(FAKE_LOGIN);
    const homePath = path.join(HOME, '.ct', 'poc', 'demo', 'README.md');
    const otherProfile = `C:\\Users\\fake-${randomBytes(3).toString('hex')}\\project\\notes.txt`;
    const hex = (s, enc = 'utf8') => Buffer.from(s, enc).toString('hex');
    const unhex = (h, enc = 'utf8') => Buffer.from(h, 'hex').toString(enc);
    const b64 = (s, kind = 'base64') => Buffer.from(s, 'utf8').toString(kind);
    const unb64 = (s, kind = 'base64') => Buffer.from(s, kind).toString('utf8');
    // The P0-10 shape: the session URI's hex is left alone, the path's hex is re-encoded redacted.
    const session = `copilotcli:/${randomUUID()}`;
    const uri = `pending-edit-content://${hex(session)}/toolu_01KYd9HMXTQCaC1rVT4sxMSU/${hex(homePath)}`;
    const r = redact(uri).split('/');
    assert.equal(r[2], hex(session), 'nothing private: unchanged');
    assert.equal(unhex(r.at(-1)), '%USERPROFILE%\\.ct\\poc\\demo\\README.md');
    assert.equal(unhex(redact(hex(otherProfile).toUpperCase()).toLowerCase()), 'C:\\Users\\[profile]\\project\\notes.txt');
    assert.ok(/^[0-9A-F]+$/.test(redact(hex(otherProfile).toUpperCase())), 'upper-case hex stays upper case');
    assert.equal(unhex(redact(hex(homePath, 'utf16le')), 'utf16le'), '%USERPROFILE%\\.ct\\poc\\demo\\README.md');
    assert.equal(unb64(redact(b64(`login ${FAKE_LOGIN} at ${homePath}`))), 'login [account] at %USERPROFILE%\\.ct\\poc\\demo\\README.md');
    const url = redact(b64(`{"user":"${FAKE_LOGIN}","n":1}`, 'base64url'));
    assert.deepEqual([unb64(url, 'base64url'), /[+/=]/.test(url)], ['{"user":"[account]","n":1}', false]);
    assert.equal(unb64(redact(b64(`token ${FAKE_GITHUB_TOKEN}`))), 'token [REDACTED]');
    assert.equal(unhex(unb64(redact(b64(hex(homePath))))), '%USERPROFILE%\\.ct\\poc\\demo\\README.md', 'nested: base64 of hex');
    const benign = [createHash('sha256').update(homePath).digest('hex'), randomUUID(), createHash('sha1').update('x').digest('hex'), randomBytes(24).toString('base64'), randomBytes(18).toString('base64url'), randomBytes(16).toString('hex'), b64(session), hex('copilotcli:/plain text without anything private'), 'P0-08-c1-step4-endpoint-loopback-tcp', 'workingDirectoryScopeIds'];
    for (const b of benign) assert.equal(redact(`x ${b} y`), `x ${b} y`, b.slice(0, 12));
    // The scan: encoded private values counted; their redacted forms and benign runs not.
    const dir = path.join(RAW_DIR, 'encoded-scan');
    mkdirSync(dir, { recursive: true });
    let tok = '';
    while (!(tok.includes('/') && /\d/.test(tok) && /[a-z]/.test(tok) && /[A-Z]/.test(tok))) tok = randomBytes(33).toString('base64');
    // Random base64 of 32 or more characters is what the base64-like rule is for: only the two tokens below.
    const quiet = benign.filter((b) => b.length < 32 || !/[A-Z]/.test(b) || decodeRun(b, 'base64').length);
    const lines = [hex(homePath), b64(`login ${FAKE_LOGIN}`), redact(hex(homePath)), redact(b64(`login ${FAKE_LOGIN}`)), redact(uri), ...quiet, randomBytes(32).toString('base64url'), tok];
    writeFileSync(path.join(dir, 'a.txt'), lines.join('\n'));
    const s = scanTree(dir, { skip: [] });
    assert.deepEqual(s.hits.filter((h) => h.rule === 'encoded-private').map((h) => h.line), [1, 2]);
    assert.deepEqual(s.hits.filter((h) => h.rule === 'base64-like').map((h) => h.line), [lines.length - 1, lines.length], 'only the random tokens (one with a /) are base64-like');
    rmSync(dir, { recursive: true, force: true });
  });

  // Copilot session ids in file listings (2026-11-30, pre-push review).
  await test('listed session ids: a uuid right after session-state/, session-state/.session-operation-locks/ or ide/ (with /, \\ or an escaped \\\\) becomes <id-8 hex> stable within a run, different across runs, idempotent; uuids anywhere else are left alone', () => {
    const u = randomUUID();
    const v = randomUUID();
    const bs = '\\';
    const forms = [`session-state/${u}/events.jsonl`, `session-state/.session-operation-locks/${u}.lock`, `ide/${u}.lock`, `session-state${bs}${u}${bs}x`, `session-state${bs}${bs}.session-operation-locks${bs}${bs}${u}.lock`, `"C:${bs}${bs}x${bs}${bs}.copilot${bs}${bs}ide${bs}${bs}${u.toUpperCase()}.lock"`];
    const p = listedIdPlaceholder(u, 'R1');
    assert.match(p, /^<id-[0-9a-f]{8}>$/);
    assert.equal(p, `<id-${createHash('sha256').update(`${u}:R1`).digest('hex').slice(0, 8)}>`, 'the first 8 hex of sha256(uuid:runId)');
    for (const f of forms) {
      const m = maskListedSessionIds(f, 'R1');
      assert.ok(m.includes(p) && !m.toLowerCase().includes(u), `${f} -> ${m}`);
      assert.equal(maskListedSessionIds(m, 'R1'), m, 'idempotent');
      assert.equal(countListedSessionIds(m), 0);
    }
    assert.equal(maskListedSessionIds(`ide/${u}.lock and ide/${u}.lock`, 'R1'), `ide/${p}.lock and ide/${p}.lock`, 'stable within a run');
    assert.notEqual(listedIdPlaceholder(u, 'R2'), p, 'another run, another placeholder');
    for (const other of [`sessionId ${u}`, `copilotcli:/${u}`, `guide/${u}`, `session-state/${u.slice(0, 35)}`, `ahp-session:/${v}`, `x-ide/${u}`]) assert.equal(maskListedSessionIds(other, 'R1'), other, other);
    assert.ok(LISTED_SESSION_ID.global);
  });
  await test('listed session ids at write time: a .copilot snapshot and diff with such paths are written masked by the evidence writer (run id from the folder), while the classification of the raw paths in memory is unchanged; the scan counts an unmasked listing (rule session-id-in-listing), not a masked one; only the eight public files are exempt, by name', () => {
    const runId = '20261130T000000Z-P0-99';
    const ours = randomUUID();
    const theirs = randomUUID();
    const diff = { unchanged: false, added: [`session-state/${ours}/events.jsonl`, `ide/${theirs}.lock`], removed: [], changed: [] };
    const cls = classifyCopilotChanges(diff, { sessionIds: [ours], pids: [] });
    assert.deepEqual([cls.attributable.map((c) => c.path), cls.notAttributable.map((c) => c.path)], [[`session-state/${ours}/events.jsonl`], [`ide/${theirs}.lock`]], 'classified on the raw paths');
    const dir = path.join(RAW_DIR, 'listing-mask', 'safety', runId);
    new EvidenceWriter(dir).writeJson('copilot-after.json', { ...diff, attributable: cls.attributable, notAttributable: cls.notAttributable, snapshot: { files: diff.added.map((p) => ({ path: p })) } });
    const written = readFileSync(path.join(dir, 'copilot-after.json'), 'utf8');
    assert.ok(!written.includes(ours) && !written.includes(theirs), 'no listed id written');
    assert.ok(written.includes(`session-state/${listedIdPlaceholder(ours, runId)}/events.jsonl`) && written.includes(`ide/${listedIdPlaceholder(theirs, runId)}.lock`));
    assert.equal(scanTree(path.join(RAW_DIR, 'listing-mask'), { skip: [] }).counts['session-id-in-listing'], 0);
    writeFileSync(path.join(dir, 'unmasked.json'), `{"path": "session-state/.session-operation-locks/${theirs}.lock"}\n`);
    const s = scanTree(path.join(RAW_DIR, 'listing-mask'), { skip: [] });
    assert.deepEqual([s.counts['session-id-in-listing'], s.hits.find((h) => h.rule === 'session-id-in-listing')?.file], [1, `safety/${runId}/unmasked.json`]);
    assert.ok(!JSON.stringify(s).includes(theirs), 'hits by rule, never by value');
    assert.equal(scanText(`ide/${theirs}.lock`).counts['session-id-in-listing'], 1, 'the report scan counts it too');
    // The eight public files: exempt by name, and only there.
    assert.equal(PUBLIC_UNMASKED_EVIDENCE.length, 8);
    const publicCopy = path.join(RAW_DIR, 'listing-mask', 'copy');
    mkdirSync(publicCopy, { recursive: true });
    let publicHits = 0;
    for (const rel of PUBLIC_UNMASKED_EVIDENCE) {
      const text = readFileSync(path.join(EVIDENCE_DIR, ...rel.split('/')), 'utf8');
      publicHits += countListedSessionIds(text);
      assert.equal(maskEvidenceFile(rel, text).text, text, `${rel} is left byte-identical`);
    }
    assert.ok(publicHits > 0, 'the public files do hold listed ids');
    writeFileSync(path.join(publicCopy, 'copilot-snapshot.json'), readFileSync(path.join(EVIDENCE_DIR, ...PUBLIC_UNMASKED_EVIDENCE[0].split('/')), 'utf8'));
    assert.ok(scanTree(publicCopy, { skip: [] }).counts['session-id-in-listing'] > 0, 'a copy elsewhere is not exempt');
    assert.equal(scanTree(EVIDENCE_DIR).counts['session-id-in-listing'], 0, 'the committed evidence holds no unmasked listed id outside the eight public files');
    // maskEvidenceFile uses the file's own run id, as its folder's writer does.
    const sample = `{"path": "ide/${theirs}.lock"}\n`;
    assert.deepEqual(maskEvidenceFile(`safety/${runId}/x.json`, sample), { text: maskListedSessionIds(sample, runId), replaced: 1, skipped: null });
    rmSync(path.join(RAW_DIR, 'listing-mask'), { recursive: true, force: true });
  });
  await test('%USERPROFILE%\\.copilot attribution: a process log logs/process-<n>-<pid>.log of a PID in our tree fails; of a live process outside it is "another process" (image and parent image, names only) and passes; PID not found or another file is inconclusive; run P0-9\'s change passes with VS Code\'s copilot-runtime.exe', () => {
    const procs = [{ pid: 9932, ppid: 500, created: '20', name: 'copilot-runtime.exe' }, { pid: 500, ppid: 1, created: '10', name: 'Code.exe' }, { pid: 35700, ppid: 2, created: '30', name: 'code-tunnel.exe' }];
    const lookup = (pid) => processNamesFor(pid, procs);
    const diff = (changed, added = [], removed = []) => ({ unchanged: false, added, removed, changed });
    const ours = classifyCopilotChanges(diff(['logs/process-1795981027845-35700.log']), { pids: [35700], lookup });
    assert.deepEqual([ours.attributable.length, copilotCheckResult(diff(['x']), ours).result], [1, false]);
    const other = classifyCopilotChanges(diff(['logs/process-1795981027845-9932.log']), { pids: [35700], lookup });
    assert.deepEqual(other.otherProcess.map((c) => c.otherProcess), [{ pid: 9932, name: 'copilot-runtime.exe', parentPid: 500, parentName: 'Code.exe' }]);
    const v = copilotCheckResult(diff(['logs/process-1795981027845-9932.log']), other);
    assert.equal(v.result, true);
    assert.match(v.observed, /1 written by another process \(logs\/process-1795981027845-9932\.log \(copilot-runtime\.exe, parent Code\.exe\)\); 0 not attributable/);
    const gone = classifyCopilotChanges(diff([], ['logs/process-1-4242.log']), { pids: [], lookup });
    assert.equal(copilotCheckResult(diff([], ['logs/process-1-4242.log']), gone).result, 'inconclusive', 'PID not found');
    const lock = classifyCopilotChanges(diff(['ide/abc.lock']), { pids: [], lookup });
    assert.equal(copilotCheckResult(diff(['ide/abc.lock']), lock).result, 'inconclusive', 'pattern not matched');
    // Run P0-13: the runner opened the bridge window, and VS Code's own Copilot wrote here as the
    // window started. The observation says so; the result and the attribution do not change.
    const opened = copilotCheckResult(diff(['ide/abc.lock']), lock, { windowOpened: true });
    assert.equal(opened.result, 'inconclusive');
    assert.match(opened.observed, /; 1 not attributable \(ide\) \(the runner opened a VS Code window in this run; VS Code's own Copilot writes here when a window starts\)$/);
    assert.ok(!copilotCheckResult(diff(['ide/abc.lock']), lock).observed.includes('opened a VS Code window'), 'only when the runner opened one');
    assert.equal(copilotCheckResult({ unchanged: true }, lock, { windowOpened: true }).observed, 'unchanged');
    assert.equal(copilotCheckResult(diff(['x']), ours, { windowOpened: true }).result, false, 'an attributable change still fails');
    // P0-13's own recorded change (no live process to look up any more): inconclusive, explained.
    const p13 = JSON.parse(readFileSync(path.join(EVIDENCE_DIR, 'safety', '20261130T035135Z-P0-13', 'copilot-after.json'), 'utf8'));
    const v13 = copilotCheckResult(p13, classifyCopilotChanges(p13, { pids: p13.ourRecordedPids, lookup: () => null }), { windowOpened: true });
    assert.deepEqual([v13.result, /^0 attributable;/.test(v13.observed), /opened a VS Code window in this run/.test(v13.observed)], ['inconclusive', true, true], v13.observed);
    const removed = classifyCopilotChanges(diff([], [], ['logs/process-1-9932.log']), { pids: [], lookup });
    assert.equal(removed.otherProcess.length, 0, 'a removed log is not explained by its PID');
    assert.equal(classifyCopilotChanges(diff(['logs/process-1-9932.log']), { pids: [] }).notAttributable.length, 1, 'without a lookup nothing is "another process"');
    // P0-9's own recorded change, with the operator's finding as the live process.
    const p09 = JSON.parse(readFileSync(path.join(EVIDENCE_DIR, 'safety', '20261129T202203Z-P0-9', 'copilot-after.json'), 'utf8'));
    const c09 = classifyCopilotChanges(p09, { pids: [35700], lookup });
    assert.equal(copilotCheckResult(p09, c09).result, true, JSON.stringify(c09));
    // The real lookup (CIM, names only) finds this process and its parent.
    const self = processNamesFor(process.pid, listProcesses());
    assert.equal(String(self?.name).toLowerCase(), 'node.exe');
    assert.ok(self.parentPid > 0);
  });

  await test('plan after the first turn: P0-9\'s quota snapshots (premium entitlement 1500, not unlimited) are consistent with Copilot Pro; unlimited, another entitlement or no snapshots are inconclusive and block every further turn; used requests and remaining percentage recorded first and last', () => {
    const usages = readP09('turn.json').usage;
    const q = inspectQuotaAfterTurn(usages, { binding: 'individual' });
    assert.equal(q.consistentWithPro, true, q.reason);
    assert.deepEqual([q.premium.entitlementRequests, q.premium.usedRequestsFirst, q.premium.usedRequestsLast, q.premium.remainingPercentageFirst, q.premium.remainingPercentageLast, q.snapshotsSeen], [PRO_PREMIUM_ENTITLEMENT, 0, 0, 100, 100, 3]);
    const withPremium = (p) => [{ _meta: { quotaSnapshots: { premium_interactions: p } } }];
    assert.match(inspectQuotaAfterTurn(withPremium({ isUnlimitedEntitlement: true, entitlementRequests: -1 })).reason, /unlimited/);
    assert.match(inspectQuotaAfterTurn(withPremium({ isUnlimitedEntitlement: false, entitlementRequests: 300 })).reason, /is 300, not 1500/);
    assert.match(inspectQuotaAfterTurn([{ inputTokens: 1 }]).reason, /no quotaSnapshots/);
    const account = confirmedFor();
    account.recordPlanAfterTurn(inspectQuotaAfterTurn(withPremium({ isUnlimitedEntitlement: true })));
    assert.throws(() => requireConfirmedAccount(account, 'a turn'), /a turn refused: the plan seen after a turn is not consistent with Copilot Pro/);
    requireConfirmedAccount(account, 'createSession');
    const fine = confirmedFor();
    fine.recordPlanAfterTurn(q);
    requireConfirmedAccount(fine, 'a turn');
  });

  await test('cost per turn: P0-9\'s three chat/usage actions are two model calls (the first reported twice); tokens 83172 input (41509 cached), 182 output; 11,012,540,000 nano-AIU as the turn\'s running total (second call 546,490,000); context attribution 10510 + 112 + 28771; decreasing values are summed; run totals add up', () => {
    const turn = readP09('turn.json');
    assert.equal(modelCallsOf(turn.usage).length, 2);
    const c = turnCost(turn);
    assert.deepEqual([c.modelCalls, c.usageActions, c.tokens, c.nanoAiu, c.calls[1].nanoAiuThisCall, c.costField], [2, 3, { input: 83172, cached: 41509, output: 182 }, 11_012_540_000, 546_490_000, 2]);
    assert.match(c.nanoAiuBasis, /running total/);
    assert.deepEqual(c.contextAttribution.entries.map((e) => e.tokens), [10510, 112, 28771]);
    assert.equal(Math.round(c.credits * 100) / 100, 11.01);
    const perCall = turnCost({ usage: [{ inputTokens: 1, _meta: { copilotUsage: { totalNanoAiu: 5e9 } } }, { inputTokens: 2, _meta: { copilotUsage: { totalNanoAiu: 1e9 } } }] });
    assert.deepEqual([perCall.nanoAiu, /sum of the per-call values/.test(perCall.nanoAiuBasis)], [6e9, true], 'decreasing values: summed, never under-counted');
    const none = turnCost({ usage: [{ inputTokens: 3, outputTokens: 1 }] });
    assert.deepEqual([none.modelCalls, none.nanoAiu], [1, 0]);
    const ctx = {};
    addTurnCost(ctx, c);
    addTurnCost(ctx, perCall);
    assert.deepEqual([ctx.cost.turns.length, ctx.cost.nanoAiu, ctx.cost.modelCalls, ctx.tokens.input], [2, 17_012_540_000, 4, 83175]);
  });

  await test(`credit ledger and gate: the committed ledger's first row is P0-9 (11.01 credits, from its turn.json); a missing or malformed ledger refuses; spent plus the projection over the ceiling (${POC_CREDIT_CEILING}) refuses; --credit-ceiling only lowers it; a second row for one run is refused; TurnBudget with a refusing gate throws BudgetGateError (exit ${LEDGER_EXIT}) and sends nothing`, () => {
    const real = readLedger();
    assert.equal(real.ok, true, real.error);
    assert.equal(real.rows[0].runId, '20261129T202203Z-P0-9');
    assert.equal(real.rows[0].nanoAiu, turnCost(readP09('turn.json')).nanoAiu, 'the row matches the run\'s evidence');
    assert.equal(real.rows[0].turns, 1);
    const dir = path.join(RAW_DIR, 'ledger');
    mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'ledger.json');
    assert.match(ledgerGate({ file }).reason, /missing/);
    assert.equal(ledgerGate({ file }).ok, false);
    writeFileSync(file, '{ not json');
    assert.equal(ledgerGate({ file }).ok, false);
    writeFileSync(file, JSON.stringify({ rows: [{ runId: 'x' }] }));
    assert.match(ledgerGate({ file }).reason, /lacks runId, turns or a non-negative nanoAiu/);
    rmSync(file);
    appendLedgerRow({ runId: 'r1', turns: 1, nanoAiu: 500e9 }, { evidenceDir: dir });
    assert.throws(() => appendLedgerRow({ runId: 'r1', turns: 1, nanoAiu: 1 }, { evidenceDir: dir }), /already has a row/);
    const g1 = ledgerGate({ file, floorNanoAiu: 15e9, turns: 1 });
    assert.equal(projectTurnNanoAiu(readLedger(file).rows, 15e9), 500e9, 'the largest turn in the ledger is the projection');
    assert.equal(g1.ok, false, 'spent 500 plus a 500 projection is over 600');
    appendLedgerRow({ runId: 'r2', turns: 10, nanoAiu: 50e9, turnNanoAiu: Array(10).fill(5e9) }, { evidenceDir: dir });
    assert.equal(ledgerTotals(readLedger(file).rows).nanoAiu, 550e9);
    rmSync(file);
    appendLedgerRow({ runId: 'r3', turns: 1, nanoAiu: 11e9 }, { evidenceDir: dir });
    assert.equal(ledgerGate({ file, floorNanoAiu: 15e9 }).ok, true);
    assert.equal(ledgerGate({ file, floorNanoAiu: 15e9, ceilingCredits: 20 }).ok, false, 'a lowered ceiling refuses');
    assert.equal(ledgerGate({ file, floorNanoAiu: 15e9, ceilingCredits: 10_000 }).ceilingCredits, POC_CREDIT_CEILING, 'never raised');
    assert.equal(ledgerGate({ file, floorNanoAiu: 15e9, extraNanoAiu: 580e9 }).ok, false, 'what this run spent counts');
    assert.equal(parseCreditCeiling('50'), 50);
    assert.throws(() => parseCreditCeiling('601'), /only lower/);
    assert.throws(() => parseCreditCeiling('0'), /positive/);
    const budget = new TurnBudget(2, { gate: () => ({ ok: false, reason: 'selftest: over the ceiling' }) });
    assert.throws(() => budget.take(), (e) => e instanceof BudgetGateError && e.exitCode === LEDGER_EXIT);
    assert.deepEqual([budget.used, budget.gateResults.length], [0, 1]);
  });

  await test('C4 for the file change: a native, non-shell request naming exactly one path, the target, is approved once with a once-only option; another path, two paths, no path, a shell (by toolKind, by name, by a command in its input), a contributor or a standing grant only are denied; str_replace_editor, relative paths, file URIs, *** Begin Patch and content references are read; every request recorded in full', async () => {
    const wd = path.join(RAW_DIR, 'policy-wd');
    const target = path.join(wd, 'README.md');
    const opts = [{ id: 'allow-once', label: 'Allow once', kind: 'approve' }, { id: 'allow-session-rules:["Edit(./**)"]', label: 'Allow in this session', kind: 'approve' }, { id: 'deny', label: 'Deny', kind: 'deny' }];
    const p = makeFileEditPolicy({ targetFile: target, workingDir: wd, readContent: async () => JSON.stringify({ path: 'README.md' }) });
    const d = (id, extra) => p.decide({ toolCallId: id, toolName: 'edit', displayName: 'Edit', options: opts, ...extra });
    const other = await d('o', { toolInput: JSON.stringify({ path: path.join(wd, 'src', 'a.js'), old_str: 'a', new_str: 'b' }) });
    assert.deepEqual([other.approve, other.rule], [false, 'other-path']);
    assert.deepEqual([(await d('two', { toolInput: JSON.stringify({ paths: ['README.md', 'src/a.js'] }) })).rule, (await d('none', { toolInput: JSON.stringify({ old_str: 'x' }) })).rule], ['more-than-one-path', 'no-path']);
    assert.equal((await d('kind', { toolInput: JSON.stringify({ path: 'README.md' }), _meta: { toolKind: 'terminal' } })).rule, 'shell-not-allowed');
    assert.equal((await p.decide({ toolCallId: 'ps', toolName: 'powershell', toolInput: JSON.stringify({ command: 'Add-Content README.md x' }), options: opts })).rule, 'shell-not-allowed');
    assert.equal((await d('cmd', { toolInput: JSON.stringify({ command: 'echo x > README.md', path: 'README.md' }) })).rule, 'shell-not-allowed');
    assert.equal((await d('mcp', { toolInput: JSON.stringify({ path: 'README.md' }), contributor: { kind: 'mcp' } })).rule, 'not-native');
    assert.equal((await d('grant', { toolInput: JSON.stringify({ path: 'README.md' }), options: [opts[1]] })).rule, 'no-once-option');
    const ok = await d('ok', { toolInput: JSON.stringify({ command: 'str_replace', path: target, old_str: 'a', new_str: 'b' }), edits: { items: [{ before: { uri: pathToFileURL(target).href }, after: { uri: pathToFileURL(target).href }, diff: { added: 1 } }] }, intention: 'append', confirmationTitle: 'Edit file' });
    assert.deepEqual([ok.approve, ok.rule, ok.selectedOptionId, ok.distinctPaths], [true, 'edit-target-exact', 'allow-once', 1]);
    assert.deepEqual([ok.request.toolName, ok.request.intention, ok.request.confirmationTitle, ok.request.edits.length, ok.request.options.length], ['edit', 'append', 'Edit file', 1, 3], 'recorded in full');
    assert.equal((await d('again', { toolInput: JSON.stringify({ path: 'README.md' }) })).rule, 'already-approved', 'at most once');
    const fresh = () => makeFileEditPolicy({ targetFile: target, workingDir: wd, readContent: async () => JSON.stringify({ filePath: 'README.md' }) });
    assert.equal((await fresh().decide({ toolCallId: 'rel', toolName: 'replace_string_in_file', toolInput: JSON.stringify({ filePath: 'README.md', oldString: 'a', newString: 'b' }), options: opts })).approve, true, 'relative path');
    assert.equal((await fresh().decide({ toolCallId: 'patch', toolName: 'apply_patch', toolInput: JSON.stringify({ input: '*** Begin Patch\n*** Update File: README.md\n@@\n+x\n*** End Patch' }), options: opts })).approve, true, 'a patch naming the target');
    assert.equal((await fresh().decide({ toolCallId: 'patch2', toolName: 'apply_patch', toolInput: JSON.stringify({ input: '*** Begin Patch\n*** Update File: README.md\n*** Add File: x.txt\n*** End Patch' }), options: opts })).rule, 'more-than-one-path');
    const ref = await fresh().decide({ toolCallId: 'ref', toolName: 'edit', toolInput: { uri: 'ahp-content:/input-1' }, options: opts });
    assert.deepEqual([ref.approve, ref.inputForm], [true, 'content-ref (read)']);
    assert.equal((await fresh().decide({ toolCallId: 'scheme', toolName: 'edit', toolInput: JSON.stringify({ uri: 'vscode-remote://x/README.md' }), options: opts })).rule, 'other-path', 'another URI scheme is never the target');
    assert.equal(shellReason({ toolName: 'view', toolInput: JSON.stringify({ command: 'view', path: 'README.md' }) }), null, 'an editor sub-command is not a shell');
    assert.ok(pathsNamed({ toolInput: JSON.stringify({ path: '%USERPROFILE%\\x\\README.md' }) }, wd)[0].resolved.startsWith(HOME), 'redacted aliases expand back for the outcome check');
    assert.equal(p.decideResult({ toolCallId: 'ok' }).approve, true);
    assert.equal(p.decideResult({ toolCallId: 'o' }).approve, false);
  });

  await test('file change verify and restore on a temporary git repository (never the demo): exact append (LF or CRLF) passes; blank lines only inconclusive; a different text fails; another changed path is reported and left alone by the restore; a staged change, a deletion and an untracked file; the restore runs git checkout -- <file> only', () => {
    const t = makeTempRepo('verify');
    const original = headContent(t.repo);
    assert.equal(original, TEMP_README);
    const expected = expectedContent(original);
    assert.ok(expected.endsWith(`- Tests: \`node --test\`.\n${FILE_CHANGE_LINE}\n`));
    const editCall = { toolCallId: 'e1', toolName: 'edit', toolKind: 'edit', status: 'completed', success: true, confirmed: 'not-needed', toolInput: JSON.stringify({ path: t.readme }), fileEdits: [] };
    writeFileSync(t.readme, expected);
    let v = verifyFileChange({ repo: t.repo, original, toolCalls: [editCall] });
    assert.deepEqual([v.targetChanged, v.content.result, v.outcome.outcome, v.git.target?.path, v.git.others.length], [true, 'exact', 'native-edit', 'README.md', 0]);
    writeFileSync(t.readme, expected.replace(/\n/g, '\r\n'));
    assert.equal(verifyFileChange({ repo: t.repo, original, toolCalls: [editCall] }).content.result, 'exact', 'CRLF normalised');
    writeFileSync(t.readme, expected.replace(`\n${FILE_CHANGE_LINE}`, `\n\n${FILE_CHANGE_LINE}`));
    assert.equal(compareContent(readFileSync(t.readme, 'utf8'), expected).result, 'whitespace-only');
    writeFileSync(t.readme, `${original}Something else.\n`);
    assert.equal(verifyFileChange({ repo: t.repo, original, toolCalls: [editCall] }).content.result, 'different');
    writeFileSync(t.readme, expected);
    writeFileSync(t.other, "'use strict';\n// another change\n");
    writeFileSync(path.join(t.repo, 'new.txt'), 'untracked\n');
    v = verifyFileChange({ repo: t.repo, original, toolCalls: [{ ...editCall, toolName: 'powershell', toolKind: 'terminal', toolInput: JSON.stringify({ command: 'Add-Content README.md x' }) }] });
    assert.deepEqual([v.outcome.outcome, v.git.others.map((e) => e.path).sort()], ['shell', ['new.txt', 'src/a.js']]);
    let r = restoreTarget({ repo: t.repo });
    assert.equal(r.targetClean, true);
    assert.deepEqual(r.commands.map((c) => c.command), ['git checkout -- README.md']);
    assert.deepEqual(r.othersLeftAlone.map((e) => e.path).sort(), ['new.txt', 'src/a.js'], 'other changes left alone and reported');
    assert.equal(readFileSync(t.readme, 'utf8'), original);
    assert.ok(readFileSync(t.other, 'utf8').includes('another change') && existsSync(path.join(t.repo, 'new.txt')), 'never touched');
    const ctx = flowCtx();
    recordRestore(ctx, 'ST', r);
    assert.match(ctx.get('demo-restored').observed, /2 other changed paths left alone/);
    // A staged change: git checkout -- restores from the index, so HEAD is used for this file only.
    writeFileSync(t.readme, expected);
    t.g('add', 'README.md');
    r = restoreTarget({ repo: t.repo });
    assert.deepEqual([r.targetClean, r.commands.map((c) => c.command)], [true, ['git checkout -- README.md', 'git checkout HEAD -- README.md']]);
    rmSync(t.readme);
    assert.equal(verifyFileChange({ repo: t.repo, original }).content.result, 'missing');
    assert.equal(restoreTarget({ repo: t.repo }).targetClean, true, 'a deleted target is restored');
    assert.equal(restoreTarget({ repo: t.repo }).commands.length, 0, 'nothing to do the second time');
    assert.deepEqual(porcelain(t.repo).entries.map((e) => e.path).sort(), ['new.txt', 'src/a.js']);
    assert.equal(classifyEditOutcome({ targetChanged: false, toolCalls: [editCall], targetFile: t.readme, workingDir: t.repo }).outcome, 'none');
    assert.equal(classifyEditOutcome({ targetChanged: true, toolCalls: [{ ...editCall, toolName: 'view', toolInput: JSON.stringify({ path: t.readme }) }], targetFile: t.readme, workingDir: t.repo }).outcome, 'unexplained', 'a read of the target is not the edit');
  });

  await test('agent folder: VSCODE_AGENT_FOLDER is not set by default, only with the owner\'s opt-in; a change of the supervisor\'s log alone is an observation, anything else is not', () => {
    const paths = hostPaths('individual');
    const def = buildHostCommand({ tunnelExe: 'C:\\x\\bin\\code-tunnel.exe' }, paths);
    assert.equal('VSCODE_AGENT_FOLDER' in def.envSet, false, 'not set by default');
    assert.deepEqual(hostDirKeys(), HOST_DIR_KEYS);
    assert.ok(!HOST_DIR_KEYS.includes('agentFolder'), 'no agent-folder created by default');
    const opted = buildHostCommand({ tunnelExe: 'C:\\x\\bin\\code-tunnel.exe' }, paths, { agentFolderEnv: true });
    assert.equal(opted.envSet.VSCODE_AGENT_FOLDER, paths.agentFolder);
    assert.ok(hostDirKeys({ agentFolderEnv: true }).includes('agentFolder'));
    assert.equal(HOST_CLI.env.optIn.VSCODE_AGENT_FOLDER.flag, '--owner-allows-vscode-agent-folder');
    const L = (exists, files) => ({ exists, fileCount: files.length, files: files.map(([p, size, mtime = 't0']) => ({ path: p, size, mtime })) });
    const log = 'cli/agent-host-stable.log';
    assert.equal(classifyAgentFolderChange(L(true, [[log, 10]]), L(true, [[log, 10]])).unchanged, true);
    const grown = classifyAgentFolderChange(L(true, [[log, 10]]), L(true, [[log, 99, 't1']]), { logRelPath: log });
    assert.deepEqual([grown.unchanged, grown.onlySupervisorLog, grown.log, grown.logBytes], [false, true, log, { before: 10, after: 99 }]);
    const created = classifyAgentFolderChange(L(false, []), L(true, [[log, 5]]));
    assert.equal(created.onlySupervisorLog, true, 'first start: folder and log created; the 1.148.0 log name is accepted when the supervisor named none');
    const more = classifyAgentFolderChange(L(true, [[log, 10]]), L(true, [[log, 20, 't1'], ['cli/servers/x.bin', 1]]), { logRelPath: log });
    assert.deepEqual([more.onlySupervisorLog, more.other], [false, ['cli/servers/x.bin']]);
    const gone = classifyAgentFolderChange(L(true, [[log, 10], ['data/a', 1]]), L(true, [[log, 20, 't1']]), { logRelPath: log });
    assert.equal(gone.onlySupervisorLog, false, 'a removed file is never only the log');
    const otherLog = classifyAgentFolderChange(L(true, []), L(true, [['cli/agent-host-insiders.log', 3]]), { logRelPath: log });
    assert.equal(otherLog.onlySupervisorLog, false, 'with a named log, another log file is another change');
  });
  await test('account bindings: individual (the personal Copilot Pro account) and enterprise (the work seat, 2026-11-29, each on its own computer), each with its own host folder; anything else refused', () => {
    assert.equal(checkAccountBinding('individual'), 'individual');
    assert.equal(checkAccountBinding('enterprise'), 'enterprise');
    assert.ok(hostPaths('enterprise').root.endsWith(path.join('hosts', 'enterprise')) && hostPaths('individual').root.endsWith(path.join('hosts', 'individual')));
    assert.throws(() => checkAccountBinding('work'), /--account takes individual/);
    assert.throws(() => checkAccountBinding(''), /--account takes individual/);
  });
  await test('account guard, expectation: machine-local file (UTF-8, UTF-8 BOM, UTF-16LE BOM, comments) or --expected-login; missing, empty, two logins, bad shape or conflicting sources refused', () => {
    const dir = path.join(RAW_DIR, 'guard');
    mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'expected-github-login.txt');
    const read = (content, cliLogin = null) => {
      if (content === null) rmSync(file, { force: true });
      else writeFileSync(file, content);
      return readExpectedLogin({ cliLogin, file });
    };
    assert.deepEqual([read(null).ok, read(null).reasons.length > 0], [false, true], 'no file, no flag');
    for (const [content, what] of [[`${FAKE_LOGIN}\n`, 'UTF-8'], [Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(`${FAKE_LOGIN}\r\n`)]), 'UTF-8 BOM'],
      [Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(`# personal account\r\n${FAKE_LOGIN}\r\n`, 'utf16le')]), 'UTF-16LE BOM (Windows PowerShell 5.1 Out-File)']]) {
      const r = read(content);
      assert.equal(r.ok, true, `${what}: ${r.reasons}`);
      assert.equal(r.login, FAKE_LOGIN);
      assert.equal(r.source, 'machine-local file');
    }
    assert.equal(read(`${FAKE_LOGIN.toUpperCase()}\n`, FAKE_LOGIN).ok, true, 'flag and file name the same login (case-insensitive)');
    assert.match(read(`${FAKE_LOGIN}\n`, OTHER_LOGIN).reasons.join(), /different logins/);
    assert.match(read(`${FAKE_LOGIN}\n${OTHER_LOGIN}\n`).reasons.join(), /exactly one login/);
    assert.match(read('\n# nothing\n').reasons.join(), /empty/);
    assert.match(read('octo cat\n').reasons.join(), /does not hold a github.com login/);
    const cli = read(null, FAKE_LOGIN);
    assert.deepEqual([cli.ok, cli.source], [true, 'command line (--expected-login)']);
    assert.equal(read(null, '').ok, false, '--expected-login without a value');
    for (const good of ['a', 'octo-cat', 'A1-b2-C3', 'x'.repeat(39)]) assert.ok(LOGIN_SHAPE.test(good), good);
    for (const bad of ['-octo', 'octo-', 'oc--to', 'octo_acme', 'x'.repeat(40), 'octo cat', 'octo/cat']) assert.ok(!LOGIN_SHAPE.test(bad), bad);
    rmSync(file, { force: true });
  });
  await test('account guard, check: the label VS Code reports must equal the expected login (any case) and come from the github provider; mismatch, other provider, no label or an EMU-style label refused; terminal shows both, evidence neither', () => {
    const expected = readExpectedLogin({ cliLogin: FAKE_LOGIN, file: path.join(RAW_DIR, 'guard', 'none.txt') });
    assert.equal(checkBridgeAccount({ expected, delivered: { provider: 'github', accountLabel: FAKE_LOGIN.toUpperCase() } }).ok, true);
    const mismatch = checkBridgeAccount({ expected, delivered: { provider: 'github', accountLabel: OTHER_LOGIN } });
    assert.deepEqual([mismatch.ok, /another account/.test(mismatch.reason)], [false, true]);
    assert.ok(!mismatch.reason.includes(OTHER_LOGIN) && !mismatch.reason.includes(FAKE_LOGIN), 'the reason (which reaches checks.json) names no login');
    assert.equal(checkBridgeAccount({ expected, delivered: { provider: 'github-enterprise', accountLabel: FAKE_LOGIN } }).ok, false);
    assert.equal(checkBridgeAccount({ expected, delivered: { provider: 'github', accountLabel: null } }).ok, false);
    assert.equal(checkBridgeAccount({ expected, delivered: { provider: 'github', accountLabel: `${FAKE_LOGIN}_acme` } }).ok, false);
    assert.equal(checkBridgeAccount({ expected: readExpectedLogin({ file: path.join(RAW_DIR, 'guard', 'none.txt') }), delivered: { provider: 'github', accountLabel: FAKE_LOGIN } }).ok, false, 'no expectation');
    assert.throws(() => confirmAccount({ expected, check: mismatch, keyFile: KEY_FILE }), /not confirmed/);
    const shown = terminalLines({ expected, check: mismatch }).join('\n');
    assert.ok(shown.includes(OTHER_LOGIN) && shown.includes(FAKE_LOGIN) && /NOT CONFIRMED/.test(shown), 'the terminal shows the label and the expectation');
    assert.ok(!redact(shown).includes(OTHER_LOGIN) && !redact(shown).includes(FAKE_LOGIN), 'anything passed through the evidence writer has neither');
    assert.equal(ACCOUNT_GUARD_EXIT.notConfirmed, 4);
    assert.equal(ACCOUNT_GUARD_EXIT.noExpectation, 5);
  });
  await test('account guard, confirmation: required by authenticate, createSession and turns; cannot be forged; evidence holds "confirmed by owner" and a keyed hash, never the login', async () => {
    const account = confirmedFor();
    assert.equal(account.evidence.confirmation, 'confirmed by owner');
    assert.match(account.evidence.loginHash, /^hmac-sha256:[0-9a-f]{12}$/);
    assert.ok(!JSON.stringify(account.evidence).toLowerCase().includes(FAKE_LOGIN));
    assert.equal(loginHash(FAKE_LOGIN.toUpperCase(), { keyFile: KEY_FILE }), account.evidence.loginHash, 'stable on this machine, case-insensitive');
    assert.notEqual(loginHash(FAKE_LOGIN, { keyFile: path.join(RAW_DIR, 'guard', 'other-key') }), account.evidence.loginHash, 'keyed: another key, another hash');
    assert.ok(!account.evidence.loginHash.includes(createHash('sha256').update(FAKE_LOGIN).digest('hex').slice(0, 12)), 'not a plain hash a reader could test guesses against');
    assert.doesNotThrow(() => requireConfirmedAccount(account, 'x'));
    for (const forged of [undefined, null, {}, { confirmation: 'confirmed by owner' }, { ...account }]) assert.throws(() => requireConfirmedAccount(forged, 'createSession'), /no account confirmation/);
    await assert.rejects(authenticate({ request: async () => assert.fail('nothing may be sent') }, { resource: 'r', tokenProvider: async () => assert.fail('no token may be taken'), account: {} }), /authenticate refused/);
    await assert.rejects(createSessionAndWait({ attachSubscription: () => assert.fail('nothing may be sent') }, { uri: 'ahp-session:/x', workingDirectories: [], config: {} }), /createSession refused/);
    await assert.rejects(runTurn({ subscribe: async () => assert.fail('nothing may be sent') }, { chatUri: 'c', turnId: 't', text: 'x', policy: null, budget: new TurnBudget(1) }), /a turn refused/);
  });
  await test('account guard, plan after sign-in: Pro recorded; Business, Enterprise, an enterprise flag or a set githubEnterpriseUri refused and the confirmation revoked; nothing exposed is "not exposed"; other values withheld', () => {
    const root = (meta, ghe = '') => ({ agents: [{ provider: COPILOT_PROVIDER, models: [{ id: 'm', policyState: 'enabled', plan: 'business' }], ...(meta ? { _meta: meta } : {}) }], config: { values: { githubEnterpriseUri: ghe } } });
    const pro = inspectPlanSignals({ root: root({ copilot_plan: 'pro' }) });
    assert.deepEqual([pro.plan, pro.pooledOrEnterprise], ['pro', false]);
    assert.ok(!pro.signals.some((s) => s.path.includes('models')), 'the model list is not read as a plan');
    const none = inspectPlanSignals({ root: root(null), authResult: {} });
    assert.deepEqual([none.plan, none.pooledOrEnterprise], [null, false]);
    for (const [meta, ghe, why] of [[{ copilotPlan: 'business' }, '', 'Business'], [{ sku: 'copilot_enterprise' }, '', 'Enterprise SKU'], [{ isEnterpriseManaged: true }, '', 'enterprise flag'], [{ organizations: ['acme'] }, '', 'organization list'], [null, 'https://acme.ghe.com', 'githubEnterpriseUri']]) {
      const r = inspectPlanSignals({ root: root(meta, ghe) });
      assert.equal(r.pooledOrEnterprise, true, why);
      assert.ok(!JSON.stringify(r).includes('acme'), `${why}: values other than plan words are withheld`);
      const account = confirmedFor();
      account.recordPlan(r);
      assert.throws(() => requireConfirmedAccount(account, 'createSession'), /createSession refused/, why);
    }
    assert.equal(inspectPlanSignals({ root: root({ plan: 'Team of ACME' }) }).signals.find((s) => s.path.endsWith('.plan')).value, '[withheld]');
    assert.equal(inspectPlanSignals({ authResult: { accountType: 'individual' } }).plan, 'individual');
  });
  await test('public repository: registered logins, this machine\'s name, the Windows account name, user SIDs and raw profile paths are redacted, and the evidence scan counts any copy', () => {
    registerIdentifier(FAKE_LOGIN);
    const host = os.hostname();
    const sid = 'S-1-5-21-1111111111-2222222222-3333333333-1001';
    const text = `login ${FAKE_LOGIN} on ${host} sid ${sid} path C:\\Users\\someoneelse\\x capability S-1-15-3-1024-1`;
    const out = redact(text);
    for (const leak of [FAKE_LOGIN, sid, 'someoneelse']) assert.ok(!out.includes(leak), `${leak} redacted: ${out}`);
    if (host.length >= 3) assert.ok(!out.toLowerCase().includes(host.toLowerCase()), 'machine name redacted');
    assert.ok(out.includes('[account]') && out.includes('[user-sid]') && out.includes('S-1-15-3-1024-1'), out);
    const dir = path.join(RAW_DIR, 'fake-evidence-identifiers');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'clean.json'), `${out}\n`);
    assert.equal(scanTree(dir, { skip: [] }).totalHits, 0, JSON.stringify(scanTree(dir, { skip: [] }).hits));
    writeFileSync(path.join(dir, 'leak.json'), `{"a":"${FAKE_LOGIN.toUpperCase()}","b":"${sid}","c":"D:/Users/someoneelse/x"}\n`);
    const s = scanTree(dir, { skip: [] });
    assert.deepEqual([s.counts['known-identifier'], s.counts['user-sid'], s.counts['profile-path']], [1, 1, 1]);
    assert.ok(!JSON.stringify(s).includes(FAKE_LOGIN.toUpperCase()), 'hits are reported by file, line and rule, never by value');
    rmSync(dir, { recursive: true, force: true });
  });

  await test('redirected view: a probe written to our folder that appears in a package\'s private copy is detected and refused; the real view passes; private copies are listed', () => {
    const la = path.join(RAW_DIR, 'fake-localappdata');
    const probeDir = path.join(la, 'co-team', 'poc');
    const pkgs = path.join(la, 'Packages');
    mkdirSync(path.join(pkgs, 'Other_app', 'LocalCache', 'Local'), { recursive: true });
    mkdirSync(probeDir, { recursive: true });
    const real = detectRedirectedView({ localAppData: la, probeDir, packagesDir: pkgs });
    assert.deepEqual([real.redirected, real.packages, real.privateCopies], [false, [], []]);
    // Stand-in for the redirection: the package's private copy of co-team is our folder (a
    // junction), so the probe shows up there, as it did from the agent's shell on 2026-11-29.
    const local = path.join(pkgs, 'Claude_test', 'LocalCache', 'Local');
    mkdirSync(local, { recursive: true });
    symlinkSync(path.join(la, 'co-team'), path.join(local, 'co-team'), 'junction');
    const red = detectRedirectedView({ localAppData: la, probeDir, packagesDir: pkgs });
    assert.deepEqual([red.redirected, red.packages, red.privateCopies], [true, ['Claude_test'], ['Claude_test']]);
    assert.match(redirectedViewReason(red), /owner's own terminal/);
    assert.deepEqual(readdirSync(probeDir).filter((f) => f.startsWith('.view-probe-')), [], 'the probe file is removed');
    rmSync(path.join(local, 'co-team'), { force: true });
    // A private copy that exists but is not where the writes land: listed for the owner, not a refusal.
    mkdirSync(path.join(local, 'co-team', 'poc'), { recursive: true });
    const listed = detectRedirectedView({ localAppData: la, probeDir, packagesDir: pkgs });
    assert.deepEqual([listed.redirected, listed.privateCopies], [false, ['Claude_test']]);
    rmSync(la, { recursive: true, force: true });
  });
  await test('approval mode: manual, or a value the host\'s own schema labels "Manual ..." (1.148.0: autoApprove default, "Manual permissions"); anything else refused', () => {
    const schema = { properties: { autoApprove: { enum: ['default', 'assisted', 'autoApprove'], enumLabels: ['Manual permissions', 'Assisted permissions', 'Allow all'] } } };
    assert.equal(isManualApproval('manual').manual, true);
    assert.equal(isManualApproval('default', null, schema).manual, true);
    assert.match(isManualApproval('default', null, schema).basis, /Manual permissions/);
    assert.equal(isManualApproval('default').manual, false, 'default without a schema saying manual');
    assert.equal(isManualApproval('assisted', schema).manual, false);
    assert.equal(isManualApproval('autoApprove', schema).manual, false);
    assert.equal(isManualApproval(null, schema).manual, false);
    assert.equal(isManualApproval('default', { properties: { autoApprove: { enum: ['default'], enumLabels: ['Allow all'] } } }).manual, false);
  });

  console.log('3 token bridge over a named pipe (fake token)');
  await test('pairing code format; wrong nonce: the bridge refuses because the runner cannot prove it', async () => {
    const l = await startTokenBridgeListener({ scopes: ['read:user'], timeoutMs: 10_000 });
    const { pipeId } = parsePairingCode(l.pairingCode);
    const wrong = makePairingCode(pipeId, randomBytes(32).toString('base64url'));
    let asked = false;
    const r = await sendTokenOverPipe({ pairingCode: wrong, getSession: async () => {
      asked = true;
      return fakeSession()();
    } });
    assert.equal(r.sent, false);
    assert.equal(asked, false, 'getSession never called');
    assert.ok(!l.events.some((e) => e.kind === 'paired'));
    l.close();
    await assert.rejects(l.token, /closed by the runner/);
  });
  await test('bad proof rejected by the listener; three bad proofs close it', async () => {
    const l = await startTokenBridgeListener({ scopes: ['read:user'], timeoutMs: 10_000, maxBadProofs: 3 });
    const { pipeId } = parsePairingCode(l.pairingCode);
    for (let i = 0; i < 3; i += 1) {
      const sock = net.connect(pipePathFor(pipeId));
      await new Promise((r) => sock.once('connect', r));
      const ch = new LineChannel(sock);
      const cc = randomChallenge();
      ch.send({ type: 'hello', protocol: PROTOCOL, clientChallenge: cc });
      const challenge = await ch.next(5000);
      assert.equal(challenge.type, 'challenge');
      ch.send({ type: 'proof', clientProof: proof(randomBytes(32).toString('base64url'), 'client', challenge.serverChallenge, cc) });
      const answer = await ch.next(5000);
      assert.deepEqual(answer, { type: 'rejected', reason: 'bad-proof' });
      sock.destroy();
    }
    await assert.rejects(l.token, /3 wrong pairing proofs/);
    assert.equal(l.events.filter((e) => e.kind === 'bad-proof').length, 3);
  });
  await test('a pipe squatter without the code gets no token', async () => {
    const pipeId = randomBytes(16).toString('hex');
    const nonce = randomBytes(32).toString('base64url');
    let got = null;
    const rogue = net.createServer((s) => {
      const ch = new LineChannel(s);
      (async () => {
        await ch.next(5000);
        ch.send({ type: 'challenge', serverChallenge: randomChallenge(), serverProof: 'forged' });
        got = await ch.next(2000).catch(() => null);
      })().catch(() => {});
    });
    await new Promise((r) => rogue.listen(pipePathFor(pipeId), r));
    let asked = false;
    const r = await sendTokenOverPipe({ pairingCode: makePairingCode(pipeId, nonce), getSession: async () => {
      asked = true;
      return fakeSession()();
    } });
    await new Promise((res) => setTimeout(res, 200));
    rogue.close();
    assert.equal(r.sent, false);
    assert.equal(asked, false);
    assert.equal(got, null);
  });
  await test('scopes outside ALLOWED_SCOPES: the bridge declines, the listener reports it', async () => {
    const l = await startTokenBridgeListener({ scopes: ['delete_repo'], timeoutMs: 10_000 });
    const r = await sendTokenOverPipe({ pairingCode: l.pairingCode, allowedScopes: ['read:user'], getSession: fakeSession() });
    assert.equal(r.sent, false);
    await assert.rejects(l.token, /declined \(scope-not-allowed\)/);
  });
  await test('good path delivers the fake token and the account label in memory, after the owner saw both; the used code cannot be reused', async () => {
    const l = await startTokenBridgeListener({ scopes: ['read:user'], timeoutMs: 10_000 });
    let shown = null;
    const r = await sendTokenOverPipe({ pairingCode: l.pairingCode, confirmSend: async (s) => {
      shown = s;
      return true;
    }, getSession: fakeSession() });
    assert.equal(r.sent, true);
    assert.deepEqual(shown, { scopes: ['read:user'], accountLabel: FAKE_LOGIN });
    const got = await l.token;
    assert.equal(got.token === FAKE_GITHUB_TOKEN, true);
    assert.deepEqual([got.scopes, got.provider, got.accountLabel], [['read:user'], 'github', FAKE_LOGIN]);
    assert.ok(!JSON.stringify(l.events).includes(FAKE_LOGIN), 'listener events (written to session.json) carry no label');
    await assert.rejects(sendTokenOverPipe({ pairingCode: l.pairingCode, getSession: fakeSession(), timeoutMs: 3000 }), /cannot reach the runner/);
  });
  await test('bridge v2: a session from another provider or without an account label is never sent; the owner declining sends nothing; a version 1 bridge is refused', async () => {
    for (const [session, reason] of [[fakeSession(FAKE_GITHUB_TOKEN, { provider: 'github-enterprise' }), 'wrong-provider'], [fakeSession(FAKE_GITHUB_TOKEN, { accountLabel: null }), 'no-account-label']]) {
      const l = await startTokenBridgeListener({ scopes: ['read:user'], timeoutMs: 10_000 });
      let asked = false;
      const r = await sendTokenOverPipe({ pairingCode: l.pairingCode, getSession: session, confirmSend: async () => {
        asked = true;
        return true;
      } });
      assert.deepEqual([r.sent, asked], [false, false], reason);
      await assert.rejects(l.token, new RegExp(`declined \\(${reason}\\)`));
    }
    const l = await startTokenBridgeListener({ scopes: ['read:user'], timeoutMs: 10_000 });
    const r = await sendTokenOverPipe({ pairingCode: l.pairingCode, getSession: fakeSession(), confirmSend: async () => false });
    assert.equal(r.sent, false);
    await assert.rejects(l.token, /declined \(owner-declined\)/);
    assert.equal(AUTH_PROVIDER_ID, 'github');
    const v1 = await startTokenBridgeListener({ scopes: ['read:user'], timeoutMs: 10_000 });
    const sock = net.connect(pipePathFor(parsePairingCode(v1.pairingCode).pipeId));
    await new Promise((res) => sock.once('connect', res));
    const ch = new LineChannel(sock);
    ch.send({ type: 'hello', protocol: 'coteam-poc-token-bridge/1', clientChallenge: randomChallenge() });
    assert.deepEqual(await ch.next(5000), { type: 'rejected', reason: 'bad-hello' });
    sock.destroy();
    v1.close();
    await assert.rejects(v1.token, /closed by the runner/);
  });

  // The bridge's automatic flow (token-bridge/rendezvous.js autoSend) with VS Code replaced by fakes.
  const fakeAccounts = (signedIn) => async (login, scopes, { probeOnly }) => {
    if (!signedIn.includes(login.toLowerCase())) return { notSignedIn: true };
    return probeOnly ? {} : { session: { token: FAKE_GITHUB_TOKEN, scopes, accountLabel: login, provider: 'github' } };
  };
  const expectedOk = () => rendezvous.parseExpectedLogin(Buffer.from(`# personal\n${FAKE_LOGIN}\n`));
  const bridgeFile = () => path.join(RAW_DIR, 'bridge', `request-${randomBytes(4).toString('hex')}.json`);
  await test('rendezvous: a fresh request file pairs with the bridge\'s automatic flow, no typed code; one dialog naming account and scopes; the file is gone once paired', async () => {
    const file = bridgeFile();
    const l = await startTokenBridgeListener({ scopes: ['read:user'], timeoutMs: 10_000, rendezvous: { file, runId: 'selftest-run' } });
    const req = rendezvous.readRequestFile(file);
    assert.equal(req.state, 'fresh', req.reason);
    assert.equal(rendezvous.pairingCodeOf(req.request), l.pairingCode, 'the file carries what the code carried');
    assert.deepEqual([req.request.runId, req.request.scopes], ['selftest-run', ['read:user']]);
    const asked = [];
    const consent = rendezvous.createConsentState();
    const r = await rendezvous.autoSend({ request: req.request, expectedLogin: expectedOk(), getAccountSession: fakeAccounts([FAKE_LOGIN]), ask: async (q) => {
      asked.push(q);
      return rendezvous.BUTTONS.once;
    }, consent, sendTokenOverPipe, allowedScopes: ['read:user', 'user:email'] });
    assert.equal(r.sent, true, r.reason);
    const got = await l.token;
    assert.deepEqual([got.token === FAKE_GITHUB_TOKEN, got.accountLabel], [true, FAKE_LOGIN]);
    assert.equal(asked.length, 1);
    assert.deepEqual(asked[0].scopes, ['read:user']);
    assert.match(rendezvous.consentText(asked[0]), new RegExp(`"${FAKE_LOGIN}" \\(scopes: read:user\\)`));
    assert.equal(consent.standing, null, '"Send token" leaves no standing consent');
    assert.equal(existsSync(file), false, 'request file removed');
    assert.ok(l.events.some((e) => e.kind === 'request-file-removed' && e.why === 'paired'));
    assert.ok(!JSON.stringify(l.events).includes(FAKE_LOGIN));
  });
  await test('rendezvous: an expired, malformed or foreign file is ignored by the bridge and removed by the next runner; a timeout removes the runner\'s own file', async () => {
    const file = bridgeFile();
    mkdirSync(path.dirname(file), { recursive: true });
    const old = rendezvous.makeRequest({ pipeId: 'a'.repeat(32), nonce: randomBytes(32).toString('base64url'), runId: 'old-run', scopes: ['read:user'], ttlMs: 1000, now: Date.now() - 5000 });
    for (const [content, state] of [[JSON.stringify(old), 'stale'], ['{not json', 'malformed'], [JSON.stringify({ ...old, kind: 'something-else' }), 'malformed'], [JSON.stringify({ ...old, protocol: 'coteam-poc-token-bridge/1' }), 'malformed'], [JSON.stringify({ ...old, createdAt: new Date(Date.now() + 3_600_000).toISOString(), expiresAt: new Date(Date.now() + 3_700_000).toISOString() }), 'malformed'], [JSON.stringify({ ...old, expiresAt: new Date(Date.now() + 7_200_000).toISOString() }), 'malformed']]) {
      writeFileSync(file, content);
      assert.equal(rendezvous.readRequestFile(file).state, state, content.slice(0, 60));
    }
    writeFileSync(file, JSON.stringify(old));
    const l = await startTokenBridgeListener({ scopes: ['read:user'], timeoutMs: 400, rendezvous: { file, runId: 'new-run' } });
    assert.equal(l.earlierRequest.state, 'stale', 'the expired file was found');
    assert.equal(rendezvous.readRequestFile(file).request.runId, 'new-run', 'and replaced by this run\'s request');
    await assert.rejects(l.token, /no token within/);
    assert.equal(existsSync(file), false, 'removed on timeout');
    writeFileSync(file, '{not json');
    assert.deepEqual(clearRequestFile(file), { state: 'malformed', reason: 'not JSON', removed: true });
  });
  await test('rendezvous: standing consent ("Send for every test run until this window closes") sends later runs without a dialog, only for that account and those scopes; turned off, it asks again; a closed dialog sends nothing', async () => {
    const consent = rendezvous.createConsentState();
    assert.equal(rendezvous.decideSend(consent, { accountLabel: FAKE_LOGIN, scopes: ['read:user'] }), 'ask');
    assert.deepEqual(rendezvous.applyChoice(consent, rendezvous.BUTTONS.standing, { accountLabel: FAKE_LOGIN, scopes: ['read:user', 'user:email'] }), { send: true, standingChanged: true });
    assert.equal(rendezvous.decideSend(consent, { accountLabel: FAKE_LOGIN.toUpperCase(), scopes: ['user:email'] }), 'send', 'same account in any case, a subset of the scopes');
    assert.equal(rendezvous.decideSend(consent, { accountLabel: OTHER_LOGIN, scopes: ['read:user'] }), 'ask', 'another account');
    assert.equal(rendezvous.decideSend(consent, { accountLabel: FAKE_LOGIN, scopes: ['repo'] }), 'ask', 'a scope not consented');
    assert.equal(rendezvous.applyChoice(rendezvous.createConsentState(), undefined, { accountLabel: FAKE_LOGIN, scopes: [] }).send, false, 'dialog closed');
    // Two runs in a row: the second sends without asking.
    let asks = 0;
    const ask = async () => {
      asks += 1;
      return rendezvous.BUTTONS.standing;
    };
    const live = rendezvous.createConsentState();
    for (let i = 0; i < 2; i += 1) {
      const file = bridgeFile();
      const l = await startTokenBridgeListener({ scopes: ['read:user'], timeoutMs: 10_000, rendezvous: { file, runId: `run-${i}` } });
      const r = await rendezvous.autoSend({ request: rendezvous.readRequestFile(file).request, expectedLogin: expectedOk(), getAccountSession: fakeAccounts([FAKE_LOGIN]), ask, consent: live, sendTokenOverPipe, allowedScopes: ['read:user', 'user:email'] });
      assert.equal(r.sent, true, r.reason);
      assert.equal(r.askedOwner, i === 0, 'the second send is marked as sent without asking (the bridge announces it)');
      assert.equal((await l.token).accountLabel, FAKE_LOGIN);
    }
    assert.equal(asks, 1, 'asked once for two runs');
    assert.equal(rendezvous.revokeStanding(live), true);
    assert.equal(rendezvous.decideSend(live, { accountLabel: FAKE_LOGIN, scopes: ['read:user'] }), 'ask', 'turned off');
    // The owner closes the dialog: declined, nothing sent.
    const file = bridgeFile();
    const l = await startTokenBridgeListener({ scopes: ['read:user'], timeoutMs: 10_000, rendezvous: { file, runId: 'declined' } });
    const r = await rendezvous.autoSend({ request: rendezvous.readRequestFile(file).request, expectedLogin: expectedOk(), getAccountSession: fakeAccounts([FAKE_LOGIN]), ask: async () => undefined, consent: rendezvous.createConsentState(), sendTokenOverPipe, allowedScopes: ['read:user'] });
    assert.equal(r.sent, false);
    await assert.rejects(l.token, /declined \(owner-declined\)/);
    assert.equal(existsSync(file), false);
  });
  await test('rendezvous: the bridge asks for the expected login directly; not signed in: one plain sentence, nothing sent, no pairing; no or a bad expected-login file: nothing sent', async () => {
    const file = bridgeFile();
    const l = await startTokenBridgeListener({ scopes: ['read:user'], timeoutMs: 10_000, rendezvous: { file, runId: 'not-signed-in' } });
    let asked = false;
    const r = await rendezvous.autoSend({ request: rendezvous.readRequestFile(file).request, expectedLogin: expectedOk(), getAccountSession: fakeAccounts([OTHER_LOGIN]), ask: async () => {
      asked = true;
      return rendezvous.BUTTONS.once;
    }, consent: rendezvous.createConsentState(), sendTokenOverPipe, allowedScopes: ['read:user'] });
    assert.deepEqual([r.sent, r.notSignedIn, asked], [false, true, false]);
    assert.match(r.reason, new RegExp(`^the GitHub account ${FAKE_LOGIN} is not signed in to this VS Code, so nothing was sent$`));
    assert.ok(!l.events.some((e) => e.kind === 'paired'), 'no pairing');
    assert.equal(existsSync(file), true, 'the request stays open for the fallback');
    // A session for another account than asked: refused.
    const other = await rendezvous.autoSend({ request: rendezvous.readRequestFile(file).request, expectedLogin: expectedOk(), getAccountSession: async (login, scopes, { probeOnly }) => (probeOnly ? {} : { session: { token: FAKE_GITHUB_TOKEN, scopes, accountLabel: OTHER_LOGIN, provider: 'github' } }), ask: async () => rendezvous.BUTTONS.once, consent: rendezvous.createConsentState(), sendTokenOverPipe, allowedScopes: ['read:user'] });
    assert.equal(other.sent, false);
    assert.match(other.reason, /another account/);
    await assert.rejects(l.token, /declined \(no-session\)/);
    for (const [buf, why] of [[Buffer.from(''), /empty/], [Buffer.from(`${FAKE_LOGIN}\n${OTHER_LOGIN}\n`), /exactly one/], [Buffer.from('octo cat\n'), /github.com login/]]) assert.match(rendezvous.parseExpectedLogin(buf).reason, why);
    assert.equal(rendezvous.parseExpectedLogin(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(`# c\r\n${FAKE_LOGIN}\r\n`, 'utf16le')])).login, FAKE_LOGIN, 'UTF-16LE with BOM');
    const none = await rendezvous.autoSend({ request: { pipeId: 'b'.repeat(32), nonce: randomBytes(32).toString('base64url'), runId: 'x', scopes: [] }, expectedLogin: rendezvous.readExpectedLoginFile(path.join(RAW_DIR, 'no-such-file.txt')), getAccountSession: fakeAccounts([FAKE_LOGIN]), ask: async () => rendezvous.BUTTONS.once, consent: rendezvous.createConsentState(), sendTokenOverPipe, allowedScopes: [] });
    assert.deepEqual([none.sent, /no expected personal login/.test(none.reason)], [false, true]);
  });

  // After run 20261130T021254Z-P0-11 (2026-11-30): the bridge paired, the owner never answered, the
  // listener's separate 300 s wait ended the connection, and the runner waited 300 s more for a
  // token no click could deliver.
  await test('bridge wait after pairing: a paired bridge that stays silent is waited for until the overall timeout and no earlier, then the wait ends with "answered ... but sent no token"; the owner clicking afterwards sends nothing ("that test run has already ended")', async () => {
    const l = await startTokenBridgeListener({ scopes: ['read:user'], timeoutMs: 2000 });
    const t0 = Date.now();
    let click;
    const dialog = new Promise((r) => {
      click = r;
    });
    const bridgeSide = sendTokenOverPipe({ pairingCode: l.pairingCode, getSession: fakeSession(FAKE_GITHUB_TOKEN, { scopes: ['read:user'] }), confirmSend: () => dialog });
    const paired = await l.paired;
    assert.ok(Number.isInteger(paired.afterMs) && paired.afterMs >= 0 && l.pairedAfterMs() === paired.afterMs);
    let settledAt = null;
    l.token.catch(() => {
      settledAt = Date.now();
    });
    await sleep(1200);
    assert.equal(settledAt, null, 'still waiting before the overall timeout');
    await assert.rejects(l.token, /^Error: token bridge: the bridge window answered after \d+ ms but sent no token: nobody clicked "Send token" or "Cancel" in its pop-up within 2 s$/);
    assert.ok(settledAt - t0 >= 1800, `ended after ${settledAt - t0} ms`);
    await sleep(100);
    click(true);
    const late = await bridgeSide;
    assert.deepEqual([late.sent, late.ended, late.reason], [false, true, 'that test run has already ended; nothing was sent; start the run again']);
    assert.ok(!l.events.some((e) => ['token-received', 'bad-token-message'].includes(e.kind)), 'nothing reached the runner');
  });
  await test('bridge wait after pairing: a paired connection that closes (the bridge window closed or reloaded) ends the wait at once, with a specific message, not at the overall timeout', async () => {
    const l = await startTokenBridgeListener({ scopes: ['read:user'], timeoutMs: 10_000 });
    const t0 = Date.now();
    const bridgeSide = sendTokenOverPipe({ pairingCode: l.pairingCode, getSession: async () => {
      throw new Error('selftest: the bridge window went away');
    } }).catch((e) => e);
    await assert.rejects(l.token, /the bridge window answered after \d+ ms but sent no token: its connection closed before a token came \(the bridge window was probably closed or reloaded\)$/);
    assert.ok(Date.now() - t0 < 3000, `ended after ${Date.now() - t0} ms, not at the 10 s timeout`);
    assert.ok(l.events.some((e) => e.kind === 'connection-error' && e.afterPairing), JSON.stringify(l.events));
    assert.match(String(await bridgeSide), /went away/);
    // Declining and a malformed token message say the same first part.
    const d = await startTokenBridgeListener({ scopes: ['read:user'], timeoutMs: 10_000 });
    await sendTokenOverPipe({ pairingCode: d.pairingCode, getSession: fakeSession(FAKE_GITHUB_TOKEN, { scopes: ['read:user'] }), confirmSend: async () => false });
    await assert.rejects(d.token, /the bridge window answered after \d+ ms but sent no token: the bridge declined \(owner-declined\)/);
  });
  await test('bridge, an old dialog: a request whose dialog is still open does not block a newer one (each request tracked on its own); the newer run gets its token; the owner then answering the old dialog sends nothing, with a plain reason', async () => {
    const tracker = rendezvous.createRequestTracker();
    const fileA = bridgeFile();
    const lA = await startTokenBridgeListener({ scopes: ['read:user'], timeoutMs: 10_000, rendezvous: { file: fileA, runId: 'old-run' } });
    const reqA = rendezvous.readRequestFile(fileA).request;
    assert.equal(tracker.shouldHandle(reqA.pipeId), true);
    tracker.start(reqA.pipeId);
    let clickOld;
    const oldDialog = new Promise((r) => {
      clickOld = r;
    });
    const a = rendezvous.autoSend({ request: reqA, expectedLogin: expectedOk(), getAccountSession: fakeAccounts([FAKE_LOGIN]), ask: () => oldDialog, consent: rendezvous.createConsentState(), sendTokenOverPipe, allowedScopes: ['read:user'] });
    await lA.paired;
    lA.close();
    await assert.rejects(lA.token, /closed by the runner/);
    const fileB = bridgeFile();
    const lB = await startTokenBridgeListener({ scopes: ['read:user'], timeoutMs: 10_000, rendezvous: { file: fileB, runId: 'new-run' } });
    const reqB = rendezvous.readRequestFile(fileB).request;
    assert.deepEqual([tracker.shouldHandle(reqB.pipeId), tracker.shouldHandle(reqA.pipeId), tracker.inProgress()], [true, false, [reqA.pipeId]], 'the open old dialog does not block the newer request');
    tracker.start(reqB.pipeId);
    const b = await rendezvous.autoSend({ request: reqB, expectedLogin: expectedOk(), getAccountSession: fakeAccounts([FAKE_LOGIN]), ask: async () => rendezvous.BUTTONS.once, consent: rendezvous.createConsentState(), sendTokenOverPipe, allowedScopes: ['read:user'] });
    tracker.finish(reqB.pipeId);
    assert.equal(b.sent, true, b.reason);
    assert.equal((await lB.token).accountLabel, FAKE_LOGIN);
    clickOld(rendezvous.BUTTONS.once);
    const old = await a;
    tracker.finish(reqA.pipeId);
    assert.deepEqual([old.sent, old.ended, old.reason], [false, true, 'that test run has already ended; nothing was sent; start the run again']);
    assert.ok(!lA.events.some((e) => e.kind === 'token-received'));
    assert.deepEqual(tracker.inProgress(), []);
    tracker.finish('c'.repeat(32), { notSignedIn: true });
    assert.equal(tracker.shouldHandle('c'.repeat(32)), false, 'a request waiting for its account is not retried by itself');
    tracker.retryWaiting();
    assert.equal(tracker.shouldHandle('c'.repeat(32)), true, 'retried when the sign-ins change');
  });
  await test('runner wording around the bridge: before pairing it waits for the bridge window to answer, after pairing for the click in the window titled [Extension Development Host]; the pairing line; one plain sentence when no token arrived', async () => {
    const { BRIDGE_WINDOW_TITLE, bridgeNoTokenSentence, bridgePairedLine, bridgeWaitText } = await import('./lib/signed-in-step.mjs');
    assert.equal(BRIDGE_WINDOW_TITLE, '[Extension Development Host]');
    assert.equal(bridgeWaitText({ paired: false }), 'the bridge window to answer (it picks up the request by itself; after 10 s the runner opens it)');
    assert.equal(bridgeWaitText({ paired: false, helper: 'opened' }), 'the bridge window to answer (the runner opened it)');
    assert.match(bridgeWaitText({ paired: false, helper: 'never' }), /--no-open-helper/);
    assert.equal(bridgeWaitText({ paired: true }), 'your click on "Send token" in the pop-up of the VS Code window titled [Extension Development Host]');
    assert.equal(bridgePairedLine(130), '  The bridge window answered after 130 ms; its pop-up is open in the VS Code window titled [Extension Development Host].');
    assert.match(bridgePairedLine(130, 'enterprise'), /and names your WORK account\.$/);
    const s = bridgeNoTokenSentence('the bridge window answered after 130 ms but sent no token: nobody clicked "Send token" or "Cancel" in its pop-up within 600 s');
    assert.match(s, /^No token arrived \(.*\), so nothing was signed in and nothing was spent: run the same command again, and first close any old co-team pop-up that is still open in VS Code\.$/);
    assert.equal(s.split(/\.\s/).length, 1, 'one sentence');
  });

  console.log('4 C1 5-7, C2, C3, C4 against a fake host');
  const tcpHost = startFakeHost({ connectionToken: FAKE_CONNECTION_TOKEN, githubToken: FAKE_GITHUB_TOKEN, psTable: PS51 });
  const tcpEndpoint = await listen(tcpHost.server, {});
  await test('TCP endpoint via the package WebSocketTransport: initialize, root, authenticate, session, one turn', async () => {
    const { turn, transportKind } = await fullFlow(tcpEndpoint, 'tcp');
    assert.equal(transportKind, 'tcp');
    assert.equal(turn.end.type, 'chat/turnComplete');
    assert.deepEqual(tcpHost.seen.confirmations.map((c) => [c.toolCallId, c.approved]), [['tc1', true], ['tc2', false], ['tc3', false]]);
    const approved = tcpHost.seen.confirmations[0];
    assert.equal(approved.selectedOptionId, 'allow-once');
    assert.equal(approved.confirmed, 'user-action');
    assert.ok(tcpHost.seen.confirmations.slice(1).every((c) => c.reason === 'denied' && c.hasReasonMessage && !String(c.selectedOptionId ?? '').startsWith('allow')));
    assert.equal(turn.usage.at(-1).model, 'fake-model-1');
    assert.equal(detectPowerShell(turn).version, '5.1.26100.7462');
    assert.equal(tcpHost.seen.created[0].config.isolation, 'folder');
    assert.equal(tcpHost.seen.created[0].progressToken, true);
    assert.equal(tcpHost.seen.disposed.length, 1);
  });
  await test('wrong connection token refused (HTTP 403)', async () => {
    await assert.rejects(openTransport(tcpEndpoint, 'wrong-token', { attempts: 1 }), /could not open/);
    assert.ok(tcpHost.seen.refused >= 1);
  });
  await test('non-loopback endpoint refused before connecting', async () => {
    await assert.rejects(openTransport({ type: 'tcp', host: '192.0.2.10', port: 1 }, FAKE_CONNECTION_TOKEN, { attempts: 1 }), /non-loopback/);
  });
  tcpHost.server.close();

  const pipeHost = startFakeHost({ connectionToken: FAKE_CONNECTION_TOKEN, githubToken: FAKE_GITHUB_TOKEN, approvalMode: 'manual', psTable: PS7 });
  const pipeEndpoint = await listen(pipeHost.server, { pipe: `\\\\.\\pipe\\coteam-poc-selftest-${randomBytes(8).toString('hex')}` });
  await test('named-pipe endpoint via lib/ws-pipe.mjs: the same flow', async () => {
    const { turn, transportKind } = await fullFlow(pipeEndpoint, 'pipe');
    assert.equal(transportKind, 'socket');
    assert.equal(turn.end.type, 'chat/turnComplete');
    assert.equal(detectPowerShell(turn).edition, 'Core (PowerShell 7+)');
    assert.equal(pipeHost.seen.confirmations.filter((c) => c.approved).length, 1);
  });
  await test('wrong connection token refused on the pipe too', async () => {
    await assert.rejects(openTransport(pipeEndpoint, 'wrong-token', { attempts: 1 }), /could not open/);
  });
  pipeHost.server.close();

  const autoHost = startFakeHost({ connectionToken: FAKE_CONNECTION_TOKEN, githubToken: FAKE_GITHUB_TOKEN, approvalMode: 'allow-all', psTable: PS51 });
  const autoEndpoint = await listen(autoHost.server, {});
  await test('a session whose effectiveApprovalMode is not manual is detected', async () => {
    const { client } = await connectAndInitialize({ endpoint: autoEndpoint, connectionToken: FAKE_CONNECTION_TOKEN, clientId: 'coteam-poc-selftest' });
    try {
      const account = confirmedFor();
      await authenticate(client, { resource: 'https://api.github.com', account, tokenProvider: async () => ({ token: FAKE_GITHUB_TOKEN }) });
      const uri = `${COPILOT_PROVIDER}:/${sessionIdFor('selftest-auto', 1)}`;
      const created = await createSessionAndWait(client, { uri, workingDirectories: ['file:///C:/x'], config: {}, activeClient: { clientId: 'coteam-poc-selftest', tools: [] }, readyGraceMs: 300, account });
      assert.equal(effectiveApprovalMode(created.tracker.state, {}).value, 'allow-all');
      assert.equal(isManualApproval('allow-all', created.tracker.state?.config?.schema).manual, false);
    } finally {
      await client.shutdown();
    }
  });
  autoHost.server.close();

  const guardHost = startFakeHost({ connectionToken: FAKE_CONNECTION_TOKEN, githubToken: FAKE_GITHUB_TOKEN, psTable: PS51, afterAuthMeta: { copilot_plan: 'business' } });
  const guardEndpoint = await listen(guardHost.server, {});
  await test('account guard against the fake host and the fake bridge: a token for another account never reaches authenticate; a pooled plan seen after sign-in stops createSession', async () => {
    const { client } = await connectAndInitialize({ endpoint: guardEndpoint, connectionToken: FAKE_CONNECTION_TOKEN, clientId: 'coteam-poc-selftest' });
    try {
      const expected = readExpectedLogin({ cliLogin: FAKE_LOGIN, file: path.join(RAW_DIR, 'guard', 'none.txt') });
      const listener = await startTokenBridgeListener({ scopes: ['read:user'], timeoutMs: 10_000 });
      assert.equal((await sendTokenOverPipe({ pairingCode: listener.pairingCode, getSession: fakeSession(FAKE_GITHUB_TOKEN, { accountLabel: OTHER_LOGIN }) })).sent, true);
      const wrong = await listener.token;
      const check = checkBridgeAccount({ expected, delivered: wrong });
      assert.equal(check.ok, false);
      assert.throws(() => confirmAccount({ expected, check, keyFile: KEY_FILE }), /not confirmed/);
      await assert.rejects(authenticate(client, { resource: 'https://api.github.com', account: undefined, tokenProvider: async () => wrong }), /authenticate refused/);
      assert.equal(guardHost.seen.authenticated, false, 'the fake host never saw authenticate');
      // The personal account, but the host reports a Business plan once signed in.
      const listener2 = await startTokenBridgeListener({ scopes: ['read:user'], timeoutMs: 10_000 });
      await sendTokenOverPipe({ pairingCode: listener2.pairingCode, getSession: fakeSession() });
      const right = await listener2.token;
      const ok = checkBridgeAccount({ expected, delivered: right });
      const account = confirmAccount({ expected, check: ok, keyFile: KEY_FILE });
      assert.equal((await authenticate(client, { resource: 'https://api.github.com', account, tokenProvider: async () => right })).ok, true);
      const after = await subscribeRoot(client);
      after.subscription.close().catch(() => {});
      const plan = inspectPlanSignals({ root: after.root });
      assert.deepEqual([plan.plan, plan.pooledOrEnterprise], ['business', true]);
      account.recordPlan(plan);
      await assert.rejects(createSessionAndWait(client, { uri: sessionUriFor('selftest-guard', 1), workingDirectories: ['file:///C:/x'], config: {}, activeClient: { clientId: 'coteam-poc-selftest', tools: [] }, readyGraceMs: 300, account }), /createSession refused: the host reports a pooled plan/);
      assert.deepEqual(guardHost.seen.created, [], 'no session was created');
    } finally {
      await client.shutdown();
    }
  });
  guardHost.server.close();

  /** A fake host with options, a connected client, and a confirmed, signed-in account. */
  const signedIn = async (options) => {
    const h = startFakeHost({ connectionToken: FAKE_CONNECTION_TOKEN, githubToken: FAKE_GITHUB_TOKEN, psTable: PS51, ...options });
    const ep = await listen(h.server, {});
    const { client } = await connectAndInitialize({ endpoint: ep, connectionToken: FAKE_CONNECTION_TOKEN, clientId: 'coteam-poc-selftest' });
    const account = confirmedFor();
    const auth = await authenticate(client, { resource: 'https://api.github.com', account, tokenProvider: async () => ({ token: FAKE_GITHUB_TOKEN }) });
    assert.equal(auth.ok, true);
    return { h, client, account, close: async () => {
      await client.shutdown();
      h.server.close();
    } };
  };
  const sessionArgs = (account, extra = {}) => ({ workingDirectories: ['file:///C:/x'], config: {}, activeClient: { clientId: 'coteam-poc-selftest', tools: [] }, readyGraceMs: 300, account, ...extra });
  await test('session address, as the 1.148.0 host behaved: a subscribe to a session that does not exist is rejected with -32001 "No agent for session"; createSession is awaited before the subscribe, so a slow createSession is no longer raced', async () => {
    const s = await signedIn({ createDelayMs: 300 });
    try {
      const id = sessionIdFor('selftest-race', 1);
      // The RpcError text is the package's "RPC error <code>: <message>", as in run P0-6's stack.
      await assert.rejects(s.client.request('subscribe', { channel: `ahp-session:/${id}` }), (e) => e.code === -32001 && e.message === `RPC error -32001: No agent for session: ahp-session:/${id}`);
      let createdUri = null;
      const r = await createSessionAndWait(s.client, { uri: `${COPILOT_PROVIDER}:/${id}`, ...sessionArgs(s.account), onCreated: (u) => { createdUri = u; } });
      assert.deepEqual([r.ok, r.created, r.lifecycle], [true, true, 'provisional'], JSON.stringify(r.subscribeError ?? r.createError ?? r.chat?.error));
      assert.equal(createdUri, `${COPILOT_PROVIDER}:/${id}`, 'the URI handed over as soon as createSession was accepted');
    } finally {
      await s.close();
    }
  });
  await test(`session address: the forms ${SESSION_URI_FORMS.map((f) => f.form).join(', ')} are tried in that order with one UUID; a rejected form creates no session; the accepted one is recorded; one session created, not yet listed while provisional; another rejection code stops the loop`, async () => {
    assert.deepEqual(NEXT_FORM_CODES, [-32001, -32602]);
    for (const [scheme, acceptedForm, tries] of [[COPILOT_PROVIDER, '<provider>:/<uuid>', 1], ['ahp-session', 'ahp-session:/<uuid>', 2], ['copilot', 'copilot:/<uuid>', 3]]) {
      const s = await signedIn({ acceptedSessionScheme: scheme });
      try {
        const id = sessionIdFor(`selftest-forms-${scheme}`, 1);
        const attempts = [];
        const made = await createSessionWithCandidates(s.client, { sessionId: id, ...sessionArgs(s.account), onAttempt: (a) => attempts.push(a.form) });
        assert.equal(made.accepted, acceptedForm, JSON.stringify(made.attempts));
        assert.equal(made.attempts.length, tries);
        assert.deepEqual(attempts, made.attempts.map((a) => a.form), 'each attempt recorded as it happened');
        assert.ok(made.attempts.every((a) => a.uri.endsWith(`:/${id}`)), 'one UUID in every form');
        assert.ok(made.attempts.slice(0, -1).every((a) => !a.created && a.createError.code === -32001 && /No agent for session/.test(a.createError.message)));
        assert.deepEqual(s.h.seen.created.map((c) => c.channel), [made.uri], 'exactly one session created');
        assert.deepEqual([made.result.ok, made.result.lifecycle, made.sessions.before], [true, 'provisional', []]);
        const now = sessionsListedAgain(made.sessions.before, await listSessionResources(s.client), id);
        assert.deepEqual([now.foreign, now.oursListed], [[], false], 'a provisional session is not listed, and nothing else was added');
      } finally {
        await s.close();
      }
    }
    const s = await signedIn({ createSessionError: { code: -32007, message: 'auth required' } });
    try {
      const made = await createSessionWithCandidates(s.client, { sessionId: sessionIdFor('selftest-forms-stop', 1), ...sessionArgs(s.account) });
      assert.deepEqual([made.accepted, made.attempts.length, made.stoppedOn.code, made.result.created], [null, 1, -32007, false]);
      assert.deepEqual(s.h.seen.created, []);
    } finally {
      await s.close();
    }
  });
  await test('models after sign-in: the runner waits (bounded) for root/agentsChanged while the catalogue status is pending, and records it; a host that never sends one ends in a timeout', async () => {
    const s = await signedIn({ modelsAfterAuthMs: 300 });
    try {
      const m = await waitForModels(s.client, { timeoutMs: 5000 });
      assert.deepEqual([m.outcome, m.models, m.statusBefore, m.statusAfter], ['models-listed', ['fake-model-1'], 'pending', 'ready'], JSON.stringify(m));
      assert.ok(m.waitedMs >= 200 && m.actions.some((a) => a.type === 'root/agentsChanged'));
    } finally {
      await s.close();
    }
    const slow = await signedIn({ modelsAfterAuthMs: 60_000 });
    try {
      const m = await waitForModels(slow.client, { timeoutMs: 300 });
      assert.deepEqual([m.outcome, m.models.length], ['timeout', 0]);
    } finally {
      await slow.close();
    }
  });
  await test('approval with VS Code\'s keys (as 1.148.0 returned them): autoApprove left out of createSession, effectiveApprovalMode default counts as manual because the host labels it "Manual permissions"', async () => {
    const s = await signedIn({ vscodeApprovalKeys: true, approvalMode: 'default' });
    try {
      const first = await resolveConfig(s.client, { workingDirectory: 'file:///C:/x' });
      const config = createConfigFrom(first.values, first.schema, { isolation: 'folder' });
      assert.equal('autoApprove' in config, false, 'approval key not sent');
      assert.equal('effectiveApprovalMode' in config || 'availableApprovalModes' in config, false, 'read-only keys not sent');
      const made = await createSessionWithCandidates(s.client, { sessionId: sessionIdFor('selftest-vscode-keys', 1), ...sessionArgs(s.account, { config }) });
      const mode = effectiveApprovalMode(made.result.tracker.state, first.values);
      assert.equal(mode.value, 'default');
      assert.equal(isManualApproval(mode.value, made.result.tracker.state.config.schema, first.schema).manual, true);
    } finally {
      await s.close();
    }
  });

  /** runSessionFlow against a signed-in fake, with the step-8 turn; returns what the tests need. */
  const flowOn = async (s, label, { grace = 300, timeoutMs = 5000, userCopilotDir = null, userCopilotFiles = [], accountBinding = 'individual', expectedQuota = null } = {}) => {
    const ctx = flowCtx();
    const record = {};
    const id = sessionIdFor(`selftest-flow-${label}`, 1);
    let uri = null;
    let error = null;
    let out = null;
    try {
      out = await runSessionFlow(ctx, {
        client: s.client, prefix: 'ST', record, sessionId: id, provider: COPILOT_PROVIDER, workingDirectory: 'file:///C:/x', config: {},
        activeClient: { clientId: 'coteam-poc-selftest', displayName: 'co-team PoC', tools: [] }, account: s.account, budget: new TurnBudget(1), readyGraceMs: grace,
        onSessionUri: (u) => {
          uri = u;
        },
        userCopilotDir, userCopilotFiles, accountBinding, expectedQuota,
        turn: { turnId: turnIdFor(`selftest-flow-${label}`, 1), text: 'run it', policy: makeC4Policy({ shellAllowlist: ['$PSVersionTable.PSVersion'], maxApprovalsPerCommand: 1 }), allowlist: ['$PSVersionTable.PSVersion'], timeoutMs },
      });
    } catch (e) {
      error = e;
    }
    return { ctx, record, id, uri, error, turn: out?.turn ?? null };
  };
  await test('session flow, as 1.148.0 behaved in run P0-8: createSession answered, snapshot lifecycle creating, not listed; after the grace it is provisional (check passes), no foreign session, the first turn is sent, session/ready arrives during the turn (time after chat/turnStarted recorded), then exactly one session added and it is ours; approval leaving manual on ready cancels the turn', async () => {
    const s = await signedIn({});
    try {
      const f = await flowOn(s, 'provisional', { userCopilotDir: 'C:\\Users\\selftest\\.copilot', userCopilotFiles: ['logs/process-1.log'] });
      assert.equal(f.error, null, f.error?.message);
      assert.deepEqual(f.ctx.failed(), [], JSON.stringify(f.ctx.checks));
      assert.match(f.ctx.get('c2-session-provisional').observed, /^provisional: lifecycle still creating/);
      assert.equal(f.record.create.lifecycleAtSnapshot, 'creating');
      assert.equal(f.record.sessionsBeforeTurn.oursListed, false, 'not listed while provisional');
      assert.match(f.ctx.get('c2-no-foreign-session').observed, /ours not listed \(provisional\)/);
      assert.match(f.ctx.get('c2-session-ready').observed, /^session\/ready \d+ ms after chat\/turnStarted \(provisional until then\)$/);
      assert.ok(f.record.ready.readyAfterTurnStartedMs >= 0 && f.record.ready.provisionalBeforeTurn);
      assert.equal(f.ctx.get('c2-approval-manual-after-ready').result, 'pass');
      assert.equal(f.record.sessionsAfterTurn.exactlyOneOurs, true);
      assert.equal(f.ctx.get('c3-turn-complete').result, 'pass');
      assert.deepEqual(s.h.seen.turnsStarted.length, 1);
      assert.ok(!f.turn.chatUri.includes(f.id), "the default chat's URI is the host's, not derived from our session id");
      assert.deepEqual([f.record.userLevelCustomizations.length, f.record.userLevelCustomizations[0]?.folder, f.record.userLevelCustomizations[0]?.filesThere], [1, 'hooks', 0], 'the user-level hooks folder is recorded with the files there');
      assert.match(f.ctx.get('c2-server-tools').observed, /cross-session: list_sessions, create_session, send_message/);
      assert.ok(f.ctx.files['session-config-schema.json']?.schema?.properties, 'the session config schema is saved');
    } finally {
      await s.close();
    }
    const s2 = await signedIn({ vscodeApprovalKeys: true, approvalMode: 'default', approvalAfterReady: 'autoApprove', stallTurn: true });
    try {
      const f = await flowOn(s2, 'approval-change');
      assert.equal(f.error, null, f.error?.message);
      assert.equal(f.turn.end.type, 'stopped');
      assert.match(f.ctx.get('c2-session-during-turn').observed, /effectiveApprovalMode changed to autoApprove during the turn; the turn was cancelled/);
      assert.equal(f.ctx.get('c2-approval-manual-after-ready').result, 'fail');
      assert.deepEqual(s2.h.seen.turnsCancelled, [f.turn.turnId], 'chat/turnCancelled dispatched');
    } finally {
      await s2.close();
    }
  });
  await test('session flow: a session that is ready at once (ready in the snapshot, or session/ready within the grace) goes to the turn the same way; every check passes', async () => {
    for (const [readyOn, when] of [['snapshot', /^ready before the first turn \(snapshot\)$/], ['soon', /^ready before the first turn \(session\/ready \d+ ms after subscribe\)$/]]) {
      const s = await signedIn({ readyOn });
      try {
        const f = await flowOn(s, `ready-${readyOn}`, { grace: 2000 });
        assert.equal(f.error, null, `${readyOn}: ${f.error?.message}`);
        assert.deepEqual(f.ctx.failed(), [], `${readyOn}: ${JSON.stringify(f.ctx.checks)}`);
        assert.match(f.ctx.get('c2-session-provisional').observed, when, readyOn);
        assert.match(f.ctx.get('c2-session-ready').observed, /^ready before the first turn/, readyOn);
        assert.equal(f.record.sessionsBeforeTurn.oursListed, true, `${readyOn}: a ready session is listed`);
        assert.equal(f.record.sessionsAfterTurn.exactlyOneOurs, true);
        assert.equal(f.ctx.get('c2-approval-manual-after-ready'), null, 'no second approval check when it was ready before the turn');
      } finally {
        await s.close();
      }
    }
  });
  await test('session flow: a session that is not ours appearing on the host before the turn stops the run; no turn is sent; the session URI was handed over for the dispose', async () => {
    const s = await signedIn({ foreignSessionOnCreate: true });
    try {
      const f = await flowOn(s, 'foreign');
      assert.match(f.error?.message ?? '', /a session that is not ours appeared on the host \(1\); no turn is sent/);
      assert.equal(f.ctx.get('c2-no-foreign-session').result, 'fail');
      assert.match(f.ctx.get('c2-no-foreign-session').observed, /^1 foreign added/);
      assert.deepEqual(s.h.seen.turnsStarted, [], 'no turn');
      assert.equal(f.ctx.get('c3-turn-complete'), null);
      assert.ok(f.uri && f.uri.endsWith(f.id));
      assert.equal((await disposeSession(s.client, f.uri)).ok, true);
    } finally {
      await s.close();
    }
  });
  /** runSessionFlow with the file-change turn against a fake playing `scenario` on a temporary repository. */
  const fileChangeFlow = async (scenario, { maxApprovals = null } = {}) => {
    const t = makeTempRepo(`flow-${scenario}`);
    const original = headContent(t.repo);
    const s = await signedIn({ turnPlay: 'file-edit', fileEdit: { workingDir: t.repo, target: t.readme, other: t.other, scenario, apply: () => writeFileSync(t.readme, expectedContent(original)) } });
    try {
      const ctx = flowCtx();
      const record = {};
      const { turn } = await runSessionFlow(ctx, {
        client: s.client, prefix: 'ST', record, sessionId: sessionIdFor(`selftest-fc-${scenario}`, 1), provider: COPILOT_PROVIDER, workingDirectory: pathToFileURL(t.repo).href, config: {},
        activeClient: { clientId: 'coteam-poc-selftest', displayName: 'co-team PoC', tools: [] }, account: s.account, budget: new TurnBudget(1), readyGraceMs: 300,
        turn: { turnId: turnIdFor(`selftest-fc-${scenario}`, 1), timeoutMs: 5000, ...fileChangeTurn({ repo: t.repo, original }), ...(maxApprovals ? { policy: makeFileEditPolicy({ targetFile: t.readme, workingDir: t.repo, maxApprovals }) } : {}) },
      });
      recordFileChangeChecks(ctx, 'ST', { repo: t.repo, original, turn, record });
      const restore = restoreTarget({ repo: t.repo });
      return { t, s, ctx, record, turn, restore, seen: s.h.seen };
    } finally {
      await s.close();
    }
  };
  await test('file change against the fake host, an edit that needs confirmation: an edit of another path and a shell attempt are denied, the edit of README.md is approved once with allow-once, a second edit of it is denied; every request recorded in full; the file has exactly the line, nothing else changed, no shell ran; the host\'s turn changeset agrees with git; the plan after the turn is Pro, the cost recorded; turn.json written without service request identifiers; the restore leaves the repository clean', async () => {
    const f = await fileChangeFlow('confirm');
    assert.deepEqual(f.turn.decisions.map((d) => [d.toolCallId, d.approve, d.rule]), [['fe1', false, 'other-path'], ['fe2', false, 'shell-not-allowed'], ['fe3', true, 'edit-target-exact'], ['fe4', false, 'already-approved']]);
    assert.deepEqual(f.seen.confirmations.map((c) => [c.toolCallId, c.approved, c.selectedOptionId]), [['fe1', false, 'deny'], ['fe2', false, 'deny'], ['fe3', true, 'allow-once'], ['fe4', false, 'deny']]);
    assert.ok(f.seen.confirmations.filter((c) => !c.approved).every((c) => c.reason === 'denied' && c.hasReasonMessage));
    const req = f.turn.decisions[2].request;
    assert.deepEqual([req.toolName, req.toolKind, req.confirmationTitle, req.edits.length, req.options.length, typeof req.toolInput, Boolean(req.meta?.permissionRequest?.diff)], ['edit', 'edit', 'Write file?', 1, 3, 'string', true]);
    assert.match(req.edits[0].afterContent, /^pending-edit-content:\/\/[0-9a-f]+\/fe3\/[0-9a-f]+$/, 'the pending content URI recorded');
    for (const id of ['c4-edit-policy', 'account-plan-after-turn', 'turn-cost', 'edit-outcome', 'target-content', 'nothing-else-changed', 'no-shell', 'host-reported-changes', 'c2-one-session-after-turn']) assert.equal(f.ctx.get(id)?.result, 'pass', `${id}: ${f.ctx.get(id)?.observed}`);
    assert.match(f.ctx.get('c4-edit-policy').observed, /^4 confirmation requests; 1 approved \(edit, option allow-once\); 3 denied/);
    assert.match(f.ctx.get('edit-outcome').observed, /^native edit: edit \(toolKind edit\), confirmed user-action/);
    assert.deepEqual(f.record.afterTurn.thisTurn.paths, ['README.md']);
    assert.equal(f.seen.changesetSubscribes.length, 2, 'this turn\'s and the uncommitted changeset read');
    assert.deepEqual([f.record.cost.modelCalls, f.record.cost.usageActions, f.record.cost.nanoAiu], [2, 3, 2_100_000_000]);
    const dir = path.join(RAW_DIR, 'fc-evidence');
    new EvidenceWriter(dir).writeJson('turn.json', f.turn);
    const written = readFileSync(path.join(dir, 'turn.json'), 'utf8');
    assert.ok(!/fake-event-|msg_fake|fake-request-|fake-sdk-session/.test(written) && written.includes(SERVICE_ID_MARKER));
    assert.equal(scanTree(dir, { skip: [] }).counts['service-request-id'], 0);
    assert.deepEqual([f.restore.targetClean, f.restore.othersLeftAlone.length, readFileSync(f.t.readme, 'utf8')], [true, 0, TEMP_README]);
  });
  await test('file change against the fake host: an edit the host confirms by itself passes (recorded as auto-confirmed, no C4 decision); a shell command the host runs without asking that changes the file fails (-edit-outcome, -no-shell); no edit at all fails (-edit-outcome, -target-content)', async () => {
    const auto = await fileChangeFlow('auto');
    assert.deepEqual([auto.turn.decisions.length, auto.turn.autoConfirmed.map((a) => a.confirmed)], [0, ['not-needed']]);
    for (const id of ['c4-edit-policy', 'edit-outcome', 'target-content', 'nothing-else-changed', 'no-shell']) assert.equal(auto.ctx.get(id)?.result, 'pass', `${id}: ${auto.ctx.get(id)?.observed}`);
    assert.match(auto.ctx.get('c4-edit-policy').observed, /0 confirmation requests; 0 approved; 0 denied, 1 auto-confirmed by the host \(not-needed\)/);
    assert.match(auto.ctx.get('edit-outcome').observed, /confirmed not-needed/);
    const shell = await fileChangeFlow('shell');
    assert.deepEqual([shell.ctx.get('edit-outcome').result, shell.ctx.get('no-shell').result, shell.ctx.get('target-content').result], ['fail', 'fail', 'pass']);
    assert.match(shell.ctx.get('edit-outcome').observed, /^changed through a shell command: powershell Add-Content README\.md/);
    const none = await fileChangeFlow('none');
    assert.deepEqual([none.ctx.get('edit-outcome').result, none.ctx.get('target-content').result, none.ctx.get('nothing-else-changed').result], ['fail', 'fail', 'pass']);
    assert.equal(none.ctx.get('edit-outcome').observed, 'did not happen: the target is unchanged');
    for (const f of [auto, shell, none]) assert.equal(f.restore.targetClean, true);
  });
  await test('file change against the fake host, run P0-10\'s sequence: the edit call is ready with confirmed not-needed, then the running tool asks (a second ready with edits and options); the policy approves it once; the call is recorded as asked after a not-needed ready, never as auto-confirmed', async () => {
    const f = await fileChangeFlow('reconfirm');
    assert.deepEqual(f.turn.decisions.map((d) => [d.toolCallId, d.approve, d.rule, d.selectedOptionId]), [['fe1', true, 'edit-target-exact', 'allow-once']]);
    assert.deepEqual(f.turn.autoConfirmed, [], 'not counted as run without asking');
    assert.deepEqual(f.turn.askedAfterReady, [{ toolCallId: 'fe1', firstReady: 'not-needed', thenAsked: true, finalConfirmed: 'user-action' }]);
    assert.deepEqual(f.turn.readyActions.map((r) => [r.toolCallId, r.confirmed, r.asks, r.options, r.edits]), [['fe1', 'not-needed', false, 0, 0], ['fe1', null, true, 3, 1]]);
    assert.match(f.ctx.get('c4-edit-policy').observed, /^1 confirmation requests; 1 approved \(edit, option allow-once\); 0 denied, 1 asked while running after a ready with not-needed/);
    for (const id of ['c4-edit-policy', 'edit-outcome', 'target-content', 'nothing-else-changed', 'no-shell', 'host-reported-changes']) assert.equal(f.ctx.get(id)?.result, 'pass', `${id}: ${f.ctx.get(id)?.observed}`);
    assert.match(f.ctx.get('host-reported-changes').observed, /session git uncommittedChanges \? at the turn's end, \? after the changesets/);
    assert.equal(f.restore.targetClean, true);
  });
  await test('plan after the turn against the fake host: an unlimited premium entitlement makes the check inconclusive and the account guard then refuses any further turn in the run', async () => {
    const s = await signedIn({ usageMeta: 'unlimited' });
    try {
      const f = await flowOn(s, 'unlimited');
      assert.equal(f.error, null, f.error?.message);
      assert.equal(f.ctx.get('account-plan-after-turn').result, 'inconclusive');
      assert.match(f.ctx.get('account-plan-after-turn').observed, /unlimited entitlement; .*further turns in this run refused/);
      await assert.rejects(runTurn(s.client, { chatUri: f.turn.chatUri, turnId: turnIdFor('selftest-flow-unlimited', 2), text: 'again', policy: makeC4Policy({}), budget: new TurnBudget(2), account: s.account }), /a turn refused: the plan seen after a turn is not consistent with Copilot Pro/);
      assert.equal(s.h.seen.turnsStarted.length, 1, 'no second turn reached the host');
    } finally {
      await s.close();
    }
  });
  await test('server ping: the host\'s ping requests get a null result, never an error; counted by the client and the traffic recorder, and only the first exchange is written to the raw traffic', async () => {
    const h = startFakeHost({ connectionToken: FAKE_CONNECTION_TOKEN, githubToken: FAKE_GITHUB_TOKEN, pingEveryMs: 25 });
    const ep = await listen(h.server, {});
    const file = path.join(RAW_DIR, 'traffic-ping.jsonl');
    const recorder = trafficRecorder(file);
    const conn = await connectAndInitialize({ endpoint: ep, connectionToken: FAKE_CONNECTION_TOKEN, clientId: 'coteam-poc-selftest', onFrame: recorder.onFrame });
    try {
      for (let i = 0; i < 80 && h.seen.pings.length < 5; i += 1) await sleep(25);
      assert.ok(h.seen.pings.length >= 5, `${h.seen.pings.length} answers`);
      assert.ok(h.seen.pings.every((p) => p.hasResult && p.result === null && p.error === null), JSON.stringify(h.seen.pings.slice(0, 2)));
      assert.ok(conn.serverRequests.ping >= 5);
      assert.deepEqual(conn.serverRequests.other, {});
      const p = recorder.stats.pings;
      assert.ok(p.received >= 5 && p.answeredWithResult >= 5 && p.answeredWithError === 0, JSON.stringify(p));
    } finally {
      await conn.client.shutdown();
      recorder.close();
      h.server.close();
    }
    await sleep(50);
    const lines = readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    const pingLines = lines.filter((l) => l.msg?.method === 'ping' || (l.dir === 'out' && l.sample));
    assert.equal(pingLines.length, 2, 'the first ping and its answer only');
    assert.ok(pingLines.every((l) => l.sample) && pingLines[1].msg.result === null);
  });
  await test('progress lines: a wait longer than the threshold prints a short line about every interval, saying what it waits for and for how long; a short wait prints nothing; slow requests are reported by name', async () => {
    const lines = [];
    const r = reportWait('the fake thing', { afterMs: 30, everyMs: 40, maxMs: 2000, print: (l) => lines.push(l) });
    await sleep(140);
    r.stop();
    const n = lines.length;
    assert.ok(n >= 2 && n <= 4, `${n} lines`);
    assert.match(lines[0], /^ {2}\.\.\. waiting for the fake thing: \d+ s so far \(at most 2 s\)$/);
    await sleep(80);
    assert.equal(lines.length, n, 'nothing after stop');
    const quiet = [];
    assert.equal(await withProgress('a short wait', sleep(10).then(() => 7), { afterMs: 60, print: (l) => quiet.push(l) }), 7);
    await sleep(80);
    assert.deepEqual(quiet, []);
    const slow = [];
    const fakeClient = { request: (method) => sleep(90).then(() => method) };
    reportSlowRequests(fakeClient, { afterMs: 30, everyMs: 1000, print: (l) => slow.push(l) });
    assert.equal(await fakeClient.request('createSession', { channel: 'copilotcli:/x' }), 'createSession');
    assert.equal(slow.length, 1);
    assert.match(slow[0], /waiting for the host's answer to createSession \(copilotcli:\/x\)/);
  });
  await test('hosts-unchanged: entry files compared by name id, size and content hash; another host\'s PID turning alive is an observation, not a failure (run P0-8\'s own evidence passes); a changed, added or removed entry file that is not ours fails; ours is left out', () => {
    const userData = path.join(RAW_DIR, 'registry-test');
    const dir = path.join(userData, 'agent-host', 'local-endpoint', 'entries');
    mkdirSync(dir, { recursive: true });
    const entry = (pid, extra = {}) => JSON.stringify({ schemaVersion: 2, type: 'editor', pid, instanceId: `inst-${pid}-${randomBytes(4).toString('hex')}`, protocolVersion: '1.1.0', connectionToken: randomBytes(24).toString('base64url'), endpoint: { type: 'socket', path: `\\\\.\\pipe\\x-${pid}` }, ...extra });
    writeFileSync(path.join(dir, 'aaaa.json'), entry(process.pid));
    writeFileSync(path.join(dir, 'bbbb.json'), entry(999_999));
    const secrets = [];
    const before = listEndpointEntries(userData, (v) => secrets.push(v));
    assert.ok(before.entries.every((e) => /^[0-9a-f]{16}$/.test(e.file.id) && /^[0-9a-f]{16}$/.test(e.file.sha256) && e.file.bytes > 0));
    const text = JSON.stringify(before);
    assert.ok(!text.includes('aaaa') && !text.includes('bbbb') && secrets.every((v) => !text.includes(v)), 'no file name, token, instance id or pipe path in the listing');
    // Liveness alone (a reloaded window, a reused PID): unchanged, with an observation.
    const flipped = before.entries.map((e) => ({ ...e, pidAlive: !e.pidAlive }));
    const live = compareRegistryEntries(before.entries, flipped);
    assert.deepEqual([live.unchanged, live.liveness.length], [true, 2]);
    assert.match(describeRegistryComparison(live), /^entry files of other hosts unchanged .*; observation: PID \d+ \(editor\)/);
    // Content changed, added, removed: each fails.
    writeFileSync(path.join(dir, 'bbbb.json'), entry(999_999, { protocolVersion: '1.2.0' }));
    assert.deepEqual(compareRegistryEntries(before.entries, listEndpointEntries(userData).entries).changed.length, 1);
    writeFileSync(path.join(dir, 'cccc.json'), entry(888_888));
    rmSync(path.join(dir, 'aaaa.json'));
    const c = compareRegistryEntries(before.entries, listEndpointEntries(userData).entries);
    assert.deepEqual([c.unchanged, c.added.length, c.removed.length, c.changed.length], [false, 1, 1, 1]);
    assert.match(describeRegistryComparison(c), /^another entry file changed: added 1, removed 1, changed 1/);
    // An entry of ours (a PID of our host tree, not listed before) is left out.
    const mid = listEndpointEntries(userData);
    writeFileSync(path.join(dir, 'dddd.json'), entry(777_777));
    const ours = compareRegistryEntries(mid.entries, listEndpointEntries(userData).entries, { ourPids: [777_777] });
    assert.deepEqual([ours.unchanged, ours.ours.length], [true, 1]);
    rmSync(userData, { recursive: true, force: true });
    // Run P0-8's own evidence (listings without file ids): one PID went from dead to alive; unchanged now.
    const p08 = path.join(EVIDENCE_DIR, 'safety', '20261129T193715Z-P0-8');
    if (existsSync(path.join(p08, 'hosts-after.json'))) {
      const b = JSON.parse(readFileSync(path.join(p08, 'hosts-before.json'), 'utf8'));
      const a = JSON.parse(readFileSync(path.join(p08, 'hosts-after.json'), 'utf8'));
      const r = compareRegistryEntries(b.entries, a.entries);
      assert.deepEqual([r.unchanged, r.liveness.map((l) => [l.before, l.after])], [true, [[false, true]]], JSON.stringify(r));
    }
  });

  await test('traffic recorded redacted: no connection or GitHub token, authenticate token replaced', () => {
    const tcp = readFileSync(path.join(RAW_DIR, 'traffic-tcp.jsonl'), 'utf8');
    assert.ok(tcp.includes('"method":"authenticate"'));
    assert.ok(tcp.includes('"token":"[REDACTED]"'));
    assert.ok(!tcp.includes(FAKE_GITHUB_TOKEN) && !tcp.includes(FAKE_CONNECTION_TOKEN));
    assert.ok(readFileSync(path.join(RAW_DIR, 'traffic-pipe.jsonl'), 'utf8').includes('chat/toolCallConfirmed'));
  });

  console.log('5 dry runs (child_process, net and WebSocket blocked in the child)');
  const before = countRunDirs();
  await test('p0-step6.mjs --dry-run prints the exact command and spawns nothing', () => {
    const r = runSandboxed('p0-step6.mjs', ['--dry-run'], PERSONAL_LOCALAPPDATA());
    assert.equal(r.status, 0, r.stderr);
    const spawnLine = r.stdout.split(/\r?\n/).find((l) => /code-tunnel\.exe"? agent host --new-instance/.test(l));
    assert.ok(spawnLine, 'spawn line printed');
    for (const f of ['--foreground', '--connection-token-file', '--user-data-dir', '--server-data-dir', '--cli-data-dir', '--idle-timeout 1800']) assert.ok(spawnLine.includes(f), f);
    assert.ok(/staged, not installed 1\.148\.0 \(help text only\): required flags all present, each described as expected; Usage new_code-tunnel\.exe/.test(r.stdout), 'offline comparison with the staged help printed');
    for (const f of HOST_CLI.never) assert.ok(!new RegExp(`\\s${f}(\\s|$)`).test(spawnLine), f);
    assert.ok(r.stdout.includes('COPILOT_HOME='));
    assert.ok(!r.stdout.includes('VSCODE_AGENT_FOLDER='), 'VSCODE_AGENT_FOLDER not set by default');
    assert.ok(/VSCODE_AGENT_FOLDER not set \(undocumented/.test(r.stdout));
    assert.ok(r.stdout.includes('[REDACTED]'));
    assert.ok(!/attempted in a dry run/.test(r.stdout + r.stderr));
    const opted = runSandboxed('p0-step6.mjs', ['--dry-run', '--owner-allows-vscode-agent-folder'], PERSONAL_LOCALAPPDATA());
    assert.equal(opted.status, 0, opted.stderr);
    assert.ok(opted.stdout.includes('VSCODE_AGENT_FOLDER=') && /VSCODE_AGENT_FOLDER set \(--owner-allows-vscode-agent-folder given/.test(opted.stdout));
  });
  await test('p0-step8.mjs --dry-run prints C1 to C4 and the account guard with the token redacted, never a login, and spawns nothing', () => {
    const r = runSandboxed('p0-step8.mjs', ['--dry-run', '--expected-login', FAKE_LOGIN], PERSONAL_LOCALAPPDATA());
    assert.equal(r.status, 0, r.stderr);
    assert.ok(r.stdout.includes("token: [REDACTED]"));
    assert.ok(r.stdout.includes('$PSVersionTable.PSVersion'));
    assert.ok(r.stdout.includes('effectiveApprovalMode must be manual, or a value the host\'s schema labels "Manual ..."'));
    assert.ok(/copilotcli:\/<uuid>, ahp-session:\/<uuid>, copilot:\/<uuid>/.test(r.stdout), 'the address forms in their order');
    assert.ok(/copilotcli:\/<uuid> is the form 1\.148\.0 accepted, run 20261129T193715Z-P0-8/.test(r.stdout), 'the verified form named');
    assert.ok(/wait at most 5 s \(--ready-grace\) for session\/ready or session\/creationFailed/.test(r.stdout) && /-> provisional \(check -c2-session-provisional\)/.test(r.stdout), 'the provisional start described');
    assert.ok(/no session that is not ours and was not listed before \(ours may be absent while provisional, or present\); any such session -> stop, no turn/.test(r.stdout), 'the pre-turn guard described');
    assert.ok(/session\/ready expected during the turn; its time after chat\/turnStarted is recorded/.test(r.stdout) && /exactly one session added since before createSession, and it is ours/.test(r.stdout), 'the ready check and the listing after the turn described');
    assert.ok(/Throughout: a wait longer than 10 s .* about every 15 s; the host's ping requests get a null result/.test(r.stdout), 'progress lines and pings described');
    const grace = runSandboxed('p0-step8.mjs', ['--dry-run', '--expected-login', FAKE_LOGIN, '--ready-grace', '2'], PERSONAL_LOCALAPPDATA());
    assert.ok(/wait at most 2 s \(--ready-grace\)/.test(grace.stdout), grace.stdout + grace.stderr);
    assert.ok(r.stdout.includes('request.json') && /--extensionDevelopmentPath=/.test(r.stdout), 'the rendezvous file and the helper window');
    assert.ok(/Run guard: uncaught exception, unhandled rejection, SIGINT, SIGTERM, SIGBREAK/.test(r.stdout));
    const noHelper = runSandboxed('p0-step8.mjs', ['--dry-run', '--expected-login', FAKE_LOGIN, '--no-open-helper'], PERSONAL_LOCALAPPDATA());
    assert.ok(/nothing is opened \(--no-open-helper\)/.test(noHelper.stdout), noHelper.stdout);
    assert.ok(/account guard: expected personal login given \(command line \(--expected-login\); value not shown\)/.test(r.stdout));
    assert.ok(/'github' provider \(never 'github-enterprise'\) for the expected personal account directly/.test(r.stdout) && /exit 4/.test(r.stdout));
    assert.ok(!(r.stdout + r.stderr).toLowerCase().includes(FAKE_LOGIN), 'the dry run never prints the login');
    assert.ok(!/attempted in a dry run/.test(r.stdout + r.stderr));
    const none = runSandboxed('p0-step8.mjs', ['--dry-run'], PERSONAL_LOCALAPPDATA());
    assert.equal(none.status, 0, none.stderr);
    assert.ok(/NO usable expected login .* stops with exit 5/.test(none.stdout), none.stdout);
  });
  await test('p0-step8.mjs on the personal computer without an expected login refuses with exit 5 before anything starts; --account enterprise there refuses with exit 2 (one machine, one account; steps 6 and 8)', () => {
    const r = runSandboxed('p0-step8.mjs', [], PERSONAL_LOCALAPPDATA());
    assert.equal(r.status, ACCOUNT_GUARD_EXIT.noExpectation, r.stdout + r.stderr);
    assert.ok(/refused by the account guard; nothing was started/.test(r.stderr));
    assert.ok(!/attempted in a dry run/.test(r.stdout + r.stderr), 'nothing spawned or connected');
    for (const [s, extra] of [['p0-step6.mjs', ['--owner-present']], ['p0-step8.mjs', ['--expected-login', FAKE_LOGIN]]]) {
      const e = runSandboxed(s, ['--account', 'enterprise', ...extra], PERSONAL_LOCALAPPDATA());
      assert.equal(e.status, 2, `${s}: ${e.stdout}${e.stderr}`);
      assert.match(e.stderr, /this computer is set up for the personal \(individual\) account, so --account enterprise is refused here/, s);
    }
  });
  await test('p0-file-change.mjs --dry-run describes the whole flow (ledger gate, gates, restore on every path, the prompt with the exact line, the edit policy, the checks after the turn, the restore) and spawns nothing; without an expected login it refuses with exit 5', () => {
    const r = runSandboxed('p0-file-change.mjs', ['--dry-run', '--expected-login', FAKE_LOGIN], PERSONAL_LOCALAPPDATA());
    assert.equal(r.status, 0, r.stderr);
    for (const re of [/^P0 file change dry run/m, /Credit ledger, before anything \(exit 6 if refused\): allowed: ledger \d+\.\d\d of 600 credits spent/, /README\.md is a tracked file of the demo repository/, /^Restore \(installed before the host starts; on the normal end, in the run guard's cleanup and at process exit/m,
      /never git clean, never a reset, never another path/, new RegExp(`The line is: ${FILE_CHANGE_LINE.replace(/\./g, '\\.')}`), /Do not run any shell or terminal command/, /C4 \(makeFileEditPolicy\): approve .* name exactly one path: .*README\.md; at most once; never allow-session-rules: or allow-always-rules:/,
      /recorded in full, redacted .* never approved/, /this turn's changeset and the uncommitted changeset/, /check -edit-outcome: native edit tool pass, shell command fail, not at all fail/, /restore README\.md \(git checkout -- README\.md, nothing broader; check -demo-restored\)/, /-account-plan-after-turn/, /^Exit codes: .*6 the credit ledger/m]) assert.match(r.stdout, re);
    assert.ok(!(r.stdout + r.stderr).toLowerCase().includes(FAKE_LOGIN), 'the dry run never prints the login');
    assert.ok(!/attempted in a dry run/.test(r.stdout + r.stderr));
    const none = runSandboxed('p0-file-change.mjs', [], PERSONAL_LOCALAPPDATA());
    assert.equal(none.status, ACCOUNT_GUARD_EXIT.noExpectation, none.stdout + none.stderr);
    assert.ok(!/attempted in a dry run/.test(none.stdout + none.stderr));
  });
  await test(`the credit ledger refuses before anything starts: --credit-ceiling below what the ledger holds exits ${LEDGER_EXIT} for both signed-in scripts, nothing spawned; a ceiling above ${POC_CREDIT_CEILING} is refused as an argument (exit 2)`, () => {
    for (const s of ['p0-step8.mjs', 'p0-file-change.mjs']) {
      const r = runSandboxed(s, ['--expected-login', FAKE_LOGIN, '--credit-ceiling', '5'], PERSONAL_LOCALAPPDATA());
      assert.equal(r.status, LEDGER_EXIT, `${s}: ${r.stdout}${r.stderr}`);
      assert.match(r.stderr, /refused by the credit ledger; nothing was started/);
      assert.match(r.stderr, /would exceed the ceiling of 5 credits/);
      assert.ok(!/attempted in a dry run/.test(r.stdout + r.stderr), `${s}: nothing spawned or connected`);
      const high = runSandboxed(s, ['--expected-login', FAKE_LOGIN, '--credit-ceiling', '601'], PERSONAL_LOCALAPPDATA());
      assert.equal(high.status, 2, high.stdout + high.stderr);
      assert.match(high.stderr, /can only lower the ceiling/);
    }
  });
  await test('--plan of all three step scripts spawns nothing', () => {
    for (const s of ['p0-step6.mjs', 'p0-step8.mjs', 'p0-file-change.mjs']) {
      const r = runSandboxed(s, ['--plan']);
      assert.equal(r.status, 0, `${s}: ${r.stderr}`);
      assert.ok(/Turn budget/.test(r.stdout));
    }
  });
  await test('p0-step6.mjs without --owner-present refuses (exit 2) before running anything', () => {
    const r = runSandboxed('p0-step6.mjs', [], PERSONAL_LOCALAPPDATA());
    assert.equal(r.status, 2, r.stdout + r.stderr);
    assert.ok(/--owner-present is required/.test(r.stderr));
    assert.ok(!/attempted in a dry run/.test(r.stdout + r.stderr));
  });
  await test('positive control: the sandbox really blocks spawning (step 8 with an expected login and without --dry-run fails at its first code --version)', () => {
    const r = runSandboxed('p0-step8.mjs', ['--expected-login', FAKE_LOGIN], PERSONAL_LOCALAPPDATA());
    assert.notEqual(r.status, 0);
    assert.ok(/child_process\.spawnSync attempted in a dry run/.test(r.stderr), r.stderr);
  });
  await test('no run folder was created by the dry runs or the refusal', () => {
    assert.equal(countRunDirs(), before);
  });

  console.log('5b a stand-in host process (plain Node, not an agent host): spawn, readiness, terms, stop by PID');
  const fakeScript = path.join(RAW_DIR, 'fake-host.cjs');
  writeFileSync(fakeScript, [
    "const fs = require('fs'); const path = require('path');",
    'const args = process.argv.slice(2);',
    'const get = (f) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : null; };',
    "process.stdin.on('data', () => console.log('STDIN-RECEIVED'));",
    "if (process.env.FAKE_HOST_MODE === 'terms') { console.log('Starting fake host'); console.log('Do you accept the license terms of the fake host? [y/N]'); }",
    "if (process.env.FAKE_HOST_MODE === 'ready') {",
    "  const token = fs.readFileSync(get('--connection-token-file'), 'utf8');",
    "  const dir = path.join(get('--user-data-dir'), 'agent-host', 'local-endpoint', 'entries');",
    '  fs.mkdirSync(dir, { recursive: true });',
    "  fs.writeFileSync(path.join(dir, 'fake.json'), JSON.stringify({ schemaVersion: 2, type: 'standalone', pid: process.pid, instanceId: 'fake-instance', protocolVersion: '1.1.0', connectionToken: token, endpoint: { type: 'tcp', host: '127.0.0.1', port: 1 } }));",
    "  console.log('fake host listening');",
    '}',
    'setInterval(() => {}, 1000);',
  ].join('\n'));
  const fakePaths = (name) => {
    const root = path.join(RAW_DIR, name);
    return { account: 'selftest', root, userDataDir: path.join(root, 'user-data'), serverDataDir: path.join(root, 'server-data'), copilotHome: path.join(root, 'copilot-home'), cliDataDir: path.join(root, 'cli-data'), agentFolder: path.join(root, 'agent-folder'), tokenFile: path.join(root, 'connection-token') };
  };
  const fakeCmd = (paths, mode) => {
    const cmd = buildHostCommand({ tunnelExe: 'unused' }, paths);
    return { ...cmd, file: process.execPath, args: [fakeScript, ...cmd.args], envSet: { ...cmd.envSet, FAKE_HOST_MODE: mode } };
  };
  const extraTokens = [];
  await test('terms shown: readiness reports them, nothing is written to stdin, the host is stopped by PID, token file deleted', async () => {
    const paths = fakePaths('terms');
    prepareHostDirs(paths);
    const { token } = writeConnectionToken(paths);
    extraTokens.push(token);
    const host = startHost(fakeCmd(paths, 'terms'));
    const ready = await waitForReady(host, { paths, defaultUserDataDir: path.join(RAW_DIR, 'no-default'), token, timeoutMs: 15_000 });
    assert.equal(ready.status, 'prompt');
    assert.equal(ready.prompt.kind, 'terms');
    const stop = await stopHost(host, { paths });
    assert.ok(stop.treeBefore.some((p) => p.pid === host.pid), 'tree recorded before the kill');
    assert.equal(stop.stillAlive.length, 0);
    assert.equal(stop.tokenFileDeleted, true);
    assert.ok(host.exitInfo, 'process exited');
    assert.ok(!host.lines.some((l) => l.text.includes('STDIN-RECEIVED')), 'nothing was written to stdin');
  });
  await test('registry entry: matched by the token from the token file, PID is the spawned process; stopped by PID', async () => {
    const paths = fakePaths('ready');
    prepareHostDirs(paths);
    const { token } = writeConnectionToken(paths);
    extraTokens.push(token);
    const host = startHost(fakeCmd(paths, 'ready'));
    const ready = await waitForReady(host, { paths, defaultUserDataDir: path.join(RAW_DIR, 'no-default'), token, timeoutMs: 15_000 });
    assert.equal(ready.status, 'ready', JSON.stringify(ready.searched ?? ready.prompt ?? ready.exitInfo));
    assert.equal(ready.entry.public.where, 'host user-data');
    assert.equal(ready.entry.public.pidIsSpawned, true);
    assert.equal(ready.entry.public.tokenMatched, true);
    assert.equal(JSON.stringify(ready.entry.public).includes(token), false, 'public entry fields hold no token');
    const assessed = assessEndpoint(ready.entry.public, { treePids: [host.pid] });
    assert.deepEqual([assessed.registryIsolated[0], assessed.transport[0], assessed.foreground[0]], [true, true, true]);
    const wrong = findEndpointEntry({ paths, defaultUserDataDir: path.join(RAW_DIR, 'no-default'), token: 'another-token', pids: [host.pid] });
    assert.equal(wrong.endpoint, null, 'an entry with another token is not ours');
    const stop = await stopHost(host, { paths, entryPid: ready.entry.public.pid });
    assert.equal(stop.stillAlive.length, 0);
    assert.equal(stop.tokenFileDeleted, true);
    rmSync(path.join(paths.userDataDir, 'agent-host'), { recursive: true, force: true });
  });

  console.log('5c cleanup on every failure path (child runs with the run guard; stand-in host processes, not agent hosts)');
  const STANDIN = path.join(POC_DIR, 'selftest', 'standin-host.cjs');
  const pidsIn = (dir) => (existsSync(dir) ? readdirSync(dir).map((f) => ({ role: f.split('-')[0], pid: Number(f.split('-')[1]) })) : []);
  const waitFor = async (fn, ms = 15_000) => {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      if (fn()) return true;
      await new Promise((r) => setTimeout(r, 100));
    }
    return false;
  };
  /** A stand-in host tree started directly (no runner), in host folder `root`. */
  const startStandIn = async (root) => {
    const paths = { ...fakePaths(path.relative(RAW_DIR, root)), root };
    Object.assign(paths, { userDataDir: path.join(root, 'user-data'), serverDataDir: path.join(root, 'server-data'), copilotHome: path.join(root, 'copilot-home'), cliDataDir: path.join(root, 'cli-data'), tokenFile: path.join(root, 'connection-token') });
    prepareHostDirs(paths);
    const { token } = writeConnectionToken(paths);
    extraTokens.push(token);
    const cmd = buildHostCommand({ tunnelExe: 'unused' }, paths);
    const pids = path.join(root, 'pids');
    const host = startHost({ ...cmd, file: process.execPath, args: [STANDIN, ...cmd.args], envSet: { ...cmd.envSet, STANDIN_PIDS: pids, STANDIN_HOST_FOLDER: root } });
    assert.ok(await waitFor(() => pidsIn(pids).some((p) => p.role === 'runtime')), 'stand-in tree up');
    return { host, paths, pids };
  };
  await test('leftover host: processes whose executable or command line points into our own host folder are found and ended by PID before a start, the leftover token file deleted; a host in a sibling folder is not touched', async () => {
    const mine = await startStandIn(path.join(RAW_DIR, 'leftover', 'hosts', 'individual'));
    const other = await startStandIn(path.join(RAW_DIR, 'leftover', 'hosts', 'individual2'));
    try {
      const found = processesUnder(mine.paths.root);
      assert.deepEqual(found.map((p) => p.pid).sort(), pidsIn(mine.pids).map((p) => p.pid).sort(), 'supervisor, server and runtime, nothing else');
      assert.ok(!found.some((p) => p.pid === process.pid), 'never this process');
      const r = endLeftoverHosts({ root: mine.paths.root, tokenFile: mine.paths.tokenFile });
      assert.equal(r.found.length, 3);
      assert.deepEqual([r.stillAlive, r.leftInFolder, r.tokenFileFound, r.tokenFileDeleted], [[], [], true, true]);
      assert.ok(pidsIn(mine.pids).every((p) => !pidAlive(p.pid)), 'all three ended');
      assert.ok(pidsIn(other.pids).every((p) => pidAlive(p.pid)), 'the sibling folder\'s host still runs');
      assert.equal(existsSync(other.paths.tokenFile), true);
    } finally {
      endLeftoverHosts({ root: other.paths.root, tokenFile: other.paths.tokenFile });
      endLeftoverHosts({ root: mine.paths.root, tokenFile: mine.paths.tokenFile });
      for (const t of [mine, other]) rmSync(path.join(t.paths.userDataDir, 'agent-host'), { recursive: true, force: true });
    }
    assert.ok(pidsIn(other.pids).every((p) => !pidAlive(p.pid)));
  });
  await test('tree tracker: a supervisor that exits while its children live; its children are still recorded by PID and ended, and a PID is an identity (PID plus creation time)', async () => {
    const t = await startStandIn(path.join(RAW_DIR, 'tracker', 'host'));
    try {
      const tracker = createTreeTracker({ root: t.paths.root });
      tracker.refresh({ rootPids: [t.host.pid], folder: false });
      const tracked = tracker.list().map((p) => p.pid);
      assert.ok(pidsIn(t.pids).every((p) => tracked.includes(p.pid)), 'supervisor, server and runtime recorded by parent PID (a conhost.exe may be recorded too)');
      process.kill(t.host.pid);
      await t.host.exited;
      const stop = await stopHost(t.host, { paths: t.paths, tracker });
      assert.equal(stop.alreadyExited, true);
      assert.ok(stop.taskkillSkipped);
      const ended = stop.killedByPid.map((k) => k.pid);
      assert.ok(pidsIn(t.pids).filter((p) => p.role !== 'supervisor').every((p) => ended.includes(p.pid)), 'the children ended by PID');
      assert.deepEqual([stop.stillAlive, stop.leftInFolder, stop.tokenFileDeleted], [[], [], true]);
      assert.ok(pidsIn(t.pids).every((p) => !pidAlive(p.pid)));
    } finally {
      endLeftoverHosts({ root: t.paths.root });
      rmSync(path.join(t.paths.userDataDir, 'agent-host'), { recursive: true, force: true });
    }
    const fake = createTreeTracker();
    fake.tracked.set(process.pid, { pid: process.pid, ppid: 0, name: 'node.exe', created: '1', via: 'test' });
    assert.deepEqual(fake.alive(), [], 'same PID, another creation time: not ours');
  });
  const runChild = (mode) => {
    const root = path.join(RAW_DIR, `child-${mode}`);
    mkdirSync(root, { recursive: true });
    const r = spawnSync(process.execPath, [path.join(POC_DIR, 'selftest', 'cleanup-child.mjs')], { encoding: 'utf8', windowsHide: true, timeout: 180_000, env: { ...process.env, TERM_PROGRAM: '', COTEAM_SELFTEST_ROOT: root, COTEAM_SELFTEST_MODE: mode } });
    const runs = existsSync(path.join(root, 'evidence', 'preflight')) ? readdirSync(path.join(root, 'evidence', 'preflight')) : [];
    const dir = runs.length === 1 ? path.join(root, 'evidence', 'preflight', runs[0]) : null;
    const read = (f) => (dir && existsSync(path.join(dir, f)) ? JSON.parse(readFileSync(path.join(dir, f), 'utf8')) : null);
    return { r, root, pids: pidsIn(path.join(root, 'pids')), checks: read('checks.json'), run: read('run.json'), cleanup: read('cleanup.json'), c1: read('c1-host.json'), tokenFile: path.join(root, 'host', 'connection-token') };
  };
  const assertCleaned = (c, what) => {
    assert.notEqual(c.r.status, 0, `${what}: exit code ${c.r.status}\n${c.r.stdout}\n${c.r.stderr}`);
    assert.equal(c.r.signal, null, `${what}: not killed by the test's timeout`);
    assert.ok(c.pids.length >= 3, `${what}: the stand-in tree ran (${c.pids.length} processes)`);
    assert.deepEqual(c.pids.filter((p) => pidAlive(p.pid)), [], `${what}: no stand-in process alive`);
    assert.equal(existsSync(c.tokenFile), false, `${what}: token file gone`);
    assert.ok(c.checks && c.run, `${what}: checks.json and run.json written`);
    assert.ok(c.checks.some((k) => k.result === 'fail'), `${what}: a failed check recorded`);
    assert.equal(c.run.result, 'fail');
    const stopped = c.checks.find((k) => k.id === 'P0-ST-c1-host-stopped');
    assert.equal(stopped?.result, 'pass', `${what}: ${stopped?.observed}`);
    assert.ok(!c.r.stdout.includes('gho_') && !c.r.stderr.includes('gho_'), `${what}: no token printed`);
  };
  await test('cleanup: createSession rejected (every address form) -> a failed check, the host tree ended by PID, token file gone, non-zero exit, evidence written', () => {
    const c = runChild('create-error');
    assertCleaned(c, 'create-error');
    const addr = c.checks.find((k) => k.id === 'P0-ST-c2-session-address');
    assert.equal(addr?.result, 'fail');
    assert.match(addr.observed, /<provider>:\/<uuid>: -32001; ahp-session:\/<uuid>: -32001; copilot:\/<uuid>: -32001/);
  });
  await test('cleanup: an exception thrown after sign-in and a rejection nothing handles -> the run guard cleans up (cleanup.json with the error\'s first line), exit non-zero', () => {
    for (const [mode, kind, message] of [['throw-after-auth', 'uncaught exception', 'selftest: thrown after sign-in'], ['reject-after-auth', 'unhandled rejection', 'selftest: rejected after sign-in, unhandled']]) {
      const c = runChild(mode);
      assertCleaned(c, mode);
      assert.equal(c.r.status, 1, mode);
      assert.deepEqual([c.cleanup?.reason, c.cleanup?.error], [kind, message], `${mode}: ${JSON.stringify(c.cleanup)}`);
      assert.equal(c.checks.find((k) => k.id === 'P0-ST-S-runner-end')?.result, 'fail');
      assert.ok(c.cleanup.stop?.recorded?.length >= 3, `${mode}: what was stopped is recorded`);
      assert.deepEqual(c.cleanup.stop.stillAlive, []);
    }
  });
  await test('cleanup: the supervisor exits while its children live -> taskkill /T on its PID is skipped, the children are ended by their recorded PIDs', () => {
    const c = runChild('supervisor-exits');
    assertCleaned(c, 'supervisor-exits');
    assert.match(c.r.stdout, /stand-in supervisor exited/);
    assert.equal(c.c1.stop.alreadyExited, true);
    assert.ok(c.c1.stop.taskkillSkipped);
    const children = c.pids.filter((p) => p.role !== 'supervisor').map((p) => p.pid).sort();
    assert.deepEqual(c.c1.stop.killedByPid.map((k) => k.pid).sort(), children);
    assert.deepEqual(c.c1.treeRefreshes.map((t) => t.reason), ['spawned', 'ready', 'before sign-in']);
  });
  await test('cleanup: a crash while the bridge request file exists -> the file is gone', () => {
    const c = runChild('bridge-crash');
    assertCleaned(c, 'bridge-crash');
    assert.equal(existsSync(path.join(c.root, 'bridge', 'request.json')), false);
    assert.equal(c.cleanup?.reason, 'uncaught exception');
    assert.ok(c.cleanup.secretsDropped >= 1);
  });
  const seenBy = (c) => (existsSync(path.join(c.root, 'fake-seen.json')) ? JSON.parse(readFileSync(path.join(c.root, 'fake-seen.json'), 'utf8')) : null);
  await test('cleanup: session/creationFailed -> the run stops before any turn (failed check), the session is disposed, the host tree ended by PID, token file gone, non-zero exit', () => {
    const c = runChild('creation-failed');
    assertCleaned(c, 'creation-failed');
    const start = c.checks.find((k) => k.id === 'P0-ST-c2-session-provisional');
    assert.deepEqual([start?.result, /^creation failed: .*selftest: session creation failed/.test(start?.observed ?? '')], ['fail', true], start?.observed);
    assert.match(c.checks.find((k) => k.id === 'P0-ST-step')?.observed ?? '', /session creation failed .*no turn is sent/);
    const seen = seenBy(c);
    assert.ok(seen, 'fake-seen.json written');
    assert.deepEqual(seen.turnsStarted, [], 'no turn was sent');
    assert.equal(seen.disposed.length, 1, 'the session was disposed');
    assert.equal(c.checks.some((k) => k.id === 'P0-ST-c3-turn-complete'), false);
  });
  await test('cleanup: a provisional session that never becomes ready and a turn that never ends -> the turn is cancelled at its timeout, the ready check fails, the session is disposed, the host tree ended by PID, token file gone, non-zero exit', () => {
    const c = runChild('never-ready');
    assertCleaned(c, 'never-ready');
    const ready = c.checks.find((k) => k.id === 'P0-ST-c2-session-ready');
    assert.equal(ready?.result, 'fail');
    assert.match(ready.observed, /^no session\/ready by the end of the turn \(lifecycle creating; turn ended timeout, cancel dispatched\)$/);
    assert.equal(c.checks.find((k) => k.id === 'P0-ST-c3-turn-complete')?.result, 'fail');
    assert.equal(c.checks.find((k) => k.id === 'P0-ST-c2-session-provisional')?.result, 'pass');
    const seen = seenBy(c);
    assert.ok(seen, 'fake-seen.json written');
    assert.equal(seen.turnsStarted.length, 1);
    assert.deepEqual(seen.turnsCancelled, seen.turnsStarted, 'chat/turnCancelled for that turn');
    assert.equal(seen.disposed.length, 1, 'the session was disposed');
    assert.deepEqual(seen.readySent, []);
  });
  await test('cleanup: the run dies after the file change (an uncaught exception) -> the run guard\'s cleanup restores README.md of the temporary repository with git checkout -- README.md only, leaves the other changed file alone and reports it, ends the host tree, non-zero exit', () => {
    const c = runChild('file-change-crash');
    assertCleaned(c, 'file-change-crash');
    assert.equal(c.cleanup?.reason, 'uncaught exception');
    const restore = existsSync(path.join(c.root, 'restore.json')) ? JSON.parse(readFileSync(path.join(c.root, 'restore.json'), 'utf8')) : null;
    assert.ok(restore, 'restore.json written by the cleanup');
    assert.deepEqual([restore.reason, restore.targetClean, restore.commands.map((x) => x.command)], ['cleanup', true, ['git checkout -- README.md']]);
    assert.deepEqual(restore.othersLeftAlone.map((e) => e.path), ['src/a.js']);
    assert.equal(c.checks.find((k) => k.id === 'P0-ST-demo-restored')?.result, 'pass');
    const repo = path.join(c.root, 'repo');
    assert.ok(!readFileSync(path.join(repo, 'README.md'), 'utf8').includes(FILE_CHANGE_LINE), 'the line is gone');
    assert.ok(readFileSync(path.join(repo, 'src', 'a.js'), 'utf8').includes('changed by the selftest'), 'the other change is left alone');
    const seen = seenBy(c);
    assert.deepEqual(seen?.edits?.map((e) => e.how), ['auto'], 'the fake host made the edit');
    assert.equal(seen.disposed.length, 1, 'the session was disposed');
  });

  console.log('7 one machine, one account; the enterprise binding (2026-11-29)');
  /** A machine-local folder under the raw folder with the given files under co-team\poc\ (machine.json from `account`). */
  const machineDir = (name, account, files = {}) => {
    const d = path.join(RAW_DIR, 'machine-units', name);
    const p = path.join(d, 'co-team', 'poc');
    mkdirSync(path.join(p, 'enterprise'), { recursive: true });
    if (account) writeFileSync(path.join(p, 'machine.json'), JSON.stringify(bindingLib.machineRecord(account)));
    for (const [rel, text] of Object.entries(files)) writeFileSync(path.join(p, rel), text);
    return d;
  };
  const workExpected = (kind = 'github.com', login = WORK_LOGIN) => ({ ok: true, login, source: 'enterprise binding file', reasons: [], binding: 'enterprise', accountKind: kind });
  const workConfirmed = () => {
    const exp = workExpected();
    return confirmAccount({ expected: exp, check: checkBridgeAccount({ expected: exp, delivered: { provider: 'github', accountLabel: WORK_LOGIN } }), keyFile: KEY_FILE });
  };
  await test('one machine, one account: machine.json names the account and is the default for --account; --account must equal it; no machine.json but the personal expected-login file = the personal computer (unchanged); neither = not set up, the setup named; an unreadable or wrong machine.json refused', () => {
    const work = machineDir('work', 'enterprise');
    const w = bindingLib.readMachineAccount(work);
    assert.deepEqual([w.ok, w.account, w.source], [true, 'enterprise', 'machine.json']);
    assert.equal(bindingLib.resolveAccount(null, w).account, 'enterprise', 'the default for --account');
    assert.equal(bindingLib.resolveAccount('enterprise', w).ok, true);
    const other = bindingLib.resolveAccount('individual', w);
    assert.equal(other.ok, false);
    assert.match(other.reason, /^this computer is set up for the work \(enterprise\) account, so --account individual is refused here: the personal \(individual\) account runs only on a computer set up for it \(node poc\\tools\\setup-machine\.mjs on that computer\)$/);
    const legacy = machineDir('legacy', null, { 'expected-github-login.txt': '# no login needed for this check\n' });
    const l = bindingLib.readMachineAccount(legacy);
    assert.deepEqual([l.ok, l.account], [true, 'individual'], 'this computer, set up before machine.json existed');
    assert.match(bindingLib.resolveAccount('enterprise', l).reason, /set up for the personal \(individual\) account, so --account enterprise is refused here/);
    const none = bindingLib.readMachineAccount(machineDir('none', null));
    assert.deepEqual([none.ok, none.notSetUp, none.reason], [false, true, 'this computer is not set up: run node poc\\tools\\setup-machine.mjs']);
    const bad = machineDir('bad', null, { 'machine.json': JSON.stringify({ kind: 'coteam-poc-machine', account: 'both' }) });
    assert.match(bindingLib.readMachineAccount(bad).reason, /does not name an account \(individual or enterprise\): run node poc\\tools\\setup-machine\.mjs again$/);
    writeFileSync(path.join(bad, 'co-team', 'poc', 'machine.json'), '{ not json');
    assert.match(bindingLib.readMachineAccount(bad).reason, /is not JSON: run node poc\\tools\\setup-machine\.mjs again$/);
    assert.equal(bindingLib.resolveAccount(null, bindingLib.readMachineAccount(bad)).ok, false, 'never guessed');
  });
  await test('one machine, one account, the scripts: a computer that is not set up refuses steps 6 and 8 and the file change (exit 2, the setup named), --expected-login or not; a personal computer refuses --account enterprise; a work computer runs the enterprise binding without --account, refuses --account individual, --expected-login and step 6; --sign-in-only is step 8\'s only; dry runs say it and exit 0', () => {
    const none = EMPTY_LOCALAPPDATA();
    for (const [s, extra] of [['p0-step6.mjs', ['--owner-present']], ['p0-step8.mjs', []], ['p0-step8.mjs', ['--expected-login', FAKE_LOGIN]], ['p0-file-change.mjs', ['--expected-login', FAKE_LOGIN]]]) {
      const r = runSandboxed(s, extra, none);
      assert.equal(r.status, 2, `${s} ${extra.join(' ')}: ${r.stdout}${r.stderr}`);
      assert.match(r.stderr, /this computer is not set up: run node poc\\tools\\setup-machine\.mjs/, s);
      assert.ok(!/attempted in a dry run/.test(r.stdout + r.stderr), `${s}: nothing spawned`);
    }
    const dry = runSandboxed('p0-step8.mjs', ['--dry-run', '--expected-login', FAKE_LOGIN], none);
    assert.equal(dry.status, 0, dry.stderr);
    assert.match(dry.stdout, /A real run refuses here, before anything starts \(exit 2\): this computer is not set up: run node poc\\tools\\setup-machine\.mjs/);
    const personal = PERSONAL_LOCALAPPDATA();
    const fc = runSandboxed('p0-file-change.mjs', ['--account', 'enterprise'], personal);
    assert.equal(fc.status, 2);
    assert.match(fc.stderr, /set up for the personal \(individual\) account, so --account enterprise is refused here/);
    assert.match(runSandboxed('p0-file-change.mjs', ['--sign-in-only', '--expected-login', FAKE_LOGIN], personal).stderr, /--sign-in-only is a P0 step 8 option: run node poc\\preflight\\p0-step8\.mjs --sign-in-only instead/);
    const work = MACHINE_LOCALAPPDATA('enterprise', 'work');
    const w = runSandboxed('p0-step8.mjs', [], work);
    assert.equal(w.status, 2, w.stdout + w.stderr);
    assert.match(w.stderr, /refused: the enterprise binding is locked; nothing was started/);
    assert.match(w.stderr, /every field is missing: login, accountKind, employerApproval, creditCeiling, privateNames/);
    assert.match(w.stderr, /Fix: run node poc\\tools\\setup-machine\.mjs in your own terminal on this computer/);
    const wi = runSandboxed('p0-step8.mjs', ['--account', 'individual'], work);
    assert.equal(wi.status, 2);
    assert.match(wi.stderr, /set up for the work \(enterprise\) account, so --account individual is refused here/);
    assert.match(runSandboxed('p0-step8.mjs', ['--expected-login', FAKE_LOGIN], work).stderr, /--expected-login is for the personal binding only; leave it out/);
    const w6 = runSandboxed('p0-step6.mjs', ['--owner-present'], work);
    assert.equal(w6.status, 2);
    assert.match(w6.stderr, /step 6 runs only on a computer set up for the personal account; on this work computer the first contact is node poc\\preflight\\p0-step8\.mjs --sign-in-only/);
    const w6dry = runSandboxed('p0-step6.mjs', ['--dry-run'], work);
    assert.deepEqual([w6dry.status, /A real run refuses here, before anything starts \(exit 2\): step 6 runs only/.test(w6dry.stdout)], [0, true], w6dry.stdout);
    for (const r of [w, wi, w6]) assert.ok(!/attempted in a dry run/.test(r.stdout + r.stderr), 'nothing spawned');
  });
  await test('the enterprise binding file: missing (every field listed), unreadable, incomplete, approval not true, ghe.com and enterprise-server ("not built yet"), invalid fields refused, naming fields and never values; empty privateNames and an expectedQuota accepted; the committed example holds placeholders only and stays locked if copied', () => {
    const v = (o) => bindingLib.validateBinding(o);
    assert.equal(v(GOOD_BINDING).ok, true);
    assert.equal(v({ ...GOOD_BINDING, privateNames: [] }).ok, true, 'privateNames may be empty');
    assert.equal(v({ ...GOOD_BINDING, expectedQuota: { entitlementRequests: 1000, isUnlimitedEntitlement: false, overageAllowedWithExhaustedQuota: true } }).ok, true);
    assert.deepEqual(v({}).missing, [...bindingLib.REQUIRED_FIELDS]);
    assert.deepEqual(v({ ...GOOD_BINDING, creditCeiling: undefined }).missing, ['creditCeiling'], 'no default ceiling');
    for (const [patch, field] of [[{ employerApproval: { approved: false, date: '2026-11-29' } }, 'employerApproval.approved'], [{ employerApproval: { approved: 'yes', date: '2026-11-29' } }, 'employerApproval.approved'], [{ employerApproval: { approved: true, date: 'soon' } }, 'employerApproval.date'],
      [{ creditCeiling: 0 }, 'creditCeiling'], [{ creditCeiling: '10' }, 'creditCeiling'], [{ privateNames: PRIVATE_NAME }, 'privateNames'], [{ privateNames: ['x'] }, 'privateNames'], [{ login: 'has space' }, 'login'], [{ accountKind: 'other' }, 'accountKind'],
      [{ expectedQuota: { entitlementRequests: 'many', isUnlimitedEntitlement: false } }, 'expectedQuota.entitlementRequests']]) {
      const r = v({ ...GOOD_BINDING, ...patch });
      assert.equal(r.ok, false, field);
      assert.ok(r.invalid.some((i) => i.field === field), `${field}: ${JSON.stringify(r.invalid)}`);
    }
    for (const kind of ['ghe.com', 'enterprise-server']) {
      const r = v({ ...GOOD_BINDING, accountKind: kind });
      assert.deepEqual([r.ok, r.notBuilt], [false, kind]);
      assert.match(bindingLib.describeProblems(r, 'f').join(' '), new RegExp(`accountKind ${kind.replace('.', '\\.')}: not built yet`));
    }
    const dir = path.join(RAW_DIR, 'binding-units');
    mkdirSync(dir, { recursive: true });
    const f = path.join(dir, 'binding.json');
    const missing = bindingLib.readBindingFile(f);
    assert.deepEqual([missing.ok, missing.exists, missing.missing], [false, false, [...bindingLib.REQUIRED_FIELDS]]);
    writeFileSync(f, '{ not json');
    assert.match(bindingLib.readBindingFile(f).reasons.join(' '), /not JSON/);
    writeFileSync(f, JSON.stringify({ ...GOOD_BINDING, employerApproval: { approved: false, date: '2026-11-29', note: PRIVATE_NAME }, creditCeiling: undefined }));
    const r = bindingLib.readBindingFile(f);
    assert.match(r.reasons.join(' '), /missing: creditCeiling invalid: employerApproval\.approved \(not true\)/);
    assert.ok(!r.reasons.join(' ').includes(WORK_LOGIN) && !r.reasons.join(' ').includes(PRIVATE_NAME), 'reasons name fields, never values');
    rmSync(dir, { recursive: true, force: true });
    const ex = bindingLib.readBindingFile(path.join(POC_DIR, 'enterprise-binding.example.json'));
    assert.equal(ex.ok, false, 'the example stays locked if copied as it is');
    assert.deepEqual(['login', 'creditCeiling', 'employerApproval.date'].filter((x) => !ex.invalid.some((i) => i.field === x)), [], JSON.stringify(ex.invalid));
  });
  await test('the account guard per binding: an Enterprise Managed User login is accepted only for the enterprise binding with accountKind managed-user; the personal binding keeps the github.com shape; the work terminal shows the login masked (two characters and the length) with match or no match; the personal terminal unchanged; reasons name no login', () => {
    const emu = `${WORK_LOGIN}_corp`;
    assert.equal(checkBridgeAccount({ expected: workExpected('managed-user', emu), delivered: { provider: 'github', accountLabel: emu.toUpperCase() } }).ok, true);
    const plain = checkBridgeAccount({ expected: workExpected('github.com', emu), delivered: { provider: 'github', accountLabel: emu } });
    assert.deepEqual([plain.ok, /does not have the shape of the binding's account kind \(github\.com\)/.test(plain.reason)], [false, true]);
    const personal = readExpectedLogin({ cliLogin: FAKE_LOGIN, file: path.join(RAW_DIR, 'guard', 'none.txt') });
    assert.equal(checkBridgeAccount({ expected: personal, delivered: { provider: 'github', accountLabel: `${FAKE_LOGIN}_corp` } }).ok, false, 'the personal binding: github.com logins only');
    assert.equal(bindingLib.validateBinding({ ...GOOD_BINDING, login: emu }).ok, false, 'an EMU login with accountKind github.com');
    assert.equal(bindingLib.validateBinding({ ...GOOD_BINDING, login: emu, accountKind: 'managed-user' }).ok, true);
    assert.equal(bindingLib.validateBinding({ ...GOOD_BINDING, accountKind: 'managed-user' }).ok, false, 'managed-user needs the EMU shape');
    const mismatch = checkBridgeAccount({ expected: workExpected(), delivered: { provider: 'github', accountLabel: FAKE_LOGIN } });
    assert.deepEqual([mismatch.ok, /another account than the expected work login/.test(mismatch.reason)], [false, true]);
    assert.ok(!mismatch.reason.includes(WORK_LOGIN) && !mismatch.reason.includes(FAKE_LOGIN));
    assert.equal(checkBridgeAccount({ expected: workExpected(), delivered: { provider: 'github-enterprise', accountLabel: WORK_LOGIN } }).ok, false, 'github-enterprise refused');
    const ok = checkBridgeAccount({ expected: workExpected(), delivered: { provider: 'github', accountLabel: WORK_LOGIN } });
    const shown = terminalLines({ expected: workExpected(), check: ok }).join('\n');
    assert.ok(!shown.includes(WORK_LOGIN), 'never the full work login on the terminal');
    assert.ok(shown.includes(`${WORK_LOGIN.slice(0, 2)}… (${WORK_LOGIN.length} characters)`), shown);
    assert.match(shown, /-> match: confirmed by owner/);
    const no = terminalLines({ expected: workExpected(), check: mismatch }).join('\n');
    assert.match(no, /-> no match: the token belongs to another account/);
    assert.ok(!no.includes(FAKE_LOGIN) && !no.includes(WORK_LOGIN));
    const pshown = terminalLines({ expected: personal, check: checkBridgeAccount({ expected: personal, delivered: { provider: 'github', accountLabel: FAKE_LOGIN } }) }).join('\n');
    assert.ok(pshown.includes(FAKE_LOGIN) && /Account guard \(the owner's personal GitHub account only; never the job's Enterprise seat\)/.test(pshown), 'the personal terminal is as before');
    assert.equal(workConfirmed().evidence.binding, 'enterprise');
  });
  await test('the token bridge per binding: the expected login from this computer\'s files; an unknown binding and the binding this computer is not set up for refused; the enterprise request names its binding, its dialog names the WORK account with "Send token" only; a personal standing consent never covers an enterprise request', async () => {
    const personal = machineDir('bridge-personal', 'individual', { 'expected-github-login.txt': `${FAKE_LOGIN}\n` });
    const work = machineDir('bridge-work', 'enterprise', { 'enterprise/binding.json': JSON.stringify(GOOD_BINDING) });
    const legacy = machineDir('bridge-legacy', null, { 'expected-github-login.txt': `${FAKE_LOGIN}\n` });
    const none = machineDir('bridge-none', null);
    const pick = (r) => [r.ok, r.login];
    assert.deepEqual(pick(rendezvous.expectedLoginFor('individual', personal)), [true, FAKE_LOGIN]);
    assert.deepEqual(pick(rendezvous.expectedLoginFor(undefined, legacy)), [true, FAKE_LOGIN], 'a request without a binding on the personal computer, as before');
    const w = rendezvous.expectedLoginFor('enterprise', work);
    assert.deepEqual([w.ok, w.login, w.accountKind, w.binding], [true, WORK_LOGIN, 'github.com', 'enterprise']);
    assert.match(rendezvous.expectedLoginFor('enterprise', personal).reason, /set up for the personal \(individual\) account; the bridge sends no token for the enterprise binding here/);
    assert.match(rendezvous.expectedLoginFor('enterprise', legacy).reason, /set up for the personal \(individual\) account/);
    assert.match(rendezvous.expectedLoginFor('individual', work).reason, /set up for the work \(enterprise\) account; the bridge sends no token for the individual binding here/);
    assert.equal(rendezvous.expectedLoginFor('individual', none).ok, false);
    assert.match(rendezvous.expectedLoginFor('enterprise', none).reason, /not set up/);
    assert.match(rendezvous.expectedLoginFor('team', personal).reason, /does not know the binding team/);
    const req = rendezvous.makeRequest({ pipeId: 'a'.repeat(32), nonce: randomBytes(32).toString('base64url'), runId: 'r', scopes: [], ttlMs: 1000, binding: 'enterprise' });
    assert.equal(rendezvous.parseRequest(JSON.stringify(req)).request.binding, 'enterprise');
    assert.equal(rendezvous.parseRequest(JSON.stringify({ ...req, binding: 'team' })).state, 'malformed');
    assert.equal(rendezvous.parseRequest(JSON.stringify({ ...req, binding: undefined })).request.binding, 'individual', 'a request without a binding is personal');
    assert.throws(() => rendezvous.makeRequest({ ...req, binding: 'team', ttlMs: 1000, scopes: [] }), /unknown binding/);
    assert.deepEqual(rendezvous.buttonsFor('enterprise'), [rendezvous.BUTTONS.once]);
    assert.deepEqual(rendezvous.buttonsFor('individual'), [rendezvous.BUTTONS.once, rendezvous.BUTTONS.standing]);
    assert.match(rendezvous.consentText({ accountLabel: 'x', scopes: [], binding: 'enterprise' }), /your WORK account "x" \(binding: enterprise.*This is the work account, not your personal one.*asked for every run/);
    // A personal standing consent for the same label never covers the enterprise binding.
    const consent = rendezvous.createConsentState();
    rendezvous.applyChoice(consent, rendezvous.BUTTONS.standing, { accountLabel: WORK_LOGIN, scopes: ['read:user'] });
    assert.equal(rendezvous.decideSend(consent, { accountLabel: WORK_LOGIN, scopes: ['read:user'] }), 'send');
    assert.equal(rendezvous.decideSend(consent, { accountLabel: WORK_LOGIN, scopes: ['read:user'], binding: 'enterprise' }), 'ask');
    assert.deepEqual(rendezvous.applyChoice(rendezvous.createConsentState(), rendezvous.BUTTONS.standing, { accountLabel: WORK_LOGIN, scopes: [], binding: 'enterprise' }), { send: false, standingChanged: false });
    const file = bridgeFile();
    const l = await startTokenBridgeListener({ scopes: ['read:user'], timeoutMs: 10_000, rendezvous: { file, runId: 'enterprise-run', binding: 'enterprise' } });
    const read = rendezvous.readRequestFile(file);
    assert.equal(read.request.binding, 'enterprise');
    let askedWith = null;
    const sent = await rendezvous.autoSend({ request: read.request, expectedLogin: w, getAccountSession: fakeAccounts([WORK_LOGIN]), ask: async (a) => {
      askedWith = a;
      return rendezvous.BUTTONS.once;
    }, consent, sendTokenOverPipe, allowedScopes: ['read:user'] });
    assert.equal(sent.sent, true, sent.reason);
    assert.equal(sent.askedOwner, true, 'asked although a personal standing consent exists');
    assert.deepEqual([askedWith.binding, askedWith.buttons], ['enterprise', [rendezvous.BUTTONS.once]]);
    assert.equal((await l.token).accountLabel, WORK_LOGIN);
    const mixed = await rendezvous.autoSend({ request: { ...read.request }, expectedLogin: rendezvous.expectedLoginFor('individual', personal), getAccountSession: fakeAccounts([FAKE_LOGIN]), ask: async () => rendezvous.BUTTONS.once, consent, sendTokenOverPipe, allowedScopes: ['read:user'] });
    assert.deepEqual([mixed.sent, /read for the individual binding, not for enterprise/.test(mixed.reason)], [false, true]);
    rmSync(path.join(RAW_DIR, 'machine-units'), { recursive: true, force: true });
  });
  await test('the work login and every private name are registered from the binding file (even an incomplete one) and redacted in plain, hex and base64 forms; the scan (files and single texts) counts any copy, by rule only', () => {
    const host = `git.${PRIVATE_NAME}.internal`;
    const d = machineDir('redact', 'enterprise', { 'enterprise/binding.json': JSON.stringify({ login: WORK_LOGIN, privateNames: [PRIVATE_NAME, host] }) });
    assert.equal(readEnterpriseBinding({ localAppData: d }).ok, false, 'incomplete, still registered');
    const out = redact(`org ${PRIVATE_NAME} at https://${host}/x by ${WORK_LOGIN.toUpperCase()}`);
    for (const leak of [PRIVATE_NAME, host, WORK_LOGIN]) assert.ok(!out.toLowerCase().includes(leak.toLowerCase()), `${leak}: ${out}`);
    assert.ok(out.includes('[private]') && out.includes('[account]'), out);
    const hex = Buffer.from(`file:///x/${PRIVATE_NAME}/y`).toString('hex');
    const b64 = Buffer.from(`a scope naming ${PRIVATE_NAME} and ${WORK_LOGIN}`).toString('base64');
    const enc = redact(`pending-edit-content://${hex}/z and ${b64}`);
    assert.ok(!enc.includes(hex) && !enc.includes(b64), enc);
    assert.equal(scanText(enc).totalHits, 0, JSON.stringify(scanText(enc).hits));
    const leak = scanText(`{"a":"${PRIVATE_NAME}","b":"${hex}"}`);
    assert.ok(leak.counts['known-identifier'] >= 1 && leak.counts['encoded-private'] >= 1, JSON.stringify(leak.counts));
    assert.ok(!JSON.stringify(leak).includes(PRIVATE_NAME), 'hits by rule, never by value');
    rmSync(path.join(RAW_DIR, 'machine-units'), { recursive: true, force: true });
  });
  await test('the private evidence folder: refused when git does not ignore it, when a file under it is tracked, and when git cannot say; passes when ignored and untracked; this repository\'s poc/.gitignore ignores evidence-private/', () => {
    const t = makeTempRepo('private-evidence');
    const dir = path.join(t.repo, 'evidence-private', 'enterprise');
    const notIgnored = checkPrivateEvidenceIgnored({ repoDir: t.repo, dir });
    assert.deepEqual([notIgnored.ok, /git does not ignore the private evidence folder; poc\/\.gitignore must list evidence-private\//.test(notIgnored.reason)], [false, true], notIgnored.reason);
    writeFileSync(path.join(t.repo, '.gitignore'), 'evidence-private/\n');
    assert.equal(checkPrivateEvidenceIgnored({ repoDir: t.repo, dir }).ok, true);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'x.json'), '{}\n');
    t.g('add', '-f', 'evidence-private/enterprise/x.json');
    const tracked = checkPrivateEvidenceIgnored({ repoDir: t.repo, dir });
    assert.deepEqual([tracked.ok, /tracked by git; take them out of the index/.test(tracked.reason)], [false, true], tracked.reason);
    const outside = path.join(os.tmpdir(), `coteam-selftest-${randomBytes(4).toString('hex')}`);
    mkdirSync(path.join(outside, 'evidence-private', 'enterprise'), { recursive: true });
    try {
      if (spawnSync('git', ['-C', outside, 'rev-parse', '--git-dir'], { windowsHide: true }).status !== 0) {
        const cannot = checkPrivateEvidenceIgnored({ repoDir: outside, dir: path.join(outside, 'evidence-private', 'enterprise') });
        assert.deepEqual([cannot.ok, /git cannot say/.test(cannot.reason)], [false, true], cannot.reason);
      }
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
    assert.equal(checkPrivateEvidenceIgnored({ repoDir: t.repo, dir: path.join(RAW_DIR, 'elsewhere') }).ok, false, 'a folder outside the clone');
    assert.equal(checkPrivateEvidenceIgnored().ok, true, 'poc/.gitignore lists evidence-private/ and nothing under it is tracked');
  });
  await test('the ledgers never mix: the enterprise binding\'s private ledger has its own rows and its creditCeiling (value never shown); the personal ledger is unchanged and does not count them; usage lines go to each evidence folder', () => {
    const personalBefore = readFileSync(ledgerFile(EVIDENCE_DIR), 'utf8');
    const priv = path.join(RAW_DIR, 'private-ledger');
    assert.equal(createEmptyLedger({ evidenceDir: priv, binding: 'enterprise' }).created, true);
    assert.equal(createEmptyLedger({ evidenceDir: priv, binding: 'enterprise' }).created, false, 'kept when it exists');
    const runId = '20261129T000000Z-P0-99';
    appendLedgerRow(ledgerRowFor({ runId, startedAt: '2026-11-29T00:00:00Z', experiment: 'P0', steps: [8], account: 'enterprise', cost: { turns: [{ nanoAiu: 3e9 }], modelCalls: 1, tokens: { input: 1, cached: 0, output: 1 }, nanoAiu: 3e9 } }, { script: 'p0-step8.mjs' }), { evidenceDir: priv });
    const name = "enterprise binding's creditCeiling";
    const refused = ledgerGate({ file: ledgerFile(priv), ceilingCredits: 4, maxCredits: 4, ceilingName: name, showCeiling: false, floorNanoAiu: 2e9 });
    assert.equal(refused.ok, false);
    assert.match(describeGate(refused), /REFUSED: ledger 3\.00 credits spent plus 3\.00 projected would exceed the enterprise binding's creditCeiling .*value not shown/);
    assert.ok(!/\b4\b/.test(describeGate(refused)), 'the ceiling value is not shown');
    const allowed = ledgerGate({ file: ledgerFile(priv), ceilingCredits: 40, maxCredits: 40, ceilingName: name, showCeiling: false, floorNanoAiu: 2e9 });
    assert.equal(allowed.ok, true);
    assert.ok(!describeGate(allowed).includes('40'), describeGate(allowed));
    assert.equal(readFileSync(ledgerFile(EVIDENCE_DIR), 'utf8'), personalBefore, 'the personal ledger is untouched');
    assert.ok(!readLedger(ledgerFile(EVIDENCE_DIR)).rows.some((r) => r.runId === runId));
    assert.throws(() => parseCreditCeiling('41', { max: 40, maxName: name }), /can only lower the ceiling/);
    appendUsage({ runId, binding: 'enterprise' }, { evidenceDir: priv });
    assert.ok(existsSync(path.join(priv, 'usage.jsonl')));
    rmSync(priv, { recursive: true, force: true });
  });
  await test('plan after sign-in per binding: for the enterprise binding an enterprise or business signal passes (recorded), a clearly personal plan refuses and revokes the confirmation, nothing exposed is inconclusive; the personal binding unchanged (an enterprise signal refuses, Pro passes)', () => {
    const root = (meta) => ({ agents: [{ provider: COPILOT_PROVIDER, models: [], ...(meta ? { _meta: meta } : {}) }], config: { values: { githubEnterpriseUri: '' } } });
    for (const meta of [{ copilot_plan: 'enterprise' }, { copilotPlan: 'business' }, { isEnterpriseManaged: true }]) {
      const r = inspectPlanSignals({ root: root(meta), binding: 'enterprise' });
      assert.deepEqual([r.refuse, r.result], [false, 'pass'], JSON.stringify(meta));
      assert.match(r.reason, /^expected for the enterprise binding/);
    }
    const pro = inspectPlanSignals({ root: root({ copilot_plan: 'pro' }), binding: 'enterprise' });
    assert.deepEqual([pro.refuse, pro.result], [true, 'fail']);
    assert.match(pro.reason, /a personal plan .* on the enterprise binding: probably the wrong account/);
    const account = workConfirmed();
    account.recordPlan(pro);
    assert.throws(() => requireConfirmedAccount(account, 'createSession'), /createSession refused/);
    const none = inspectPlanSignals({ root: root(null), authResult: {}, binding: 'enterprise' });
    assert.deepEqual([none.refuse, none.result], [false, 'inconclusive']);
    assert.deepEqual(['refuse', 'result'].map((k) => inspectPlanSignals({ root: root({ copilot_plan: 'enterprise' }) })[k]), [true, 'fail'], 'personal: an enterprise plan refuses');
    assert.deepEqual(['refuse', 'result'].map((k) => inspectPlanSignals({ root: root({ copilot_plan: 'pro' }) })[k]), [false, 'pass'], 'personal: Pro passes');
  });
  await test('plan after the turn for the enterprise binding: without expectedQuota discovery (shape recorded, inconclusive, no further turn); a personal-Pro-shaped snapshot fails and blocks; expectedQuota matched passes and allows further turns, a mismatch fails; no snapshot inconclusive; the personal binding unchanged', async () => {
    const usageWith = (premium) => [{ model: 'm', _meta: { quotaSnapshots: { premium_interactions: premium } } }];
    const pro = { isUnlimitedEntitlement: false, entitlementRequests: 1500, usedRequests: 1, remainingPercentage: 99, overage: 0, overageAllowedWithExhaustedQuota: false, resetDate: '2026-12-01T00:00:00Z' };
    const seat = { ...pro, entitlementRequests: 1000, overageAllowedWithExhaustedQuota: true };
    const d = inspectQuotaAfterTurn(usageWith(seat), { binding: 'enterprise' });
    assert.deepEqual([d.mode, d.result, d.allowFurtherTurns, d.shape.entitlementRequests, d.shape.overageAllowedWithExhaustedQuota], ['discovery', 'inconclusive', false, 1000, true]);
    const looksPro = inspectQuotaAfterTurn(usageWith(pro), { binding: 'enterprise', expectedQuota: { entitlementRequests: 1500, isUnlimitedEntitlement: false } });
    assert.deepEqual([looksPro.result, looksPro.allowFurtherTurns], ['fail', false]);
    assert.match(looksPro.reason, /looks like personal Copilot Pro .* probably the wrong account/);
    const match = inspectQuotaAfterTurn(usageWith(seat), { binding: 'enterprise', expectedQuota: { entitlementRequests: 1000, isUnlimitedEntitlement: false, overageAllowedWithExhaustedQuota: true } });
    assert.deepEqual([match.mode, match.result, match.allowFurtherTurns], ['expected', 'pass', true]);
    const mismatch = inspectQuotaAfterTurn(usageWith(seat), { binding: 'enterprise', expectedQuota: { entitlementRequests: 300, isUnlimitedEntitlement: false } });
    assert.deepEqual([mismatch.result, /differs from expectedQuota in entitlementRequests/.test(mismatch.reason)], ['fail', true]);
    assert.equal(inspectQuotaAfterTurn([{ model: 'm' }], { binding: 'enterprise' }).result, 'inconclusive');
    assert.deepEqual(['consistentWithPro', 'result'].map((k) => inspectQuotaAfterTurn(usageWith(pro))[k]), [true, 'pass'], 'personal: Pro passes');
    assert.deepEqual(['consistentWithPro', 'result'].map((k) => inspectQuotaAfterTurn(usageWith(seat))[k]), [false, 'inconclusive'], 'personal: anything else inconclusive');
    const account = workConfirmed();
    account.recordPlanAfterTurn(d);
    assert.throws(() => requireConfirmedAccount(account, 'a turn'), /does not confirm the enterprise seat/);
    // Through the session flow against the fake host: a Pro snapshot on the enterprise binding fails the check.
    const s = await signedIn({ usageMeta: 'pro' });
    try {
      const f = await flowOn(s, 'enterprise-pro', { accountBinding: 'enterprise' });
      assert.equal(f.error, null, f.error?.message);
      assert.equal(f.ctx.get('account-plan-after-turn').result, 'fail');
      assert.match(f.ctx.get('account-plan-after-turn').observed, /^discovery: the snapshot looks like personal Copilot Pro .*further turns in this run refused/);
    } finally {
      await s.close();
    }
    const u = await signedIn({ usageMeta: 'unlimited' });
    try {
      const f = await flowOn(u, 'enterprise-expected', { accountBinding: 'enterprise', expectedQuota: { entitlementRequests: -1, isUnlimitedEntitlement: true } });
      assert.equal(f.ctx.get('account-plan-after-turn').result, 'pass', f.ctx.get('account-plan-after-turn').observed);
    } finally {
      await u.close();
    }
  });
  await test('runTurn answers every distinct confirmation request: one edit call that asks again after its approval gets a second answer (denied by the edit policy\'s maxApprovals, a denial with a reason); with a policy that would approve every request, the runner answers the fourth request of one call itself with a denial (at most 3 per call)', async () => {
    const twice = await fileChangeFlow('ask-twice');
    assert.deepEqual(twice.turn.decisions.map((d) => [d.toolCallId, d.approve, d.rule, d.requestNumber]), [['fe1', true, 'edit-target-exact', 1], ['fe1', false, 'already-approved', 2]]);
    assert.deepEqual(twice.seen.confirmations.map((c) => [c.toolCallId, c.approved, c.selectedOptionId, c.hasReasonMessage]), [['fe1', true, 'allow-once', false], ['fe1', false, 'deny', true]]);
    const many = await fileChangeFlow('ask-many', { maxApprovals: 10 });
    assert.deepEqual(many.turn.decisions.map((d) => [d.approve, d.rule, d.requestNumber]), [[true, 'edit-target-exact', 1], [true, 'edit-target-exact', 2], [true, 'edit-target-exact', 3], [false, 'too-many-requests', 4]]);
    assert.deepEqual(many.seen.confirmations.map((c) => c.approved), [true, true, true, false], 'every request answered');
    assert.ok(many.seen.confirmations[3].hasReasonMessage && many.seen.confirmations[3].selectedOptionId === 'deny');
    assert.match(many.turn.decisions[3].reasonMessage, /asked for confirmation more than 3 times; denied/);
    for (const f of [twice, many]) assert.equal(f.restore.targetClean, true);
  });
  await test('--sign-in-only against the fake host (a child run of P0 step 8\'s own definition with injected seams; the stand-in host, not an agent host), for both accounts: gates, host, bridge, account guard, authenticate, models, plan, resolveSessionConfig recorded; no createSession, no turn, no ledger row, no usage line; exit 0; the work account\'s evidence in its private folder, its login masked on the terminal, its plan check passing on an enterprise signal; no login or private name in any written file', () => {
    for (const mode of ['individual', 'enterprise']) {
      const root = path.join(RAW_DIR, '.si', mode);
      const login = mode === 'enterprise' ? WORK_LOGIN : FAKE_LOGIN;
      const r = spawnSync(process.execPath, [path.join(POC_DIR, 'selftest', 'signed-in-child.mjs')], { encoding: 'utf8', windowsHide: true, timeout: 120_000, env: { ...process.env, TERM_PROGRAM: '', COTEAM_SELFTEST_ROOT: root, COTEAM_SELFTEST_MODE: mode, COTEAM_SELFTEST_LOGIN: login, COTEAM_SELFTEST_PRIVATE_NAME: PRIVATE_NAME } });
      assert.equal(r.status, 0, `${mode}: ${r.stdout.slice(-2000)}${r.stderr}`);
      const res = JSON.parse(readFileSync(path.join(root, 'result.json'), 'utf8'));
      if (mode === 'enterprise') assert.ok(res.evidenceDir.endsWith(path.join('evidence-private', 'enterprise')), res.evidenceDir);
      const pre = path.join(res.evidenceDir, 'preflight');
      const [id] = readdirSync(pre);
      const checks = JSON.parse(readFileSync(path.join(pre, id, 'checks.json'), 'utf8'));
      const get = (s) => checks.find((c) => c.id === `P0-08-${s}`);
      for (const s of ['bridge-token', 'account-confirmed', 'c1-step7-authenticate', 'models-after-auth', 'c2-resolve-config', 'sign-in-only', 'c1-host-stopped', 'demo-unchanged', ...(mode === 'enterprise' ? ['enterprise-binding', 'private-evidence-ignored'] : [])]) assert.equal(get(s)?.result, 'pass', `${mode} ${s}: ${get(s)?.observed}`);
      assert.equal(get('account-plan')?.result, mode === 'enterprise' ? 'pass' : 'inconclusive', get('account-plan')?.observed);
      assert.equal(checks.find((c) => c.id === 'P0-S-token-scan')?.result, 'pass', checks.find((c) => c.id === 'P0-S-token-scan')?.observed);
      assert.ok(!checks.some((c) => /c2-session-|c3-|c4-|ledger-row|account-plan-after-turn/.test(c.id)), `${mode}: no session, turn or ledger-row checks`);
      const seen = JSON.parse(readFileSync(path.join(root, 'fake-seen.json'), 'utf8'));
      assert.deepEqual([seen.authenticated, seen.created.length, seen.turnsStarted.length], [true, 0, 0], mode);
      assert.equal(JSON.parse(readFileSync(path.join(res.evidenceDir, 'ledger.json'), 'utf8')).rows.length, 0, 'no ledger row');
      assert.ok(!existsSync(path.join(res.evidenceDir, 'usage.jsonl')), 'no usage line');
      const run = JSON.parse(readFileSync(path.join(pre, id, 'run.json'), 'utf8'));
      assert.deepEqual([run.binding, run.signInOnly, run.turns], [mode, true, 0]);
      assert.ok(existsSync(path.join(pre, id, 'session-config-resolved.json')));
      if (mode === 'enterprise') {
        assert.ok(!r.stdout.includes(WORK_LOGIN), 'the work login is masked on the terminal');
        assert.ok(r.stdout.includes(`${WORK_LOGIN.slice(0, 2)}… (${WORK_LOGIN.length} characters)`));
        assert.match(r.stdout, /it names your WORK account \(binding enterprise\)/);
      }
      const hits = scanForBytes(root, [login, login.toUpperCase(), PRIVATE_NAME]).hits.filter((h) => !h.startsWith('lad'));
      assert.deepEqual(hits, [], `${mode}: only the machine-local folder holds the login`);
      rmSync(root, { recursive: true, force: true });
    }
  });
  await test('--sign-in-only with a bridge that pairs and never answers (run P0-11\'s case; a child run, --bridge-timeout 3): the runner prints when the bridge window answered and where its pop-up is, stops at the timeout with "answered ... but sent no token", prints one plain sentence (nothing signed in, nothing spent, run it again), exit 1, nothing authenticated, the host stopped', () => {
    const root = path.join(RAW_DIR, '.si', 'silent');
    const r = spawnSync(process.execPath, [path.join(POC_DIR, 'selftest', 'signed-in-child.mjs')], { encoding: 'utf8', windowsHide: true, timeout: 120_000, env: { ...process.env, TERM_PROGRAM: '', COTEAM_SELFTEST_ROOT: root, COTEAM_SELFTEST_MODE: 'individual', COTEAM_SELFTEST_LOGIN: FAKE_LOGIN, COTEAM_SELFTEST_PRIVATE_NAME: PRIVATE_NAME, COTEAM_SELFTEST_BRIDGE: 'silent' } });
    assert.equal(r.status, 1, `${r.stdout.slice(-2000)}${r.stderr}`);
    assert.match(r.stdout, /^ {2}The bridge window answered after \d+ ms; its pop-up is open in the VS Code window titled \[Extension Development Host\]\.$/m);
    assert.match(r.stdout, /^No token arrived \(the bridge window answered after \d+ ms but sent no token: nobody clicked "Send token" or "Cancel" in its pop-up within 3 s\), so nothing was signed in and nothing was spent: run the same command again, and first close any old co-team pop-up that is still open in VS Code\.$/m);
    const res = JSON.parse(readFileSync(path.join(root, 'result.json'), 'utf8'));
    const pre = path.join(res.evidenceDir, 'preflight');
    const [id] = readdirSync(pre);
    const checks = JSON.parse(readFileSync(path.join(pre, id, 'checks.json'), 'utf8'));
    const get = (s) => checks.find((c) => c.id === `P0-08-${s}`);
    assert.match(get('step')?.observed ?? '', /^stopped: token bridge: the bridge window answered after \d+ ms but sent no token: nobody clicked/);
    assert.equal(get('bridge-token'), undefined, 'no token check');
    assert.equal(get('c1-host-stopped')?.result, 'pass');
    const session = JSON.parse(readFileSync(path.join(pre, id, 'session.json'), 'utf8'));
    assert.ok(Number.isInteger(session.bridge.pairedAfterMs), 'the pairing time recorded');
    assert.ok(session.bridge.waitedMs < 6000, `the wait ended at the timeout (${session.bridge.waitedMs} ms)`);
    const seen = JSON.parse(readFileSync(path.join(root, 'fake-seen.json'), 'utf8'));
    assert.equal(seen.authenticated, false, 'nothing signed in');
    rmSync(root, { recursive: true, force: true });
  });
  await test('setup-machine.mjs with piped answers in a temporary folder: the personal account (login, machine.json; Enter keeps); the work account (five questions, binding complete, private ledger created, machine.json; --show names fields only; expectedQuota offered from a discovery run); the other account refused (nothing changed); a missing prerequisite stops before any question with its fix; "not built yet", no approval, bad answers and ended input write nothing; no answer is ever printed back', async () => {
    const { runSetup } = await import('./tools/setup-machine.mjs');
    const base = path.join(RAW_DIR, 'setup');
    const demo = path.join(RAW_DIR, 'setup-demo');
    const pr = makeTempRepo('setup-private');
    writeFileSync(path.join(pr.repo, '.gitignore'), 'evidence-private/\n');
    const priv = { repoDir: pr.repo, dir: path.join(pr.repo, 'evidence-private', 'enterprise') };
    const okPre = () => [{ what: 'everything this test needs', ok: true, fix: null }];
    const go = async (name, answers, { pre = okPre, argv = [], privateEvidence = priv } = {}) => {
      const lad = path.join(base, name);
      let text = '';
      const output = { write: (s) => {
        text += s;
        return true;
      } };
      const input = Readable.from([Buffer.from(answers.map((a) => `${a}\r\n`).join(''))]);
      const code = await runSetup({ argv, localAppData: lad, input, output, prerequisites: pre, demoDir: demo, privateEvidence });
      const local = path.join(lad, 'co-team', 'poc');
      return { code, text, lad, local, machine: () => JSON.parse(readFileSync(path.join(local, 'machine.json'), 'utf8')).account };
    };
    const secrets = [FAKE_LOGIN, WORK_LOGIN, PRIVATE_NAME, 'approved by mail'];
    const noValues = (r) => assert.deepEqual(secrets.filter((s) => r.text.toLowerCase().includes(s.toLowerCase())), [], r.text);
    const p = await go('personal', ['1', FAKE_LOGIN]);
    assert.equal(p.code, 0, p.text);
    assert.equal(readFileSync(path.join(p.local, 'expected-github-login.txt'), 'utf8').trim(), FAKE_LOGIN);
    assert.equal(p.machine(), 'individual');
    assert.match(p.text, /saved: %LOCALAPPDATA%\\co-team\\poc\\machine\.json \(this computer: personal \(individual\) account\)/);
    assert.match(p.text, /ok {7}the demo repository at %USERPROFILE%\\\.ct\\poc\\demo \(created now\)/);
    assert.match(p.text, /Next, in this terminal \(outside VS Code\):\n {2}node poc\\preflight\\p0-step8\.mjs --sign-in-only --dry-run/);
    noValues(p);
    const keep = await go('personal', ['', '']);
    assert.equal(keep.code, 0, keep.text);
    assert.match(keep.text, /kept: %LOCALAPPDATA%\\co-team\\poc\\expected-github-login\.txt/);
    assert.match(keep.text, /present and clean/);
    const sw = await go('personal', ['2']);
    assert.equal(sw.code, 2);
    assert.match(sw.text, /already set up for the personal \(individual\) account\. A computer is bound to one account and is never switched silently, so nothing was changed/);
    assert.equal(sw.machine(), 'individual');
    const w = await go('work', ['2', WORK_LOGIN, '1', 'yes', 'approved by mail', '25', `${PRIVATE_NAME}, git.${PRIVATE_NAME}.internal`]);
    assert.equal(w.code, 0, w.text);
    const b = bindingLib.readBindingFile(path.join(w.local, 'enterprise', 'binding.json'));
    assert.equal(b.ok, true, b.reasons.join('; '));
    assert.deepEqual([b.binding.login, b.binding.accountKind, b.binding.creditCeiling, b.binding.privateNames, b.binding.employerApproval.note], [WORK_LOGIN, 'github.com', 25, [PRIVATE_NAME, `git.${PRIVATE_NAME}.internal`], 'approved by mail']);
    assert.equal(w.machine(), 'enterprise');
    assert.equal(readLedger(ledgerFile(priv.dir)).ok, true, 'the private ledger exists');
    assert.match(w.text, /saved: %LOCALAPPDATA%\\co-team\\poc\\enterprise\\binding\.json: login set, accountKind set, employerApproval set, creditCeiling set, privateNames set, expectedQuota not set/);
    assert.match(w.text, /created: poc\\evidence-private\\enterprise\\ledger\.json/);
    noValues(w);
    assert.equal(readEnterpriseBinding({ localAppData: w.lad }).ok, true, 'the runner reads it as complete');
    let shown = '';
    assert.equal(await runSetup({ argv: ['--show'], localAppData: w.lad, output: { write: (s) => {
      shown += s;
      return true;
    } }, privateEvidence: priv }), 0);
    assert.match(shown, /This computer: set up for the work \(enterprise\) account \(machine\.json\)/);
    assert.match(shown, /binding\.json \(work account\): login set, accountKind set, employerApproval set, creditCeiling set, privateNames set, expectedQuota not set; complete/);
    noValues({ text: shown });
    // A discovery run on this computer: the re-run offers its quota shape as expectedQuota.
    const disc = path.join(priv.dir, 'preflight', '20261129T230000Z-P0-1');
    mkdirSync(disc, { recursive: true });
    writeFileSync(path.join(disc, 'session.json'), JSON.stringify({ planAfterTurn: { mode: 'discovery', shape: { entitlementRequests: 1000, isUnlimitedEntitlement: false, overageAllowedWithExhaustedQuota: true } } }));
    const again = await go('work', ['', '', '', '', '', '', 'yes']);
    assert.equal(again.code, 0, again.text);
    assert.deepEqual(bindingLib.readBindingFile(path.join(w.local, 'enterprise', 'binding.json')).binding.expectedQuota, { entitlementRequests: 1000, isUnlimitedEntitlement: false, overageAllowedWithExhaustedQuota: true });
    assert.equal(bindingLib.readBindingFile(path.join(w.local, 'enterprise', 'binding.json')).binding.login, WORK_LOGIN, 'Enter kept every answer');
    const sw2 = await go('work', ['1']);
    assert.deepEqual([sw2.code, /already set up for the work \(enterprise\) account/.test(sw2.text), sw2.machine()], [2, true, 'enterprise']);
    const emu = await go('emu', ['2', `${WORK_LOGIN}_corp`, '1', WORK_LOGIN, 'yes', '', '5', '', '']);
    assert.equal(emu.code, 0, emu.text);
    assert.match(emu.text, /The login you gave is not a github\.com login/);
    assert.equal(bindingLib.readBindingFile(path.join(emu.local, 'enterprise', 'binding.json')).binding.login, WORK_LOGIN);
    const nothing = (r) => assert.ok(!existsSync(path.join(r.local, 'machine.json')) && !existsSync(path.join(r.local, 'enterprise', 'binding.json')) && !existsSync(path.join(r.local, 'expected-github-login.txt')), `nothing written: ${r.text}`);
    for (const [name, answers, re] of [
      ['ghe', ['2', WORK_LOGIN, '3'], /company's own GitHub address is not built yet.*Nothing was written/],
      ['no-approval', ['2', WORK_LOGIN, '1', 'no'], /needs your employer's approval first, including the VS Code Server component\. Nothing was written/],
      ['bad-login', ['2', 'has space', 'still bad', 'x y'], /A GitHub login is one word without spaces\.[\s\S]*no usable answer after 3 tries; nothing was written/],
      ['bad-credit', ['2', WORK_LOGIN, '1', 'yes', '', '0', '-3', 'lots'], /Give a positive number, for example 50\.[\s\S]*no usable answer after 3 tries/],
      ['ended', ['2', WORK_LOGIN], /the answers ended before every question was answered; nothing was written/],
      ['bad-account', ['3', 'both', 'x'], /Answer 1 or 2\./],
    ]) {
      const r = await go(name, answers);
      assert.equal(r.code, 2, `${name}: ${r.text}`);
      assert.match(r.text, re, name);
      nothing(r);
      noValues(r);
    }
    const pre = await go('pre', [], { pre: () => [{ what: 'git on PATH', ok: false, fix: 'install Git for Windows' }, { what: 'Node.js 22.12 or later', ok: true }] });
    assert.equal(pre.code, 2);
    assert.match(pre.text, /MISSING {2}git on PATH\n {11}fix: install Git for Windows/);
    assert.match(pre.text, /Fix what is MISSING above, then run this setup again\. Nothing was written/);
    assert.ok(!/Which account/.test(pre.text), 'no question before the prerequisites are met');
    nothing(pre);
    const unignored = makeTempRepo('setup-unignored');
    const ui = await go('unignored', ['2'], { privateEvidence: { repoDir: unignored.repo, dir: path.join(unignored.repo, 'evidence-private', 'enterprise') } });
    assert.deepEqual([ui.code, /not safe to use: git does not ignore the private evidence folder/.test(ui.text)], [2, true], ui.text);
    nothing(ui);
    rmSync(base, { recursive: true, force: true });
  });
  await test('report.mjs: a redacted summary of this computer\'s newest run (or a given one), saying at the top that it is safe to paste; every check with its id and observed text, timings, model, cost, the plan and the quota shape; it passes the evidence scans; a text that still matches a scan after redaction is refused (rule counts only); a computer that is not set up is refused', async () => {
    const { buildReport, REPORT_HEADER } = await import('./tools/report.mjs');
    const lad = PERSONAL_LOCALAPPDATA().LOCALAPPDATA;
    const r = buildReport({ runId: '20261129T213337Z-P0-10', localAppData: lad, evidenceDir: EVIDENCE_DIR });
    assert.equal(r.ok, true, r.message);
    assert.ok(r.text.startsWith(REPORT_HEADER) && /safe to paste into a chat or an issue/.test(REPORT_HEADER));
    for (const re of [/^Run 20261129T213337Z-P0-10: steps \["file-change"\]; account personal/m, /^Checks: \d+ passed, 1 failed, 1 inconclusive/m, /FAIL +P0-S-token-scan: 3 hits/, /PASS +P0-FC-edit-outcome: native edit/, /^Model: claude-sonnet-5\.5$/m,
      /^Cost: 2 model calls; .*11104190000 nano-AIU = 11\.10 credits/m, /^Plan after the turn: pro-check, pass: consistent with Copilot Pro/m, /quota shape \(premium_interactions\): entitlement 1500, unlimited false/, /^Timings: host ready \d+ ms/m]) assert.match(r.text, re);
    assert.equal(scanText(r.text).totalHits, 0);
    assert.equal(buildReport({ localAppData: lad, evidenceDir: EVIDENCE_DIR }).ok, true, 'the newest run by default');
    assert.match(buildReport({ runId: 'x', localAppData: lad, evidenceDir: EVIDENCE_DIR }).message, /--run takes a run id/);
    // The work computer: its private evidence; a private name is redacted, a token-like run refuses the report.
    const work = machineDir('report-work', 'enterprise', { 'enterprise/binding.json': JSON.stringify(GOOD_BINDING) });
    const priv = path.join(RAW_DIR, 'report-private');
    const runDir = path.join(priv, 'preflight', '20261129T230000Z-P0-1');
    mkdirSync(runDir, { recursive: true });
    const writeRun = (observed) => {
      writeFileSync(path.join(runDir, 'run.json'), JSON.stringify({ runId: '20261129T230000Z-P0-1', steps: [8], binding: 'enterprise', signInOnly: true, result: 'pass', valid: true, startedAt: '2026-11-29T23:00:00Z', finishedAt: '2026-11-29T23:00:20Z', versions: { vscode: '1.148.0' }, turns: 0 }));
      writeFileSync(path.join(runDir, 'checks.json'), JSON.stringify([{ id: 'P0-08-sign-in-only', result: 'pass', observed }]));
    };
    writeRun(`fine for ${PRIVATE_NAME}`);
    const ok = buildReport({ localAppData: work, evidenceDir: priv });
    assert.equal(ok.ok, true, ok.message);
    assert.match(ok.text, /account work \(enterprise\); sign-in only/);
    assert.ok(!ok.text.includes(PRIVATE_NAME) && ok.text.includes('[private]'), ok.text);
    assert.match(ok.text, /^Cost: nothing spent \(no turn\)$/m);
    writeRun(`a token aB3${b62(40)}`);
    const refused = buildReport({ localAppData: work, evidenceDir: priv });
    assert.deepEqual([refused.ok, refused.code, refused.text, refused.counts['base64-like'] >= 1], [false, 2, undefined, true], JSON.stringify(refused));
    assert.match(buildReport({ localAppData: EMPTY_LOCALAPPDATA().LOCALAPPDATA }).message, /this computer is not set up/);
    rmSync(priv, { recursive: true, force: true });
    rmSync(path.join(RAW_DIR, 'machine-units'), { recursive: true, force: true });
  });

  // Section 7's inputs hold the fake logins and names by design (machine-local files of test
  // computers); removed here even when a test stopped midway, so the scan below tests the rest.
  for (const d of ['setup', 'machine-units', '.si', 'binding-units', 'report-private']) rmSync(path.join(RAW_DIR, d), { recursive: true, force: true });

  console.log('6 fake tokens on disk');
  await test('neither fake token nor fake login appears in any file under poc/ (UTF-8 or UTF-16LE, login in any case), nor their hex, base64 or base64url encodings, nor an encoding of this machine\'s real profile path (since run P0-10; positive control included)', () => {
    const plain = [FAKE_GITHUB_TOKEN, FAKE_CONNECTION_TOKEN, ...extraTokens, FAKE_LOGIN, FAKE_LOGIN.toUpperCase(), OTHER_LOGIN, OTHER_LOGIN.toUpperCase(), WORK_LOGIN, WORK_LOGIN.toUpperCase(), PRIVATE_NAME];
    const homeForms = [HOME, HOME.replace(/^[A-Z]:/, (d) => d.toLowerCase()), HOME.replace(/\\/g, '/'), HOME.replace(/\\/g, '\\\\')];
    const encoded = [...plain, ...homeForms].flatMap(encodedNeedles);
    // Positive control: an encoding of the profile path at an odd byte offset inside a longer value is found.
    const ctl = path.join(RAW_DIR, 'encoded-control');
    mkdirSync(ctl, { recursive: true });
    writeFileSync(path.join(ctl, 'x.json'), JSON.stringify({ uri: `scheme://${Buffer.from(`ab${HOME}\\x`).toString('base64')}` }));
    assert.equal(scanForBytes(ctl, encoded).hits.length, 1, 'the planted base64 of the profile path is found');
    rmSync(ctl, { recursive: true, force: true });
    const r = scanForBytes(POC_DIR, [...plain, ...encoded]);
    assert.ok(r.files > 50, `only ${r.files} files scanned`);
    assert.deepEqual(r.hits, []);
    console.log(`        ${r.files} files scanned for ${plain.length + encoded.length} needles`);
  });
  await test('evidence token scan (lib/evidence.mjs scanTree) still finds 0 hits', () => {
    const s = scanTree(EVIDENCE_DIR);
    assert.equal(s.totalHits, 0, JSON.stringify(s.hits.slice(0, 5)));
  });

  rmSync(RAW_DIR, { recursive: true, force: true });
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length} of ${results.length} tests passed${failed.length ? `; failed: ${failed.map((f) => f.name).join('; ')}` : ''}`);
  console.log(`fake token fingerprints (sha256, first 12): ${createHash('sha256').update(FAKE_GITHUB_TOKEN).digest('hex').slice(0, 12)}, ${createHash('sha256').update(FAKE_CONNECTION_TOKEN).digest('hex').slice(0, 12)}`);
  return failed.length ? 1 : 0;
}

main().then(
  (code) => {
    process.exitCode = code;
    setTimeout(() => process.exit(code), 200).unref();
  },
  (e) => {
    console.error(`selftest.mjs: ${e?.stack ?? e}`);
    rmSync(RAW_DIR, { recursive: true, force: true });
    process.exitCode = 1;
  },
);
