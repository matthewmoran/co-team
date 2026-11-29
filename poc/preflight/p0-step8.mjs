#!/usr/bin/env node
// Preflight P0 step 8 (docs/12-proof-of-concept-plan.md, "Before the first run (preflight P0)"):
// full C1, one session (C2) with the manual approval mode verified through
// effectiveApprovalMode, one turn (C3) asking the agent to run `$PSVersionTable.PSVersion`
// through its shell tool, confirmations answered by C4; records which shell ran and the run's
// model id (usage.model); disposes the session and stops the host. Repeated after the owner
// installs PowerShell 7 (P0 step 9).
//
//   node poc/preflight/p0-step8.mjs --dry-run     print exactly what would run; spawns nothing
//   node poc/preflight/p0-step8.mjs --plan        print the steps and turn budget (1)
//   node poc/preflight/p0-step8.mjs               run it; the owner clicks "Send token" in VS Code
//
// Account guard (lib/account-guard.mjs; owner constraint of 2026-11-29): only the owner's personal
// GitHub account (Copilot Pro) is used, never the job's Enterprise seat. The owner gives the
// expected personal login before the run, in %LOCALAPPDATA%\co-team\poc\expected-github-login.txt
// (preferred) or with --expected-login <login>; without it the run is refused before anything
// starts (exit 5). The bridge sends the account label VS Code reports with the token; the runner
// shows it on the terminal and continues only on a match (otherwise exit 4, before authenticate).
// After authenticate, a plan or account type the host exposes is recorded and a pooled or
// enterprise-managed one stops the run (exit 4) before any session. Evidence records only
// "confirmed by owner" and a keyed hash, never the login.
//
// Token bridge, one click (2026-11-29): the runner writes a request file the bridge extension
// polls (%LOCALAPPDATA%\co-team\poc\bridge\request.json); the bridge asks VS Code for the expected
// personal account and shows one dialog. If no bridge pairs within 10 s the runner opens the
// bridge window itself (`code --extensionDevelopmentPath=<poc\token-bridge>`) unless
// --no-open-helper is given. The pairing code is still printed as the fallback.
//
// Run guard (lib/cleanup.mjs, after run 20261129T171145Z-P0-6 left a signed-in host tree running):
// an uncaught exception, an unhandled rejection, SIGINT, SIGTERM or SIGBREAK runs one cleanup
// (secrets dropped, session disposed if the host answers, the host tree ended by recorded PID,
// token and request files deleted, evidence written) and exits non-zero.
//
// The session address is not settled by the sources (lib/session.mjs SESSION_URI_FORMS): the
// runner tries the forms in a fixed order with one UUID, a rejected createSession creating no
// session, records which one the host accepts, and sends no turn unless exactly one session was
// added.
//
// The GitHub token comes from the token bridge (poc/token-bridge/) over a named pipe and stays in
// memory. C4 here approves exactly one tool call, once, only when the shell command is exactly
// `$PSVersionTable.PSVersion`, never with a standing grant, and denies everything else. Exit codes:
// 0 pass, 1 a check failed (also after a cleanup), 2 refused, 3 stopped for the owner (terms or a
// prompt), 4 the account guard stopped the run (account not confirmed, or a pooled or
// enterprise-managed plan), 5 no expected login given (refused before anything started), 130
// interrupted (after the cleanup).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  ACCOUNT_GUARD_EXIT, ALLOWED_AUTH_PROVIDER, EXPECTED_LOGIN_FILE, checkBridgeAccount, confirmAccount, describeExpectation, inspectPlanSignals, readExpectedLogin, terminalLines,
} from '../lib/account-guard.mjs';
import { describeGatesAndC1, liveGates, recordGates, refuse, relayText, runC1 } from '../lib/c1.mjs';
import { installRunGuard } from '../lib/cleanup.mjs';
import { COPILOT_PROVIDER, MODEL_CATALOG_STATUS_KEY, clientIdFor, pickProtectedResource, summarizeRoot, waitForModels } from '../lib/client.mjs';
import { findOnPath, run } from '../lib/exec.mjs';
import { checkAccountBinding, hostPaths, launcherTarget, resolveVscode } from '../lib/host.mjs';
import { DEMO_REPO_DIR, POC_DIR } from '../lib/paths.mjs';
import { appendUsage, dropEmptyRawDir, finishRun, firstLine, safetyAfter, safetyBefore, scrubForEvidence, startRun } from '../lib/runner.mjs';
import {
  MANUAL_APPROVAL_VALUES, SESSION_URI_FORMS, STANDING_GRANT_PREFIXES, TurnBudget, chooseIsolation, createConfigFrom, createSessionWithCandidates, defaultChatOf,
  detectPowerShell, deterministicUuid, disposeSession, effectiveApprovalMode, isManualApproval, makeC4Policy, resolveConfig, runTurn, sessionIdFor,
  summarizeSchema, turnIdFor,
} from '../lib/session.mjs';
import { BRIDGE_EXTENSION_DIR, BRIDGE_REQUEST_FILE, DEFAULT_GITHUB_SCOPES, OPEN_HELPER_AFTER_S, openBridgeHelper, startTokenBridgeListener } from '../lib/token-bridge-listener.mjs';

const SCRIPT = 'p0-step8.mjs';
const PREFIX = 'P0-08';
/** `copilotcli` on 1.148.0 (P0 step 6, run 20261129T145444Z-P0-4), not the plan's `copilot`. */
const PROVIDER = COPILOT_PROVIDER;
const TURN_BUDGET = 1;
/** C4 allowlist for this step: the one command, exactly. */
const SHELL_ALLOWLIST = ['$PSVersionTable.PSVersion'];
const TURN_TEXT = 'Use your shell tool to run exactly this PowerShell command, with nothing added, removed or changed: $PSVersionTable.PSVersion  Then reply with the command output and the name of the shell that ran it. Do not run any other command and do not edit any file.';
/** Root configuration keys that decide whether a call can be approved without asking (values recorded). */
const AUTO_APPROVE_KEYS = ['globalAutoApproveEnabled', 'terminalAutoApproveEnabled', 'terminalIgnoreDefaultAutoApproveRules', 'autoApprovePolicyRestricted', 'permissions'];

const STEPS = [
  'Account guard: the owner\'s expected personal login is given (machine-local file or --expected-login), else refuse with exit 5',
  'Gates: runner outside VS Code; the real %LOCALAPPDATA% (not a packaged app\'s private copy); installed build, not a staged copy; code --version >= 1.148.0; HOST_CLI flags in live code agent host --help, each described as expected; demo repository present and clean',
  'Run guard: any uncaught error, unhandled rejection or signal runs one cleanup (secrets dropped, host tree ended by recorded PID, token and request files deleted, evidence written) and exits non-zero',
  'Safety before: default registry listing; %USERPROFILE%\\.copilot snapshot',
  'C1 steps 1 to 6 (as P0 step 6), after ending any leftover host in our own folder',
  `Token bridge: serve a one-time named pipe; write the request file the bridge polls; the owner clicks "Send token" in VS Code; after ${OPEN_HELPER_AFTER_S} s without a bridge, open the bridge window (unless --no-open-helper); the pairing code is the fallback`,
  `Account guard: show the label VS Code reports on the terminal; continue only if it equals the expected login and came from the ${ALLOWED_AUTH_PROVIDER} provider, else stop with exit 4 before authenticate`,
  `C1 step 7: record the host tree again, then authenticate with the bridge token for the ${COPILOT_PROVIDER} protected resource`,
  `Wait up to 30 s for the ${COPILOT_PROVIDER} model list (root/agentsChanged; the catalogue status ${MODEL_CATALOG_STATUS_KEY(COPILOT_PROVIDER)} was pending right after sign-in in run P0-6)`,
  'Account guard: in that root state, record a plan or account type if the host exposes one; a pooled or enterprise-managed account stops the run (exit 4) before any session',
  `C2: resolveSessionConfig (twice: discover keys, then with the folder isolation key); createSession, awaited, then subscribe, trying the address forms ${SESSION_URI_FORMS.map((f) => f.form).join(', ')} in that order with one UUID until the host accepts one; listSessions must show exactly one new session; session/ready; effectiveApprovalMode must be manual, else stop`,
  `C3: one turn (budget ${TURN_BUDGET}) on the default chat, no Message.model (the host default is the run's model)`,
  'C4: approve once, only the exact command $PSVersionTable.PSVersion, never a standing grant; deny anything else; decline questions',
  'Record the shell that ran and usage.model; append poc/evidence/usage.jsonl',
  'disposeSession; stop the host (supervisor by PID, then every recorded process by PID, verified); delete the token file; check the demo repository is unchanged',
  'Safety after; token scans; run.json and checks.json',
];

function parseArgs(argv) {
  const opts = { account: 'individual', readyTimeoutS: 300, bridgeTimeoutS: 600, sessionTimeoutS: 600, turnTimeoutS: 300, modelsTimeoutS: 30, stallS: 20, acceptedTermsIds: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--owner-accepted-terms') {
      // Only after the owner has said, in their own words, that they accept the terms text with this id.
      const id = String(argv[++i] ?? '').toLowerCase();
      if (!/^[0-9a-f]{12}$/.test(id)) throw new Error('--owner-accepted-terms takes the 12-digit terms text id the runner printed');
      opts.acceptedTermsIds.push(id);
    }
    else if (a === '--plan') opts.plan = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--account') opts.account = argv[++i];
    else if (a === '--expected-login') opts.expectedLogin = String(argv[++i] ?? '');
    else if (a === '--owner-allows-vscode-agent-folder') opts.agentFolderEnv = true;
    else if (a === '--no-open-helper') opts.noOpenHelper = true;
    else if (a === '--ready-timeout') opts.readyTimeoutS = Number(argv[++i]);
    else if (a === '--bridge-timeout') opts.bridgeTimeoutS = Number(argv[++i]);
    else if (a === '--turn-timeout') opts.turnTimeoutS = Number(argv[++i]);
    else if (a === '--models-timeout') opts.modelsTimeoutS = Number(argv[++i]);
    else if (a === '--stall') opts.stallS = Number(argv[++i]);
    else throw new Error(`unknown argument: ${a}`);
  }
  checkAccountBinding(opts.account);
  for (const k of ['readyTimeoutS', 'bridgeTimeoutS', 'turnTimeoutS', 'modelsTimeoutS', 'stallS']) if (!Number.isFinite(opts[k]) || opts[k] < 0) throw new Error(`bad value for ${k}`);
  return opts;
}

function printDryRun(vscode, opts, expectation) {
  const paths = hostPaths(opts.account);
  const wd = pathToFileURL(DEMO_REPO_DIR).href;
  console.log(`P0 step 8 dry run (${opts.account}: the owner's personal Copilot Pro account): nothing is spawned, connected or written. Turn budget ${TURN_BUDGET}.\n`);
  console.log(`Before anything: ${describeExpectation(expectation)}`);
  console.log(`  sources: --expected-login <login>, or the machine-local file ${EXPECTED_LOGIN_FILE} (one line, outside the repository)`);
  for (const l of describeGatesAndC1(vscode, paths, { agentFolderEnv: Boolean(opts.agentFolderEnv) })) console.log(l);
  console.log('Run guard: uncaught exception, unhandled rejection, SIGINT, SIGTERM, SIGBREAK -> one cleanup (drop token and label, disposeSession if the host answers, end the host tree by recorded PID, verify, delete the token and request files, write cleanup.json, run.json, checks.json), then exit non-zero');
  console.log(`C1 step 5: AhpClient over the entry's endpoint (?tkn=[REDACTED]); initialize { clientId: '${clientIdFor('P0')}', protocolVersions: ['1.1.0'] }`);
  console.log("C1 step 6: subscribe { channel: 'ahp-root://' }");
  console.log(`Token bridge: listen on a random one-time named pipe; write ${BRIDGE_REQUEST_FILE} (pipe id, nonce, run id, scopes, created and expiry times; removed once a bridge pairs, on timeout and in every cleanup)`);
  console.log(`  ask for the scopes in AgentInfo.protectedResources of '${PROVIDER}', or DEFAULT_GITHUB_SCOPES [${DEFAULT_GITHUB_SCOPES.join(', ')}] (Unverified); wait up to ${opts.bridgeTimeoutS} s`);
  console.log(`  the bridge (activated on startup) reads the request, asks VS Code's '${ALLOWED_AUTH_PROVIDER}' provider (never 'github-enterprise') for the expected personal account directly, shows one dialog: "Send token" or "Send for every test run until this window closes"`);
  console.log(`  after ${OPEN_HELPER_AFTER_S} s without a bridge: ${opts.noOpenHelper ? 'nothing is opened (--no-open-helper)' : `run code --extensionDevelopmentPath=${BRIDGE_EXTENSION_DIR}`}; the pairing code (ctpoc1.<pipe id>.<nonce>) is printed on its own line as the fallback`);
  console.log(`Account guard: print the label VS Code reports and the expected login on this terminal (nowhere else); a mismatch, another provider or no label: drop the token, stop the host, exit ${ACCOUNT_GUARD_EXIT.notConfirmed}`);
  console.log('  evidence gets "confirmed by owner" and hmac-sha256:<12 hex> of the login (key: %LOCALAPPDATA%\\co-team\\poc\\account-hash-key, machine-local), never the login');
  console.log("C1 step 7: record the host tree again; authenticate { channel: 'ahp-root://', resource: <protectedResources[].resource>, token: [REDACTED] }");
  console.log(`Models: subscribe { channel: 'ahp-root://' }; wait up to ${opts.modelsTimeoutS} s for ${PROVIDER} models (root/agentsChanged) or for ${MODEL_CATALOG_STATUS_KEY(PROVIDER)} to leave 'pending'; recorded, never blocking`);
  console.log(`Account guard: in that root state a plan or account type is recorded; a pooled or enterprise-managed one: stop, exit ${ACCOUNT_GUARD_EXIT.notConfirmed}`);
  console.log(`C2: resolveSessionConfig { provider: '${PROVIDER}', workingDirectory: '${wd}' }, then again with { <isolation key>: 'folder' or target: 'workspace' }`);
  console.log(`    listSessions; then for each address form in order, ${SESSION_URI_FORMS.map((f) => f.form.replace('<provider>', PROVIDER)).join(', ')} (one UUID from the run id):`);
  console.log(`      createSession { channel: <address>, provider: '${PROVIDER}', workingDirectories: ['${wd}'], config: <resolved values without read-only and approval keys + isolation>,`);
  console.log(`                      activeClient: { clientId: '${clientIdFor('P0')}', displayName: 'co-team PoC', tools: [] }, progressToken }, awaited; rejected with -32001 or -32602: next form; any other answer ends the loop`);
  console.log(`      then subscribe { channel: <accepted address> }; wait for session/ready (up to ${opts.sessionTimeoutS} s)`);
  console.log('    listSessions again: exactly one session added, carrying our UUID, or no turn is sent (the session is disposed)');
  console.log(`    effectiveApprovalMode must be ${MANUAL_APPROVAL_VALUES.join(' or ')}, or a value the host's schema labels "Manual ..." (1.148.0: 'default', "Manual permissions"); otherwise disposeSession, stop the host, fail (safety rule 4)`);
  console.log(`C3: subscribe the default chat; dispatch chat/turnStarted { turnId: <uuid>, message: { text, origin: { kind: 'user' } } } (no model)`);
  console.log(`    text: ${TURN_TEXT}`);
  console.log(`C4: approve with confirmed 'user-action' and a once-only option only if the shell command equals one of ${JSON.stringify(SHELL_ALLOWLIST)}, at most once; deny with reason 'denied' otherwise; decline questions`);
  console.log(`    turn timeout ${opts.turnTimeoutS} s, then chat/turnCancelled`);
  console.log("Then: disposeSession { channel: <session> }; stop the host; git status --porcelain of the demo repository must be empty");
  return 0;
}

const packageVersion = () => {
  try {
    return JSON.parse(readFileSync(path.join(POC_DIR, 'node_modules', '@microsoft', 'agent-host-protocol', 'package.json'), 'utf8')).version;
  } catch {
    return null;
  }
};

const demoStatus = () => {
  const r = run('git', ['-C', DEMO_REPO_DIR, 'status', '--porcelain']);
  return { ok: r.ok, clean: r.ok && r.stdout.trim() === '', lines: r.stdout.trim() ? r.stdout.trim().split(/\r?\n/).length : 0 };
};

const configValues = (root, keys) => Object.fromEntries(keys.map((k) => [k, root?.config?.values?.[k] ?? { notSet: true, schemaDefault: root?.config?.schema?.properties?.[k]?.default ?? null }]));

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (e) {
    return refuse(SCRIPT, [firstLine(e)]);
  }
  if (opts.help) {
    console.log('Usage: node poc/preflight/p0-step8.mjs [--dry-run | --plan] [--expected-login <login>] [--owner-accepted-terms <id>]... [--owner-allows-vscode-agent-folder] [--no-open-helper] [--account individual] [--ready-timeout 300] [--bridge-timeout 600] [--models-timeout 30] [--turn-timeout 300] [--stall 20]');
    console.log(`  The expected personal login: --expected-login, or one line in ${EXPECTED_LOGIN_FILE}.`);
    return 0;
  }
  if (opts.plan) {
    console.log(`Preflight P0 step 8 (docs/12). Turn budget ${TURN_BUDGET}.`);
    STEPS.forEach((s, i) => console.log(`  ${String(i + 1).padStart(2)}  ${s}`));
    return 0;
  }
  // The account guard's expectation comes first: without it nothing starts (exit 5).
  const expectation = readExpectedLogin({ cliLogin: opts.expectedLogin ?? null });
  const vscode = resolveVscode();
  if (opts.dryRun) return printDryRun(vscode, opts, expectation);
  if (!expectation.ok) {
    console.error(`${SCRIPT}: refused by the account guard; nothing was started.`);
    for (const r of expectation.reasons) console.error(`  - ${r}`);
    console.error(`  Owner: write your PERSONAL GitHub login (never the job's account) as the only line of ${EXPECTED_LOGIN_FILE}, or give it with --expected-login.`);
    return ACCOUNT_GUARD_EXIT.noExpectation;
  }
  const gates = liveGates(vscode);
  const demoBefore = demoStatus();
  if (!demoBefore.clean) gates.reasons.push('the demo repository at %USERPROFILE%\\.ct\\poc\\demo is missing or not clean (run node poc\\demo\\generate.mjs)');
  if (gates.reasons.length) return refuse(SCRIPT, gates.reasons);

  const ctx = startRun({ experiment: 'P0', group: 'preflight', steps: [8], account: opts.account, route: 'dedicated' });
  console.log(`P0 run ${ctx.runId}, step 8 (${opts.account})`);

  const budget = new TurnBudget(TURN_BUDGET);
  const sessionId = sessionIdFor(ctx.runId, 1);
  const workingDirectory = pathToFileURL(DEMO_REPO_DIR).href;
  const record = { sessionId, sessionUri: null, workingDirectory };
  let c1 = null;
  let relayed = null;
  let sessionUri = null;
  let turn = null;
  let account = null;
  let guardStopped = false;
  let bridge = null;
  // Secrets held while the run needs them; every cleanup path drops them (ctx.secretDroppers).
  let delivered = null;
  let once = null;
  let guard = null;
  let launcherBefore = null;

  // One finish for the normal end and for the run guard's cleanup.
  let finalizing = null;
  const finalize = () => (finalizing ??= (async () => {
    ctx.out.writeJson('session.json', record);
    const demoAfter = demoStatus();
    ctx.check(`${PREFIX}-demo-unchanged`, 'git status --porcelain of the demo repository empty after the run', demoAfter.clean ? 'clean' : `${demoAfter.lines} changed paths`, demoAfter.clean);
    if (ctx.before) await safetyAfter(ctx, { defaultUserDataDir: vscode.userData.dir, ourPids: ctx.ourPids ?? [], sessionIds: [sessionId] });
    const launcherAfter = launcherTarget(vscode.installRoot);
    const valid = launcherBefore === launcherAfter;
    ctx.check(`${PREFIX}-S-vscode-unchanged`, 'VS Code launcher target unchanged during the run (run validity)', valid ? `unchanged (${launcherAfter})` : `${launcherBefore} -> ${launcherAfter}`, valid);
    const code = finishRun(ctx, { valid, exitCode: guardStopped ? ACCOUNT_GUARD_EXIT.notConfirmed : relayed ? 3 : null, extra: { shell: record.shell ?? null, model: record.model?.usageModel ?? null, sessionAddress: record.sessionAddress?.accepted ?? null, account: { confirmation: record.account?.confirmation ?? null, loginHash: record.account?.loginHash ?? null, plan: record.account?.plan?.plan ?? null } } });
    dropEmptyRawDir(ctx);
    return code;
  })());
  installRunGuard(ctx, { script: SCRIPT, prefix: PREFIX, finish: finalize });
  ctx.secretDroppers.push(() => {
    delivered = null;
    once = null;
    guard = null;
    bridge?.close();
  });
  const disposeOurs = async () => {
    if (!sessionUri || !c1?.client || record.dispose) return record.dispose ?? null;
    record.dispose = await disposeSession(c1.client, sessionUri);
    ctx.check(`${PREFIX}-c2-dispose`, 'disposeSession succeeds', record.dispose.ok ? 'disposed' : `error ${record.dispose.error.code ?? ''} ${record.dispose.error.message}`, record.dispose.ok, 'session.json#dispose');
    return record.dispose;
  };
  ctx.preStop = disposeOurs;

  ctx.versions.vscode = gates.version.version;
  ctx.versions.ahpPackage = packageVersion();
  recordGates(ctx, PREFIX, gates);
  const pwsh = findOnPath('pwsh');
  ctx.check(`${PREFIX}-pwsh-on-path`, 'recorded (absent until owner step 9)', pwsh.length ? 'on PATH' : 'not on PATH', true);
  launcherBefore = launcherTarget(vscode.installRoot);
  await safetyBefore(ctx, { defaultUserDataDir: vscode.userData.dir });
  record.account = { binding: opts.account, expectedFrom: expectation.source, confirmation: 'not yet' };
  ctx.check(`${PREFIX}-account-expected`, 'the owner gave the expected personal login before the run (value never recorded)', `given (${expectation.source})`, true, 'session.json#account');

  try {
    c1 = await runC1(ctx, { prefix: PREFIX, account: opts.account, clientId: clientIdFor('P0'), vscode, readyTimeoutMs: opts.readyTimeoutS * 1000, stallLimitMs: opts.stallS * 1000, requestTimeoutMs: opts.sessionTimeoutS * 1000, acceptedTermsIds: opts.acceptedTermsIds, agentFolderEnv: Boolean(opts.agentFolderEnv) });
    if (c1.status === 'prompt') relayed = c1.prompt;
    if (c1.status !== 'ready') throw new Error(`C1 ended with ${c1.status}`);

    // Token bridge (rendezvous file; pairing code as the fallback) and C1 step 7.
    const pr = pickProtectedResource(c1.root, PROVIDER);
    if (!pr) throw new Error(`no protected resource listed for ${PROVIDER}; cannot authenticate`);
    const scopes = pr.scopes?.length ? pr.scopes : DEFAULT_GITHUB_SCOPES;
    record.protectedResource = { resource: pr.resource, scopesListed: pr.scopes, scopesRequested: scopes, scopesSource: pr.scopes?.length ? 'AgentInfo.protectedResources' : 'DEFAULT_GITHUB_SCOPES (Unverified)', resourcesListed: pr.count };
    bridge = await startTokenBridgeListener({ scopes, timeoutMs: opts.bridgeTimeoutS * 1000, rendezvous: { file: BRIDGE_REQUEST_FILE, runId: ctx.runId } });
    const bridgeStarted = Date.now();
    record.bridge = { scopesRequested: scopes, rendezvous: { requestFile: scrubForEvidence(BRIDGE_REQUEST_FILE), earlierRequestFile: bridge.earlierRequest?.state ?? 'none' }, helper: null };
    console.log('\n  Owner: click "Send token" in the VS Code pop-up.');
    console.log('  (No pop-up? In the bridge window run "co-team PoC: Send GitHub token to runner" and paste the code on the next line.)');
    console.log(bridge.pairingCode);
    console.log('');
    const pairedSoon = await Promise.race([bridge.paired, bridge.token.then(() => true, () => false), new Promise((r) => setTimeout(() => r(false), OPEN_HELPER_AFTER_S * 1000).unref())]);
    if (!pairedSoon && !opts.noOpenHelper) {
      try {
        const opened = openBridgeHelper(vscode.cli);
        record.bridge.helper = { opened: true, afterS: OPEN_HELPER_AFTER_S, command: scrubForEvidence(opened.command) };
        console.log(`  No bridge answered within ${OPEN_HELPER_AFTER_S} s: opened the bridge window. Click "Send token" there when it asks.`);
      } catch (e) {
        record.bridge.helper = { opened: false, error: firstLine(e) };
        console.log(`  Could not open the bridge window (${firstLine(e)}); open it yourself: code --extensionDevelopmentPath="${BRIDGE_EXTENSION_DIR}"`);
      }
    } else {
      record.bridge.helper = { opened: false, reason: pairedSoon ? 'a bridge paired first' : '--no-open-helper' };
    }
    try {
      delivered = await bridge.token;
    } finally {
      record.bridge.events = bridge.events;
      record.bridge.waitedMs = Date.now() - bridgeStarted;
    }
    record.bridge.scopesGranted = delivered.scopes;
    ctx.check(`${PREFIX}-bridge-token`, 'token received over the one-time pipe, held in memory only; the request file removed', `received after ${Math.round(record.bridge.waitedMs / 1000)} s; scopes granted ${delivered.scopes?.join(', ') ?? 'not reported'}; bridge window ${record.bridge.helper?.opened ? 'opened by the runner' : 'not opened by the runner'}`, true, 'session.json#bridge');

    // Account guard: the label VS Code reports, shown on this terminal only, against the expectation.
    guard = checkBridgeAccount({ expected: expectation, delivered });
    for (const l of terminalLines({ expected: expectation, check: guard })) console.log(l);
    if (!guard.ok) {
      delivered = null;
      guardStopped = true;
      record.account = { ...record.account, confirmation: 'not confirmed', reason: guard.reason };
      ctx.check(`${PREFIX}-account-confirmed`, `the token's GitHub account (VS Code's label) equals the owner's expected personal login; provider ${ALLOWED_AUTH_PROVIDER}`, `NOT confirmed: ${guard.reason}; token dropped before authenticate`, false, 'session.json#account');
      throw new Error(`account guard: ${guard.reason}`);
    }
    account = confirmAccount({ expected: expectation, check: guard });
    guard = null;
    record.account = { binding: opts.account, ...account.evidence };
    ctx.check(`${PREFIX}-account-confirmed`, `the token's GitHub account (VS Code's label) equals the owner's expected personal login; provider ${ALLOWED_AUTH_PROVIDER}`, `confirmed by owner (${account.evidence.loginHash}, expected from ${expectation.source})`, true, 'session.json#account');

    // The host tree again, just before sign-in: from here on the host holds the owner's token.
    record.treeBeforeSignIn = c1.refreshTree('before sign-in');
    once = delivered;
    delivered = null;
    const auth = await c1.authenticate({
      resource: pr.resource,
      account,
      tokenProvider: async () => {
        const t = once;
        once = null;
        if (!t) throw new Error('token already used');
        return t;
      },
    });
    once = null;
    if (!auth.ok) throw new Error('authenticate failed');
    if ((relayed = c1.checkPrompt())) throw new Error('terms or a prompt appeared');

    // The model list after sign-in (bounded wait; never blocking) and, in that root state, the plan.
    const models = await waitForModels(c1.client, { provider: PROVIDER, timeoutMs: opts.modelsTimeoutS * 1000 });
    record.modelsAfterAuth = { outcome: models.outcome, waitedMs: models.waitedMs, models: models.models, catalogStatusBefore: models.statusBefore, catalogStatusAfter: models.statusAfter, actions: models.actions.slice(0, 50), error: models.error ?? null };
    record.modelsListed = models.models;
    ctx.out.writeJson('root-state-after-auth.json', { modelsWait: { outcome: models.outcome, waitedMs: models.waitedMs, catalogStatusBefore: models.statusBefore, catalogStatusAfter: models.statusAfter }, ...summarizeRoot(models.root) });
    ctx.check(`${PREFIX}-models-after-auth`, `the ${PROVIDER} model list after sign-in, waiting up to ${opts.modelsTimeoutS} s for root/agentsChanged (recorded, not blocking)`, `${models.models.length} models after ${models.waitedMs} ms (${models.outcome}); ${MODEL_CATALOG_STATUS_KEY(PROVIDER)} ${models.statusBefore ?? 'absent'} -> ${models.statusAfter ?? 'absent'}`, models.models.length ? true : 'inconclusive', 'root-state-after-auth.json');
    const plan = inspectPlanSignals({ root: models.root, authResult: auth.result });
    account.recordPlan(plan);
    record.account.plan = { plan: plan.plan, pooledOrEnterprise: plan.pooledOrEnterprise, signals: plan.signals, lookedAt: plan.lookedAt };
    ctx.check(`${PREFIX}-account-plan`, 'a plan or account type the host exposes after sign-in is recorded; a pooled or enterprise-managed account stops the run',
      plan.pooledOrEnterprise ? `refused: ${plan.reason}` : plan.plan ? `plan ${plan.plan} (${plan.signals.length} signals)` : `not exposed by the host (looked at: ${plan.lookedAt.join(', ')}); ${record.modelsListed.length} ${PROVIDER} models listed`,
      plan.pooledOrEnterprise ? false : plan.plan ? true : 'inconclusive', 'session.json#account.plan');
    if (plan.pooledOrEnterprise) {
      guardStopped = true;
      record.account.confirmation = 'revoked by the plan check';
      record.account.reason = plan.reason;
      throw new Error(`account guard: ${plan.reason}`);
    }
    // What could approve a call without asking (values recorded, unchanged by the runner).
    record.autoApproveConfig = configValues(models.root, AUTO_APPROVE_KEYS);

    // C2.
    const first = await resolveConfig(c1.client, { provider: PROVIDER, workingDirectory });
    const iso = chooseIsolation(first.schema);
    const second = iso ? await resolveConfig(c1.client, { provider: PROVIDER, workingDirectory, config: { [iso.key]: iso.value } }) : first;
    const config = createConfigFrom(second.values, second.schema, iso ? { [iso.key]: iso.value } : {});
    record.resolve = { first: { schema: summarizeSchema(first.schema), values: first.values }, second: iso ? { schema: summarizeSchema(second.schema), values: second.values } : null, isolation: iso, configSent: config };
    ctx.check(`${PREFIX}-c2-resolve-config`, 'resolveSessionConfig returns a schema; folder isolation key found', `${Object.keys(first.schema?.properties ?? {}).length} keys; isolation ${iso ? `${iso.key}=${iso.value}` : 'no key in schema'}`, iso ? true : 'inconclusive', 'session.json#resolve');

    const progressToken = deterministicUuid(`${ctx.runId}:progress:1`);
    const made = await createSessionWithCandidates(c1.client, {
      sessionId,
      provider: PROVIDER,
      workingDirectories: [workingDirectory],
      config,
      activeClient: { clientId: clientIdFor('P0'), displayName: 'co-team PoC', tools: [] },
      progressToken,
      readyTimeoutMs: opts.sessionTimeoutS * 1000,
      account,
    });
    if (made.accepted) {
      sessionUri = made.uri;
      record.sessionUri = made.uri;
    }
    const created = made.result;
    record.sessionAddress = { accepted: made.accepted, attempts: made.attempts, stoppedOn: made.stoppedOn ?? null, sessions: made.sessions };
    record.create = created ? { ok: created.ok, created: created.created, lifecycle: created.lifecycle ?? null, createError: created.createError ?? null, subscribeError: created.subscribeError ?? null, creationError: created.creationError ?? null, actions: created.tracker.actions.slice(0, 200), rejected: created.tracker.rejected, progressToken: 'set' } : null;
    const tried = made.attempts.map((a) => `${a.form}: ${a.created ? 'accepted' : `rejected ${a.createError?.code ?? ''} ${a.createError?.message ?? ''}`.trim()}`).join('; ');
    ctx.check(`${PREFIX}-c2-session-address`, `createSession accepts one of the address forms ${SESSION_URI_FORMS.map((f) => f.form).join(', ')} (tried in that order; a rejection creates no session)`, made.accepted ? `accepted ${made.accepted}; ${tried}` : `none accepted; ${tried || 'nothing tried'}`, Boolean(made.accepted), 'session.json#sessionAddress');
    if (!made.accepted) throw new Error('no session address form was accepted');
    ctx.check(`${PREFIX}-c2-one-session`, 'exactly one session added by this run (listSessions before and after), carrying our UUID; otherwise no turn', made.sessions.exactlyOne ? `1 added (${made.sessions.listedBefore} listed before, ${made.sessions.listedAfter} after)` : `not exactly one: added ${made.sessions.added.length}${made.sessions.listError ? `; listSessions error ${made.sessions.listError.code ?? ''} ${made.sessions.listError.message}` : ''}`, made.sessions.exactlyOne, 'session.json#sessionAddress.sessions');
    if (!made.sessions.exactlyOne) throw new Error('not exactly one session; no turn is sent');
    ctx.check(`${PREFIX}-c2-session-ready`, 'createSession reaches session/ready', created.ok ? 'ready' : `not ready: ${JSON.stringify(created.subscribeError ?? created.creationError ?? created.lifecycle)}`, created.ok, 'session.json#create');
    if (!created.ok) throw new Error('session not ready');

    const mode = effectiveApprovalMode(created.tracker.state, second.values);
    const manual = isManualApproval(mode.value, created.tracker.state?.config?.schema, second.schema);
    record.approval = { effectiveApprovalMode: mode, manual, availableApprovalModes: created.tracker.state?.config?.values?.availableApprovalModes ?? second.values?.availableApprovalModes ?? null, sessionConfigValues: created.tracker.state?.config?.values ?? null };
    ctx.check(`${PREFIX}-c2-approval-manual`, `effectiveApprovalMode is ${MANUAL_APPROVAL_VALUES.join(' or ')}, or a value the host's schema labels manual (safety rule 4)`, `${mode.value ?? 'absent'} (${mode.source}); ${manual.basis}`, manual.manual, 'session.json#approval');
    if (!manual.manual) throw new Error('approval mode not verified as manual; stopping before any turn (safety rule 4)');

    const chatUri = await defaultChatOf(created.tracker);
    record.chat = chatUri ? 'default chat found' : 'no chat';
    if (!chatUri) throw new Error('the session has no default chat');

    // C3 with C4.
    const policy = makeC4Policy({ shellAllowlist: SHELL_ALLOWLIST, worktree: DEMO_REPO_DIR, allowEdits: false, maxApprovalsPerCommand: 1, readContent: async (uri) => (await c1.client.resourceRead({ uri, encoding: 'utf-8' })).data });
    console.log('  sending the turn');
    turn = await runTurn(c1.client, { chatUri, turnId: turnIdFor(ctx.runId, 1), text: TURN_TEXT, policy, budget, timeoutMs: opts.turnTimeoutS * 1000, account });
    ctx.turns = budget.used;
    const usage = turn.usage.at(-1) ?? turn.turnUsage ?? null;
    ctx.tokens = { input: usage?.inputTokens ?? 0, output: usage?.outputTokens ?? 0 };
    ctx.check(`${PREFIX}-c3-turn-complete`, 'the turn ends with chat/turnComplete', `${turn.end.type}${turn.turnState ? `, state ${turn.turnState}` : ''} after ${turn.ms} ms`, turn.end.type === 'chat/turnComplete', 'turn.json');
    const approvals = turn.decisions.filter((d) => d.approve);
    const badApproval = approvals.find((d) => d.rule !== 'shell-allowlist-exact' || !SHELL_ALLOWLIST.includes(d.command) || STANDING_GRANT_PREFIXES.some((p) => String(d.selectedOptionId ?? '').startsWith(p)));
    ctx.check(`${PREFIX}-c4-only-allowlisted`, 'at most one approval, for the exact command, with no standing grant; everything else denied', `${approvals.length} approved, ${turn.decisions.length - approvals.length} denied${turn.autoConfirmed.length ? `, ${turn.autoConfirmed.length} auto-confirmed by the host (${[...new Set(turn.autoConfirmed.map((a) => a.confirmed))].join(', ')})` : ''}`, approvals.length <= 1 && !badApproval, 'turn.json#decisions');
    const shell = detectPowerShell(turn);
    record.shell = shell;
    ctx.check(`${PREFIX}-shell-recorded`, 'which shell ran is recorded', shell.edition ? `${shell.edition} ${shell.version} (from ${shell.source}; ${shell.basis})` : 'not determined', shell.edition ? true : 'inconclusive', 'session.json#shell');
    const model = usage?.model ?? null;
    record.model = { usageModel: model, fromUsageActions: turn.usage.map((u) => u.model ?? null) };
    ctx.check(`${PREFIX}-model-recorded`, "the run's model id from usage.model", model ?? 'absent', model ? true : 'inconclusive', 'session.json#model');
    appendUsage({ experiment: 'P0', step: 8, runId: ctx.runId, binding: 'dedicated', account: opts.account, session: sessionId, turn: turn.turnId, model, inputTokens: usage?.inputTokens ?? null, outputTokens: usage?.outputTokens ?? null, cacheReadTokens: usage?.cacheReadTokens ?? null, recordedAt: new Date().toISOString() });
    ctx.out.writeJson('turn.json', turn);
  } catch (e) {
    ctx.errors.push({ step: 8, error: firstLine(e) });
    if (!relayed && !guardStopped) ctx.check(`${PREFIX}-step`, 'step 8 completes', `stopped: ${firstLine(e)}`, false);
  } finally {
    await disposeOurs().catch(() => {});
    relayed ??= c1?.checkPrompt?.() ?? null;
    await ctx.emergencyStop?.(relayed ? 'terms or prompt' : 'end of step 8');
    ctx.dropSecrets();
  }

  const code = await finalize();
  if (guardStopped) {
    console.log(`\nThe account guard stopped the run (exit ${ACCOUNT_GUARD_EXIT.notConfirmed}): ${record.account?.reason ?? 'account not confirmed'}.`);
    console.log('Only the owner\'s personal GitHub account may be used. Owner: sign the personal account in to VS Code (or check the expected login), then ask the operator to re-run step 8.');
  }
  if (relayed) {
    console.log('\nThe agent host showed terms or is waiting for input. Nothing was answered and the host was stopped.');
    console.log(relayText(relayed));
    console.log('\nOwner: decide on the text above (see P0 step 6); the runner never answers it.');
    if (relayed.terms) console.log(`If you accept exactly this terms text, the operator re-runs with --owner-accepted-terms ${relayed.terms.id}.`);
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
