// One signed-in step with one session and its turns, as P0 step 8 (poc/preflight/p0-step8.mjs)
// and the file-change run (poc/preflight/p0-file-change.mjs) run it. Moved here from
// p0-step8.mjs on 2026-11-29 so both scripts pass the same gates, guards and clean-up:
//
//   refuse before anything starts: no expected login (exit 5); the credit ledger would exceed the
//   ceiling (exit 6); the live gates (runner outside VS Code, the real %LOCALAPPDATA%, installed
//   build, VS Code 1.148.0 or later, HOST_CLI flags; demo repository present and clean; the step's
//   own gates) (exit 2);
//   run guard (lib/cleanup.mjs) from the moment the run folder exists;
//   safety before; C1 steps 1 to 6; the token bridge (one click); the account guard (exit 4);
//   C1 step 7; the model list; the plan check after sign-in (exit 4);
//   C2, the turns (C3 with the step's C4 policy) and their checks (lib/session-flow.mjs), with the
//   ledger gate before every turn (exit 6), the plan check and the cost after every turn;
//   disposeSession; the host stopped by PID; the step's own finish (for the file change: the
//   restore of the target); the demo repository checked; safety after; a ledger row; run.json,
//   checks.json, token scans.
//
// A step is a definition object (see runSignedInStep); everything step-specific lives there.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  ACCOUNT_GUARD_EXIT, ALLOWED_AUTH_PROVIDER, EXPECTED_LOGIN_FILE, PRO_PREMIUM_ENTITLEMENT, checkBridgeAccount, confirmAccount, describeExpectation, inspectPlanSignals, readExpectedLogin, terminalLines,
} from './account-guard.mjs';
import { describeGatesAndC1, liveGates, recordGates, refuse, relayText, runC1 } from './c1.mjs';
import { installRunGuard } from './cleanup.mjs';
import { COPILOT_PROVIDER, MODEL_CATALOG_STATUS_KEY, clientIdFor, pickProtectedResource, summarizeRoot, waitForModels } from './client.mjs';
import { findOnPath, run } from './exec.mjs';
import { checkAccountBinding, hostPaths, launcherTarget, resolveVscode } from './host.mjs';
import {
  BudgetGateError, LEDGER_EXIT, NANO_AIU_PER_CREDIT, POC_CREDIT_CEILING, appendLedgerRow, describeGate, ledgerFile, ledgerGate, ledgerRowFor, parseCreditCeiling,
} from './ledger.mjs';
import { DEMO_REPO_DIR, EVIDENCE_DIR, POC_DIR, USER_COPILOT_DIR } from './paths.mjs';
import { reportWait } from './progress.mjs';
import { appendUsage, dropEmptyRawDir, finishRun, firstLine, safetyAfter, safetyBefore, scrubForEvidence, startRun } from './runner.mjs';
import {
  MANUAL_APPROVAL_VALUES, READY_GRACE_MS, SESSION_URI_FORMS, TurnBudget, chooseIsolation, createConfigFrom, deterministicUuid, disposeSession, resolveConfig, sessionIdFor, summarizeSchema, turnIdFor,
} from './session.mjs';
import { runSessionFlow } from './session-flow.mjs';
import { BRIDGE_EXTENSION_DIR, BRIDGE_REQUEST_FILE, DEFAULT_GITHUB_SCOPES, OPEN_HELPER_AFTER_S, openBridgeHelper, startTokenBridgeListener } from './token-bridge-listener.mjs';

/** `copilotcli` on 1.148.0 (P0 step 6, run 20261129T145444Z-P0-4), not the plan's `copilot`. */
export const PROVIDER = COPILOT_PROVIDER;
/** Root configuration keys that decide whether a call can be approved without asking (values recorded). */
const AUTO_APPROVE_KEYS = ['globalAutoApproveEnabled', 'terminalAutoApproveEnabled', 'terminalIgnoreDefaultAutoApproveRules', 'autoApprovePolicyRestricted', 'permissions'];

/** Exit codes of the signed-in step scripts. */
export const STEP_EXIT = { pass: 0, checkFailed: 1, refused: 2, ownerDecision: 3, accountGuard: ACCOUNT_GUARD_EXIT.notConfirmed, noExpectation: ACCOUNT_GUARD_EXIT.noExpectation, creditLedger: LEDGER_EXIT, interrupted: 130 };
export const EXIT_CODE_TEXT = `0 every check passed; 1 a check failed (also after a cleanup); 2 refused before anything started; 3 stopped for the owner (terms or a prompt); 4 the account guard stopped the run; 5 no expected login given (refused before anything started); ${LEDGER_EXIT} the credit ledger refused the run or a turn (refused before anything started, or before the turn); 130 interrupted (after the cleanup)`;

/** The steps every signed-in step shares, for --plan (the step inserts its own turn steps). */
export function commonSteps({ turnBudget, turnSteps = [] }) {
  return [
    'Account guard: the owner\'s expected personal login is given (machine-local file or --expected-login), else refuse with exit 5',
    `Credit ledger (poc/evidence/ledger.json): what earlier runs spent plus this run's projected turns must stay within ${POC_CREDIT_CEILING} credits (assuming 1e9 nano-AIU = 1 credit, Unverified; --credit-ceiling may lower it), else refuse with exit ${LEDGER_EXIT}`,
    'Gates: runner outside VS Code; the real %LOCALAPPDATA% (not a packaged app\'s private copy); installed build, not a staged copy; code --version >= 1.148.0; HOST_CLI flags in live code agent host --help, each described as expected; demo repository present and clean',
    'Run guard: any uncaught error, unhandled rejection or signal runs one cleanup (secrets dropped, host tree ended by recorded PID, token and request files deleted, evidence written) and exits non-zero',
    'Safety before: default registry listing; %USERPROFILE%\\.copilot snapshot',
    'C1 steps 1 to 6 (as P0 step 6), after ending any leftover host in our own folder',
    `Token bridge: serve a one-time named pipe; write the request file the bridge polls; the owner clicks "Send token" in VS Code; after ${OPEN_HELPER_AFTER_S} s without a bridge, open the bridge window (unless --no-open-helper); the pairing code is the fallback`,
    `Account guard: show the label VS Code reports on the terminal; continue only if it equals the expected login and came from the ${ALLOWED_AUTH_PROVIDER} provider, else stop with exit 4 before authenticate`,
    `C1 step 7: record the host tree again, then authenticate with the bridge token for the ${COPILOT_PROVIDER} protected resource`,
    `Wait up to 30 s for the ${COPILOT_PROVIDER} model list (root/agentsChanged; run P0-8 listed 17 models 595 ms after sign-in while the catalogue status ${MODEL_CATALOG_STATUS_KEY(COPILOT_PROVIDER)} still said pending)`,
    'Account guard: in that root state, record a plan or account type if the host exposes one; a pooled or enterprise-managed account stops the run (exit 4) before any session',
    `C2: resolveSessionConfig (twice: discover keys, then with the folder isolation key); listSessions; createSession, awaited, then subscribe, trying the address forms ${SESSION_URI_FORMS.map((f) => f.form).join(', ')} in that order with one UUID until the host accepts one (1.148.0 accepted copilotcli:/<uuid>, run P0-8)`,
    `C2: the session is ready, or provisional: still creating after a ${READY_GRACE_MS / 1000} s grace (--ready-grace) with an empty default chat, as 1.148.0 keeps a new session until its first turn (verified by run P0-9); session/creationFailed stops the run; subscribe the default chat`,
    'C2: effectiveApprovalMode must be manual; listSessions must show no session that is not ours and was not listed before (ours may be absent while provisional); otherwise no turn',
    ...turnSteps,
    `Before the turn: the credit ledger again (with what this run has spent so far); after it: the plan from the quota snapshots of chat/usage _meta (premium entitlement ${PRO_PREMIUM_ENTITLEMENT}, not unlimited = consistent with Copilot Pro; otherwise inconclusive and no further turn), and the cost (tokens per model call, nano-AIU, context attribution)`,
    `After the turn: listSessions shows exactly one session added, ours (a finding); record usage.model and whether the reply carries the demo repository's PROJ- canary (observation); append poc/evidence/usage.jsonl (turn budget ${turnBudget})`,
    'disposeSession; stop the host (supervisor by PID, then every recorded process by PID, verified); delete the token file; the step\'s own finish; check the demo repository is unchanged',
    'Throughout: any wait longer than 10 s prints a progress line about every 15 s; the host\'s ping requests get a null result (counted)',
    'Safety after (a %USERPROFILE%\\.copilot process log of a live process outside our tree is an observation); one row in poc/evidence/ledger.json; token scans; run.json and checks.json',
  ];
}

export function parseStepArgs(argv) {
  const opts = { account: 'individual', readyTimeoutS: 300, bridgeTimeoutS: 600, sessionTimeoutS: 600, turnTimeoutS: 300, modelsTimeoutS: 30, readyGraceS: READY_GRACE_MS / 1000, stallS: 20, acceptedTermsIds: [], creditCeiling: POC_CREDIT_CEILING };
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
    else if (a === '--ready-grace') opts.readyGraceS = Number(argv[++i]);
    else if (a === '--stall') opts.stallS = Number(argv[++i]);
    else if (a === '--credit-ceiling') opts.creditCeiling = parseCreditCeiling(argv[++i]);
    else throw new Error(`unknown argument: ${a}`);
  }
  checkAccountBinding(opts.account);
  for (const k of ['readyTimeoutS', 'bridgeTimeoutS', 'turnTimeoutS', 'modelsTimeoutS', 'readyGraceS', 'stallS']) if (!Number.isFinite(opts[k]) || opts[k] < 0) throw new Error(`bad value for ${k}`);
  if (opts.readyGraceS > 120) throw new Error('--ready-grace is at most 120 s (a provisional session waits for its first turn, not for time)');
  return opts;
}

export const USAGE_FLAGS = '[--dry-run | --plan] [--expected-login <login>] [--owner-accepted-terms <id>]... [--owner-allows-vscode-agent-folder] [--no-open-helper] [--account individual] [--credit-ceiling <credits, at most 600>] [--ready-timeout 300] [--bridge-timeout 600] [--models-timeout 30] [--ready-grace 5] [--turn-timeout 300] [--stall 20]';

const packageVersion = () => {
  try {
    return JSON.parse(readFileSync(path.join(POC_DIR, 'node_modules', '@microsoft', 'agent-host-protocol', 'package.json'), 'utf8')).version;
  } catch {
    return null;
  }
};

export const demoStatus = () => {
  const r = run('git', ['-C', DEMO_REPO_DIR, 'status', '--porcelain']);
  return { ok: r.ok, clean: r.ok && r.stdout.trim() === '', lines: r.stdout.trim() ? r.stdout.trim().split(/\r?\n/).length : 0, paths: r.stdout.trim() ? r.stdout.trim().split(/\r?\n/).map((l) => l.slice(3)) : [] };
};

/** The demo repository's project canary (PROJ-<nonce>) from its AGENTS.md, or null. */
export function projectCanary(dir = DEMO_REPO_DIR) {
  try {
    return /\bPROJ-[0-9a-f]{6,32}\b/.exec(readFileSync(path.join(dir, 'AGENTS.md'), 'utf8'))?.[0] ?? null;
  } catch {
    return null;
  }
}

const configValues = (root, keys) => Object.fromEntries(keys.map((k) => [k, root?.config?.values?.[k] ?? { notSet: true, schemaDefault: root?.config?.schema?.properties?.[k]?.default ?? null }]));

/** The run's model: usage.model of the newest P0 step 8 run.json that recorded one (P0-9: claude-sonnet-5.5). */
export function recordedRunModel(evidenceDir = EVIDENCE_DIR) {
  try {
    const dir = path.join(evidenceDir, 'preflight');
    for (const runId of readdirSync(dir).filter((d) => /-P0-\d+$/.test(d)).sort().reverse()) {
      try {
        const r = JSON.parse(readFileSync(path.join(dir, runId, 'run.json'), 'utf8'));
        if (r.model && (r.steps ?? []).includes(8)) return { model: r.model, runId };
      } catch {
        // no run.json there
      }
    }
  } catch {
    // no evidence folder
  }
  return null;
}

function printDryRun(def, vscode, opts, expectation, gate) {
  const paths = hostPaths(opts.account);
  const wd = pathToFileURL(DEMO_REPO_DIR).href;
  console.log(`${def.title} dry run (${opts.account}: the owner's personal Copilot Pro account): nothing is spawned, connected or written. Turn budget ${def.turnBudget}.\n`);
  console.log(`Before anything: ${describeExpectation(expectation)}`);
  console.log(`  sources: --expected-login <login>, or the machine-local file ${EXPECTED_LOGIN_FILE} (one line, outside the repository)`);
  console.log(`Credit ledger, before anything (exit ${LEDGER_EXIT} if refused): ${describeGate(gate)}`);
  console.log(`  the ledger is poc/evidence/ledger.json (one row per real run); the projection per turn is the largest turn in the ledger or ${(def.projectedTurnNanoAiu / NANO_AIU_PER_CREDIT).toFixed(1)} credits, whichever is larger`);
  for (const l of describeGatesAndC1(vscode, paths, { agentFolderEnv: Boolean(opts.agentFolderEnv) })) console.log(l);
  for (const l of def.dryRunGateLines?.() ?? []) console.log(l);
  console.log('Run guard: uncaught exception, unhandled rejection, SIGINT, SIGTERM, SIGBREAK -> one cleanup (drop token and label, disposeSession if the host answers, end the host tree by recorded PID, verify, delete the token and request files, write cleanup.json, run.json, checks.json), then exit non-zero');
  for (const l of def.dryRunGuardLines?.() ?? []) console.log(l);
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
  console.log(`Account guard: in that root state a plan or account type is recorded; a pooled or enterprise-managed one: stop, exit ${ACCOUNT_GUARD_EXIT.notConfirmed} (the 1.148.0 host exposed none there in P0-6, P0-8 and P0-9)`);
  console.log(`C2: resolveSessionConfig { provider: '${PROVIDER}', workingDirectory: '${wd}' }, then again with { <isolation key>: 'folder' or target: 'workspace' }`);
  console.log(`    listSessions; then for each address form in order, ${SESSION_URI_FORMS.map((f) => f.form.replace('<provider>', PROVIDER)).join(', ')} (one UUID from the run id; ${PROVIDER}:/<uuid> is the form 1.148.0 accepted, run 20261129T193715Z-P0-8):`);
  console.log(`      createSession { channel: <address>, provider: '${PROVIDER}', workingDirectories: ['${wd}'], config: <resolved values without read-only and approval keys + isolation>,`);
  console.log(`                      activeClient: { clientId: '${clientIdFor('P0')}', displayName: 'co-team PoC', tools: [] }, progressToken }, awaited; rejected with -32001 or -32602: next form; any other answer ends the loop`);
  console.log('      accepted: the session URI is handed to the run guard at once, so any later failure or Ctrl-C disposes it');
  console.log('      then subscribe { channel: <accepted address> }: lifecycle ready -> go on; failed or session/creationFailed -> stop (disposeSession, stop the host)');
  console.log(`      lifecycle creating -> wait at most ${opts.readyGraceS} s (--ready-grace) for session/ready or session/creationFailed; still creating, with a default chat`);
  console.log('        that has no turn and no active turn -> provisional (check -c2-session-provisional): the 1.148.0 host keeps a new session so, unlisted, until its first turn (verified by run 20261129T202203Z-P0-9)');
  console.log("    subscribe the session's default chat (SessionState.defaultChat; a URI the host chooses)");
  console.log("    record the session's customizations (those from %USERPROFILE%\\.copilot, outside the host's COPILOT_HOME, as an observation), server tools and config schema (session-config-schema.json)");
  console.log(`    effectiveApprovalMode must be ${MANUAL_APPROVAL_VALUES.join(' or ')}, or a value the host's schema labels "Manual ..." (1.148.0: 'default', "Manual permissions"); otherwise disposeSession, stop the host, fail (safety rule 4)`);
  console.log('    listSessions again: no session that is not ours and was not listed before (ours may be absent while provisional, or present); any such session -> stop, no turn');
  console.log(`Credit ledger before the turn: the same gate, adding what this run has spent so far; refused -> no turn, exit ${LEDGER_EXIT}`);
  console.log(`C3: dispatch chat/turnStarted { turnId: <uuid>, message: { text, origin: { kind: 'user' } } } on the default chat (no model; the host default is the run's model${def.expectedModel ? `, recorded as ${def.expectedModel}` : ''})`);
  for (const l of def.dryRunTurnLines(opts)) console.log(l);
  console.log('    session/ready expected during the turn; its time after chat/turnStarted is recorded (check -c2-session-ready, failed if the session is still creating when the turn ends)');
  console.log('    the session failing, or effectiveApprovalMode leaving manual when it becomes ready, cancels the turn at once (chat/turnCancelled)');
  console.log(`    turn timeout ${opts.turnTimeoutS} s, then chat/turnCancelled`);
  console.log(`    calls the host runs without asking (confirmed 'not-needed' or 'setting') are recorded and counted: C4 decides only what the host asks about (run P0-9: the host ran a read-only PowerShell command under "Manual permissions" without asking)`);
  console.log(`After the turn: the plan from the quota snapshots of chat/usage _meta (host-specific): premium_interactions entitlement ${PRO_PREMIUM_ENTITLEMENT}, not unlimited -> consistent with Copilot Pro (check -account-plan-after-turn); anything else -> inconclusive, and no further turn in this run`);
  console.log('    the cost: tokens per model call (input, cached, output), the cost field, copilotUsage.totalNanoAiu and the context attribution (check -turn-cost; run.json#cost; one ledger row at the end)');
  console.log("    whether the reply carries the PROJ- canary of the demo repository's AGENTS.md (check -project-canary, an observation: the instruction is advisory)");
  for (const l of def.dryRunAfterTurnLines?.(opts) ?? []) console.log(l);
  console.log('After the turn: listSessions shows exactly one session added since before createSession, and it is ours (a finding, the turn has been sent)');
  console.log(`Then: disposeSession { channel: <session> }; stop the host; ${def.dryRunFinishLine ?? 'git status --porcelain of the demo repository must be empty'}`);
  console.log("Throughout: a wait longer than 10 s (host readiness, bridge, models, any request, the turn) prints '... waiting for <what>: <n> s so far (at most <m> s)' about every 15 s; the host's ping requests get a null result, counted in c1-host.json#traffic.pings");
  console.log(`Exit codes: ${EXIT_CODE_TEXT}`);
  return 0;
}

/**
 * Runs one signed-in step. def: { script, prefix, title, steps, turnBudget, projectedTurnNanoAiu,
 * stepsText (for --plan), dryRunTurnLines(opts), dryRunGateLines?(), dryRunGuardLines?(),
 * dryRunAfterTurnLines?(opts), dryRunFinishLine?, expectedModel?, gates?() -> reasons[],
 * prepare?({ ctx, record }) after the safety records, before C1, turn({ ctx, c1, record, opts }) -> {
 * text, policy, allowlist?, c4Check?, afterTurn? }, afterFlow?({ ctx, turn, record, prefix }) for
 * the step's own checks, finishFirst?({ ctx, record }) before the demo check (both paths: the
 * normal end and the run guard's cleanup), usageExtra?(record) }. Returns the exit code.
 */
export async function runSignedInStep(def, argv = process.argv.slice(2)) {
  const { script: SCRIPT, prefix: PREFIX } = def;
  let opts;
  try {
    opts = parseStepArgs(argv);
  } catch (e) {
    return refuse(SCRIPT, [firstLine(e)]);
  }
  if (opts.help) {
    console.log(`Usage: node poc/preflight/${SCRIPT} ${USAGE_FLAGS}`);
    console.log(`  The expected personal login: --expected-login, or one line in ${EXPECTED_LOGIN_FILE}.`);
    console.log(`  Exit codes: ${EXIT_CODE_TEXT}.`);
    return 0;
  }
  if (opts.plan) {
    console.log(`${def.title} (docs/12). Turn budget ${def.turnBudget}.`);
    def.stepsText.forEach((s, i) => console.log(`  ${String(i + 1).padStart(2)}  ${s}`));
    return 0;
  }
  // The account guard's expectation comes first: without it nothing starts (exit 5).
  const expectation = readExpectedLogin({ cliLogin: opts.expectedLogin ?? null });
  const vscode = resolveVscode();
  const gateArgs = { file: ledgerFile(), ceilingCredits: opts.creditCeiling, floorNanoAiu: def.projectedTurnNanoAiu };
  const startGate = ledgerGate({ ...gateArgs, turns: def.turnBudget });
  if (opts.dryRun) return printDryRun(def, vscode, opts, expectation, startGate);
  if (!expectation.ok) {
    console.error(`${SCRIPT}: refused by the account guard; nothing was started.`);
    for (const r of expectation.reasons) console.error(`  - ${r}`);
    console.error(`  Owner: write your PERSONAL GitHub login (never the job's account) as the only line of ${EXPECTED_LOGIN_FILE}, or give it with --expected-login.`);
    return ACCOUNT_GUARD_EXIT.noExpectation;
  }
  // The credit ledger: nothing starts when this run's turns would cross the ceiling (exit 6).
  if (!startGate.ok) {
    console.error(`${SCRIPT}: refused by the credit ledger; nothing was started.`);
    console.error(`  - ${describeGate(startGate)}`);
    return LEDGER_EXIT;
  }
  const gates = liveGates(vscode);
  const demoBefore = demoStatus();
  if (!demoBefore.clean) gates.reasons.push('the demo repository at %USERPROFILE%\\.ct\\poc\\demo is missing or not clean (run node poc\\demo\\generate.mjs)');
  for (const r of def.gates?.() ?? []) gates.reasons.push(r);
  if (gates.reasons.length) return refuse(SCRIPT, gates.reasons);

  const ctx = startRun({ experiment: 'P0', group: 'preflight', steps: def.steps, account: opts.account, route: 'dedicated' });
  console.log(`P0 run ${ctx.runId}, ${def.title} (${opts.account})`);

  // Before every turn: the ledger again, with what this run has spent so far.
  const budget = new TurnBudget(def.turnBudget, { gate: () => ledgerGate({ ...gateArgs, turns: 1, extraNanoAiu: ctx.cost?.nanoAiu ?? 0 }) });
  const sessionId = sessionIdFor(ctx.runId, 1);
  const workingDirectory = pathToFileURL(DEMO_REPO_DIR).href;
  const record = { sessionId, sessionUri: null, workingDirectory, ledgerGate: { beforeStart: { ok: startGate.ok, reason: startGate.reason, spentCredits: startGate.spentCredits, afterCredits: startGate.afterCredits, ceilingCredits: startGate.ceilingCredits } } };
  let c1 = null;
  let relayed = null;
  let sessionUri = null;
  let turn = null;
  let account = null;
  let guardStopped = false;
  let ledgerStopped = false;
  let bridge = null;
  // Secrets held while the run needs them; every cleanup path drops them (ctx.secretDroppers).
  let delivered = null;
  let once = null;
  let guard = null;
  let launcherBefore = null;

  // One finish for the normal end and for the run guard's cleanup.
  let finalizing = null;
  const finalize = () => (finalizing ??= (async () => {
    try {
      await def.finishFirst?.({ ctx, record, prefix: PREFIX });
    } catch (e) {
      ctx.check(`${PREFIX}-finish`, 'the step\'s own finish completes', `failed: ${firstLine(e)}`, false);
    }
    record.ledgerGate.beforeTurns = budget.gateResults;
    ctx.out.writeJson('session.json', record);
    const demoAfter = demoStatus();
    ctx.check(`${PREFIX}-demo-unchanged`, 'git status --porcelain of the demo repository empty after the run', demoAfter.clean ? 'clean' : `${demoAfter.lines} changed paths${demoAfter.paths.length ? ` (${demoAfter.paths.slice(0, 5).join(', ')})` : ''}`, demoAfter.clean);
    if (ctx.before) await safetyAfter(ctx, { defaultUserDataDir: vscode.userData.dir, ourPids: ctx.ourPids ?? [], sessionIds: [sessionId] });
    const launcherAfter = launcherTarget(vscode.installRoot);
    const valid = launcherBefore === launcherAfter;
    ctx.check(`${PREFIX}-S-vscode-unchanged`, 'VS Code launcher target unchanged during the run (run validity)', valid ? `unchanged (${launcherAfter})` : `${launcherBefore} -> ${launcherAfter}`, valid);
    // One ledger row per real run, written before the token scan so the scan covers it.
    try {
      const row = appendLedgerRow(ledgerRowFor(ctx, { script: SCRIPT, model: record.model?.usageModel ?? null, quota: record.planAfterTurn?.premium ?? null }));
      if (ctx.cost) ctx.cost.ledger = { row: 'appended', credits: row.credits };
      ctx.check(`${PREFIX}-ledger-row`, 'one row for this run appended to poc/evidence/ledger.json', `${row.turns} turns, ${row.modelCalls} model calls, ${row.nanoAiu} nano-AIU (${row.credits.toFixed(2)} credits if 1e9 = 1)`, true, '../../ledger.json');
    } catch (e) {
      ctx.check(`${PREFIX}-ledger-row`, 'one row for this run appended to poc/evidence/ledger.json', `not appended: ${firstLine(e)}`, false, '../../ledger.json');
    }
    const code = finishRun(ctx, { valid, exitCode: guardStopped ? ACCOUNT_GUARD_EXIT.notConfirmed : relayed ? 3 : ledgerStopped ? LEDGER_EXIT : null, extra: { ...(def.runExtra?.(record) ?? {}), model: record.model?.usageModel ?? null, sessionAddress: record.sessionAddress?.accepted ?? null, account: { confirmation: record.account?.confirmation ?? null, loginHash: record.account?.loginHash ?? null, plan: record.account?.plan?.plan ?? null, planAfterTurn: record.planAfterTurn ? { consistentWithPro: record.planAfterTurn.consistentWithPro, reason: record.planAfterTurn.reason } : null }, ledgerGate: record.ledgerGate } });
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
  ctx.check(`${PREFIX}-ledger-gate`, `the credit ledger allows this run: spent plus ${def.turnBudget} projected turn${def.turnBudget === 1 ? '' : 's'} within the ceiling (assumes 1e9 nano-AIU = 1 credit, Unverified)`, describeGate(startGate), startGate.ok, '../../ledger.json');
  const pwsh = findOnPath('pwsh');
  ctx.check(`${PREFIX}-pwsh-on-path`, 'recorded (absent until owner step 9)', pwsh.length ? 'on PATH' : 'not on PATH', true);
  launcherBefore = launcherTarget(vscode.installRoot);
  await safetyBefore(ctx, { defaultUserDataDir: vscode.userData.dir });
  record.account = { binding: opts.account, expectedFrom: expectation.source, confirmation: 'not yet' };
  ctx.check(`${PREFIX}-account-expected`, 'the owner gave the expected personal login before the run (value never recorded)', `given (${expectation.source})`, true, 'session.json#account');
  // The step's own preparation (for the file change: the restore, installed before the host starts).
  try {
    def.prepare?.({ ctx, record });
  } catch (e) {
    // Nothing has been started yet; the run ends here with its records written.
    ctx.errors.push({ step: 'prepare', error: firstLine(e) });
    ctx.check(`${PREFIX}-step`, `${def.title} completes`, `stopped before the host start: ${firstLine(e)}`, false);
    return finalize();
  }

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
    // Up to bridgeTimeoutS: a progress line about every 15 s after the first 10 s.
    const bridgeWait = reportWait(() => `the token bridge (owner: click "Send token" in the VS Code pop-up${record.bridge.helper?.opened ? '; the bridge window was opened' : ''})`, { maxMs: opts.bridgeTimeoutS * 1000 });
    ctx.secretDroppers.push(() => bridgeWait.stop());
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
      bridgeWait.stop();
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
      plan.pooledOrEnterprise ? `refused: ${plan.reason}` : plan.plan ? `plan ${plan.plan} (${plan.signals.length} signals)` : `not exposed by the host (looked at: ${plan.lookedAt.join(', ')}); ${record.modelsListed.length} ${PROVIDER} models listed; the plan is checked again after the first turn (-account-plan-after-turn)`,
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

    // C2, the first turn (C3 with C4) and the checks around them (lib/session-flow.mjs). The session
    // URI reaches the run guard as soon as createSession is accepted (P0-8: a Ctrl-C during the
    // wait disposed nothing, because the URI was set only after the whole creation step returned).
    const readContent = async (uri) => (await c1.client.resourceRead({ uri, encoding: 'utf-8' })).data;
    const spec = def.turn({ ctx, c1, record, opts, readContent });
    const flow = await runSessionFlow(ctx, {
      client: c1.client,
      prefix: PREFIX,
      record,
      sessionId,
      provider: PROVIDER,
      workingDirectory,
      config,
      resolvedValues: second.values,
      resolvedSchema: second.schema,
      activeClient: { clientId: clientIdFor('P0'), displayName: 'co-team PoC', tools: [] },
      progressToken: deterministicUuid(`${ctx.runId}:progress:1`),
      account,
      accountBinding: opts.account,
      budget,
      readyGraceMs: opts.readyGraceS * 1000,
      costFallbackNanoAiu: def.projectedTurnNanoAiu,
      onSessionUri: (uri) => {
        sessionUri = uri;
      },
      userCopilotDir: USER_COPILOT_DIR,
      userCopilotFiles: (ctx.before?.copilot?.files ?? []).map((f) => f.path),
      say: (l) => console.log(l),
      turn: { turnId: turnIdFor(ctx.runId, 1), timeoutMs: opts.turnTimeoutS * 1000, ...spec },
    });
    turn = flow.turn;
    ctx.out.writeJson('turn.json', turn);
    const cost = record.cost;
    const model = turn.usage.at(-1)?.model ?? turn.turnUsage?.model ?? null;
    record.model = { usageModel: model, fromUsageActions: turn.usage.map((u) => u.model ?? null), expected: def.expectedModel ?? null };
    const modelOk = !model ? 'inconclusive' : def.expectedModel && model !== def.expectedModel ? 'inconclusive' : true;
    ctx.check(`${PREFIX}-model-recorded`, `the run's model id from usage.model${def.expectedModel ? ` (expected ${def.expectedModel}, the host default recorded by P0 step 8)` : ''}`, model ?? 'absent', modelOk, 'session.json#model');
    // The demo repository's AGENTS.md asks for its PROJ- canary at the end of every reply (docs/12
    // canary rule; advisory). P0-9's reply carried it with no VS Code window involved.
    const canary = projectCanary();
    const inReply = Boolean(canary) && String(turn.reply ?? '').includes(canary);
    record.projectCanary = { inAgentsMd: Boolean(canary), inReply };
    ctx.check(`${PREFIX}-project-canary`, "the demo repository's AGENTS.md reaches the session: the reply carries its PROJ- canary (observation; the instruction is advisory)", canary ? (inReply ? 'present in the reply' : 'absent from the reply') : 'no PROJ- canary found in AGENTS.md', inReply ? true : 'inconclusive', 'turn.json#reply');
    appendUsage({ experiment: 'P0', step: def.steps.length === 1 ? def.steps[0] : def.steps, runId: ctx.runId, binding: 'dedicated', account: opts.account, session: sessionId, turn: turn.turnId, model, modelCalls: cost?.modelCalls ?? null, inputTokens: cost?.tokens.input ?? null, cachedTokens: cost?.tokens.cached ?? null, cacheReadTokens: cost?.tokens.cached ?? null, outputTokens: cost?.tokens.output ?? null, nanoAiu: cost?.nanoAiu ?? null, recordedAt: new Date().toISOString() });
    await def.afterFlow?.({ ctx, turn, record, prefix: PREFIX });
  } catch (e) {
    if (e instanceof BudgetGateError) ledgerStopped = true;
    // The account guard refusing a signed-in call (for example a further turn after the plan check
    // after the first turn was not consistent with Copilot Pro) stops the run with exit 4.
    if (e?.name === 'AccountGuardError' && !guardStopped) {
      guardStopped = true;
      record.account = { ...record.account, reason: firstLine(e) };
      ctx.check(`${PREFIX}-account-guard-stop`, 'the account guard lets every signed-in call of the run through', `stopped: ${firstLine(e)}`, false, 'session.json#account');
    }
    ctx.errors.push({ step: def.steps.join(','), error: firstLine(e) });
    if (!relayed && !guardStopped) ctx.check(`${PREFIX}-step`, `${def.title} completes`, `stopped: ${firstLine(e)}`, false);
  } finally {
    await disposeOurs().catch(() => {});
    relayed ??= c1?.checkPrompt?.() ?? null;
    await ctx.emergencyStop?.(relayed ? 'terms or prompt' : `end of ${def.title}`);
    ctx.dropSecrets();
  }

  const code = await finalize();
  if (guardStopped) {
    console.log(`\nThe account guard stopped the run (exit ${ACCOUNT_GUARD_EXIT.notConfirmed}): ${record.account?.reason ?? 'account not confirmed'}.`);
    console.log(`Only the owner's personal GitHub account may be used. Owner: sign the personal account in to VS Code (or check the expected login), then ask the operator to re-run ${def.title}.`);
  }
  if (ledgerStopped) console.log(`\nThe credit ledger refused the turn (exit ${LEDGER_EXIT}): see session.json#ledgerGate and poc/evidence/ledger.json.`);
  if (relayed) {
    console.log('\nThe agent host showed terms or is waiting for input. Nothing was answered and the host was stopped.');
    console.log(relayText(relayed));
    console.log('\nOwner: decide on the text above (see P0 step 6); the runner never answers it.');
    if (relayed.terms) console.log(`If you accept exactly this terms text, the operator re-runs with --owner-accepted-terms ${relayed.terms.id}.`);
  }
  return code;
}

/** Runs main() and sets the exit code, as every step script does. */
export function runMain(SCRIPT, main) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (e) => {
      console.error(`${SCRIPT}: ${firstLine(e)}`);
      process.exitCode = 1;
    },
  );
}
