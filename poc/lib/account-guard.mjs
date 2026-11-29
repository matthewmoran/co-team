// Account guard (owner constraint of 2026-11-29, docs/README.md "Owner constraints"): every
// signed-in step of the proof of concept runs on the owner's personal GitHub account (Copilot
// Pro), never on the Enterprise seat of the owner's job. Before the runner sends a GitHub token
// anywhere, it must know which account the token belongs to and the owner must have confirmed
// that it is the personal one.
//
// How it works:
//   1  The owner supplies the expected login before the run: in the machine-local file
//      EXPECTED_LOGIN_FILE (outside the repository), or with --expected-login <login> on the
//      command line. No expectation: the run is refused before anything starts (exit 5).
//   2  The token bridge (poc/token-bridge/) asks VS Code's `github` authentication provider only
//      (never `github-enterprise`), lets the owner pick the account when several are signed in,
//      and sends the account label VS Code reports along with the token, in memory only.
//   3  The runner shows that label on the terminal and compares it with the expected login
//      (case-insensitive). A mismatch, another provider or a missing label stops the run (exit 4)
//      before `authenticate`; nothing is sent to the host.
//   4  A match mints an AccountConfirmation. lib/client.mjs (authenticate) and lib/session.mjs
//      (createSession, turns) refuse to run without one, so no signed-in step can be reached
//      around the guard.
//   5  After `authenticate`, inspectPlanSignals() looks for a plan or account type in the host's
//      state; one that names a pooled (Business, Enterprise) or enterprise-managed account stops
//      the run (exit 4) before any session.
//   6  After a turn, inspectQuotaAfterTurn() reads the quota snapshots the 1.148.0 host puts in
//      the turn's `chat/usage` `_meta` (it shows nothing about the plan before the first turn).
//      A Pro-shaped premium entitlement (1,500, not unlimited) passes; anything else is
//      inconclusive and blocks every further turn of the run (recordPlanAfterTurn). This adds to
//      the guard before the turn, it replaces nothing.
//
// The login never reaches evidence, logs or the repository: both the expected login and the
// reported label are registered with the redactor (lib/evidence.mjs registerIdentifier), which
// blanks them in everything written and makes the evidence scan count any copy. Evidence records
// only "confirmed by owner" and a short keyed hash (HMAC-SHA256 with a random key kept in
// LOGIN_HASH_KEY_FILE, machine-local, never committed), so a reader of the public repository
// cannot test a guessed login against it, while runs on this machine can be compared. No extra
// call to the GitHub API is made with the owner's token.
import { createHmac, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import bindingLib from '../token-bridge/binding.js';
import { registerIdentifier } from './evidence.mjs';
import { LOCAL_POC_DIR } from './paths.mjs';

/** Exit codes of the step scripts for the guard (0 to 3 are in the scripts' headers). */
export const ACCOUNT_GUARD_EXIT = { notConfirmed: 4, noExpectation: 5 };
/** The only VS Code authentication provider a token may come from (protocol.js AUTH_PROVIDER_ID). */
export const ALLOWED_AUTH_PROVIDER = 'github';
/** Machine-local, outside the repository: one line, the owner's personal GitHub login. */
export const EXPECTED_LOGIN_FILE = path.join(LOCAL_POC_DIR, 'expected-github-login.txt');
/** Machine-local key for the login hash in evidence; created on first use; never committed. */
export const LOGIN_HASH_KEY_FILE = path.join(LOCAL_POC_DIR, 'account-hash-key');
/**
 * Shape of a github.com login: letters, digits and single hyphens, not starting or ending with a
 * hyphen, at most 39 characters (Unverified: not researched; it only makes the guard refuse).
 * Enterprise Managed User logins carry an underscore suffix and never match.
 */
export const LOGIN_SHAPE = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;

/** Confirmations minted by confirmAccount; a copy or a look-alike object is not in it. */
const minted = new WeakSet();

export class AccountGuardError extends Error {
  constructor(message, code = ACCOUNT_GUARD_EXIT.notConfirmed) {
    super(message);
    this.name = 'AccountGuardError';
    this.exitCode = code;
  }
}

/** Text of a small file written by any Windows tool: UTF-16LE or UTF-8, with or without a BOM. */
export function decodeSmallTextFile(buf) {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return buf.subarray(2).toString('utf16le');
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    const swapped = Buffer.from(buf.subarray(2));
    swapped.swap16();
    return swapped.toString('utf16le');
  }
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return buf.subarray(3).toString('utf8');
  return buf.toString('utf8');
}

/** The login lines of an expected-login file: trimmed, without empty lines and `#` comments. */
const loginLines = (text) => text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));

/**
 * Where the owner's expected login comes from. Returns { ok, login, source, file, reasons }.
 * The login is registered with the redactor at once; callers never print it through ctx.check.
 * Both sources given and different: refused. Neither: refused (exit 5).
 */
export function readExpectedLogin({ cliLogin = null, file = EXPECTED_LOGIN_FILE } = {}) {
  const reasons = [];
  let fromFile = null;
  if (existsSync(file)) {
    let lines = [];
    try {
      lines = loginLines(decodeSmallTextFile(readFileSync(file)));
    } catch (e) {
      reasons.push(`the expected-login file could not be read (${e.code ?? 'error'})`);
    }
    for (const l of lines) registerIdentifier(l);
    if (lines.length === 1) fromFile = lines[0];
    else if (lines.length > 1) reasons.push('the expected-login file must hold exactly one login (one line; lines starting with # are ignored)');
    else if (!reasons.length) reasons.push('the expected-login file is empty');
  }
  const cli = cliLogin == null ? null : String(cliLogin).trim();
  if (cli) registerIdentifier(cli);
  if (cli !== null && !cli) reasons.push('--expected-login was given without a login');
  for (const [what, v] of [['--expected-login', cli], ['the expected-login file', fromFile]]) {
    if (v && !LOGIN_SHAPE.test(v)) reasons.push(`${what} does not hold a github.com login (letters, digits and single hyphens, at most 39 characters)`);
  }
  if (cli && fromFile && cli.toLowerCase() !== fromFile.toLowerCase()) reasons.push('--expected-login and the expected-login file name different logins; give one');
  const login = cli || fromFile || null;
  if (!login && !reasons.length) reasons.push('no expected login: the owner gives the personal GitHub login in the expected-login file or with --expected-login');
  const source = cli ? 'command line (--expected-login)' : fromFile ? 'machine-local file' : null;
  return { ok: reasons.length === 0 && Boolean(login), login: reasons.length ? null : login, source, file, fileExists: existsSync(file), reasons };
}

/** What a dry run may say about the expectation: its source only, never the value. */
export function describeExpectation(exp) {
  if (exp.ok) return `account guard: expected personal login given (${exp.source}; value not shown)`;
  return `account guard: NO usable expected login (${exp.reasons.join('; ')}); a real run stops with exit ${ACCOUNT_GUARD_EXIT.noExpectation} before anything starts`;
}

function hashKey(keyFile) {
  if (existsSync(keyFile)) {
    const k = readFileSync(keyFile, 'utf8').trim();
    if (/^[0-9a-f]{64}$/.test(k)) return Buffer.from(k, 'hex');
  }
  const k = randomBytes(32);
  mkdirSync(path.dirname(keyFile), { recursive: true });
  writeFileSync(keyFile, k.toString('hex'), { encoding: 'utf8' });
  return k;
}

/** `hmac-sha256:<12 hex>` of the lowercased login, keyed with the machine-local key. */
export function loginHash(login, { keyFile = LOGIN_HASH_KEY_FILE } = {}) {
  return `hmac-sha256:${createHmac('sha256', hashKey(keyFile)).update(String(login).toLowerCase()).digest('hex').slice(0, 12)}`;
}

/**
 * Compares what the bridge delivered with the expectation. delivered: { provider, accountLabel }.
 * Returns { ok, reason, label } where label is the reported label for the terminal only.
 */
export function checkBridgeAccount({ expected, delivered }) {
  const label = typeof delivered?.accountLabel === 'string' ? delivered.accountLabel : null;
  if (label) registerIdentifier(label);
  const binding = expected?.binding ?? 'individual';
  const which = binding === 'individual' ? 'personal' : 'work';
  if (!expected?.ok || !expected.login) return { ok: false, reason: 'no expected login', label };
  if (delivered?.provider !== ALLOWED_AUTH_PROVIDER) return { ok: false, reason: `the token did not come from VS Code's ${ALLOWED_AUTH_PROVIDER} provider (reported: ${delivered?.provider ?? 'nothing'})`, label };
  if (!label) return { ok: false, reason: 'the bridge reported no account label (an older bridge?); the account cannot be confirmed', label };
  // An Enterprise Managed User login (underscore suffix) is accepted only for the enterprise
  // binding with accountKind managed-user; the personal binding keeps LOGIN_SHAPE.
  const shape = binding === 'individual' ? LOGIN_SHAPE : bindingLib.loginShapeFor(binding, expected.accountKind);
  if (!shape.test(label)) return { ok: false, reason: binding === 'individual' ? "VS Code's account label is not a github.com login (for example an Enterprise Managed User login)" : `VS Code's account label does not have the shape of the binding's account kind (${expected.accountKind})`, label };
  if (label.toLowerCase() !== expected.login.toLowerCase()) return { ok: false, reason: `the token belongs to another account than the expected ${which} login`, label };
  return { ok: true, reason: `matches the expected ${which} login`, label };
}

/** A login as the enterprise binding's terminal shows it: the first two characters and the length. */
export const maskLogin = (login) => (typeof login === 'string' && login ? `${login.slice(0, 2)}… (${login.length} characters)` : '(none)');

/**
 * The terminal lines shown to the owner: the label VS Code reports and the expected login. Printed
 * with console.log directly, never through ctx.check or an evidence writer.
 */
export function terminalLines({ expected, check }) {
  if ((expected?.binding ?? 'individual') !== 'individual') {
    // The work account: masked here (first two characters and the length); the full name appears
    // only in the VS Code dialog. Evidence keeps the keyed hash only.
    return [
      '',
      `  Account guard (binding ${expected.binding}: the owner's WORK GitHub account on the job's Enterprise seat):`,
      `    GitHub account of the token, as VS Code reports it:  ${maskLogin(check.label)}   (provider ${ALLOWED_AUTH_PROVIDER})`,
      `    Expected work login (${expected.source}):  ${maskLogin(expected.login)}`,
      check.ok ? '    -> match: confirmed by owner. Continuing.' : `    -> no match: ${check.reason}. Stopping before authenticate; the token is dropped.`,
      '',
    ];
  }
  return [
    '',
    '  Account guard (the owner\'s personal GitHub account only; never the job\'s Enterprise seat):',
    `    GitHub account of the token, as VS Code reports it:  ${check.label ?? '(none reported)'}   (provider ${ALLOWED_AUTH_PROVIDER})`,
    `    Expected personal login (${expected?.source ?? 'none'}):  ${expected?.login ?? '(none)'}`,
    check.ok ? '    -> match: confirmed by owner. Continuing.' : `    -> NOT CONFIRMED: ${check.reason}. Stopping before authenticate; the token is dropped.`,
    '',
  ];
}

/** Mints the confirmation that authenticate, createSession and turns require. Only after a match. */
export function confirmAccount({ expected, check, keyFile = LOGIN_HASH_KEY_FILE }) {
  if (!check?.ok || !expected?.ok) throw new AccountGuardError(`account not confirmed: ${check?.reason ?? 'no check'}`);
  const evidence = { confirmation: 'confirmed by owner', binding: expected.binding ?? 'individual', provider: ALLOWED_AUTH_PROVIDER, expectedFrom: expected.source, loginHash: loginHash(expected.login, { keyFile }), hashKey: 'machine-local key, never committed' };
  const state = { plan: null, planChecked: false, refused: null, planAfterTurn: null, turnsBlocked: null };
  const confirmation = Object.freeze({
    evidence,
    get state() {
      return { ...state };
    },
    /**
     * Records the plan check: for the personal binding a pooled or enterprise-managed signal
     * revokes the confirmation; for the enterprise binding a clearly personal plan does (refuse).
     */
    recordPlan(result) {
      state.planChecked = true;
      state.plan = result.plan;
      if (result.refuse ?? result.pooledOrEnterprise) state.refused = result.reason;
    },
    /**
     * Records the plan check after a turn (inspectQuotaAfterTurn). Anything but "consistent with
     * Copilot Pro" blocks every further turn in this run; disposing the session and stopping the
     * host stay allowed. A block is never lifted.
     */
    recordPlanAfterTurn(result) {
      const allow = result.allowFurtherTurns ?? result.consistentWithPro;
      state.planAfterTurn = { consistentWithPro: result.consistentWithPro, result: result.result ?? null, reason: result.reason };
      if (!allow && !state.turnsBlocked) {
        state.turnsBlocked = (result.binding ?? 'individual') === 'individual'
          ? `the plan seen after a turn is not consistent with Copilot Pro (${result.reason}); no further turn in this run`
          : `the plan seen after a turn does not confirm the enterprise seat (${result.reason}); no further turn in this run`;
      }
    },
  });
  minted.add(confirmation);
  return confirmation;
}

/**
 * Throws unless `account` is a confirmation minted by confirmAccount and not revoked by the plan
 * check. For `what === 'a turn'` also throws once the plan check after an earlier turn blocked
 * further turns (recordPlanAfterTurn).
 */
export function requireConfirmedAccount(account, what) {
  if (!account || typeof account !== 'object' || !minted.has(account)) throw new AccountGuardError(`${what} refused: no account confirmation (the account guard must confirm the owner's personal GitHub account first)`);
  if (account.state.refused) throw new AccountGuardError(`${what} refused: ${account.state.refused}`);
  if (what === 'a turn' && account.state.turnsBlocked) throw new AccountGuardError(`${what} refused: ${account.state.turnsBlocked}`);
}

// ---------------------------------------------------------------- plan or account type after sign-in

/** Keys that name a plan, SKU or account type (matched on the last path segment). */
const PLAN_KEY = /^(copilot_?plan|plan|plan_?type|sku|access_?type_?sku|account_?type|subscription_?type|billing_?type|tier|licen[cs]e_?type)$/i;
/** Keys that mark an enterprise-managed or organization-provided account. */
const ENTERPRISE_KEY = /^(is_?enterprise(_?managed)?|enterprise_?managed|managed_?by|enterprise(s|_?list|_?id|_?slug)?|organization_?login_?list|organizations?|orgs?|github_?enterprise_?uri)$/i;
/** Plan values recorded verbatim; anything else is recorded as withheld. */
const PLAN_VALUE = /^(copilot[_-])?(free|pro|pro[_-]?plus|individual|individual[_-]pro|max|business|enterprise)(_monthly|_yearly)?$/i;
const POOLED_VALUE = /business|enterprise/i;

const truthy = (v) => (Array.isArray(v) ? v.length > 0 : v && typeof v === 'object' ? Object.keys(v).length > 0 : typeof v === 'string' ? v.trim() !== '' : Boolean(v));

/**
 * Looks for a plan or account type in what the host returned after `authenticate`: the
 * authenticate result, the root state's top-level fields except `config`, each `agents[]` entry
 * except its model list, any `_meta`, and the root configuration value `githubEnterpriseUri` (a
 * key seen in run 20261129T145444Z-P0-4's root state; its meaning is inferred from its name).
 * Whether a 1.148.0 host exposes any of this is Unverified. Returns
 * { plan, pooledOrEnterprise, reason, signals: [{ path, value? , set? }], lookedAt }.
 * Only allowlisted plan words are recorded as values; other values are withheld.
 */
export function inspectPlanSignals({ root = null, authResult = null, binding = 'individual' } = {}) {
  const signals = [];
  const walk = (v, p, depth) => {
    if (depth > 8 || v === null || typeof v !== 'object') return;
    const entries = Array.isArray(v) ? v.slice(0, 200).map((x, i) => [String(i), x]) : Object.entries(v);
    for (const [k, x] of entries) {
      const here = p ? `${p}.${k}` : k;
      if (!Array.isArray(v) && PLAN_KEY.test(k) && (typeof x === 'string' || typeof x === 'number')) {
        signals.push({ kind: 'plan', path: here, value: PLAN_VALUE.test(String(x)) ? String(x).toLowerCase() : '[withheld]' });
      } else if (!Array.isArray(v) && ENTERPRISE_KEY.test(k)) {
        signals.push({ kind: 'enterprise', path: here, set: truthy(x), type: Array.isArray(x) ? 'array' : typeof x });
      }
      if (x && typeof x === 'object') walk(x, here, depth + 1);
    }
  };
  const lookedAt = [];
  if (authResult && typeof authResult === 'object') {
    lookedAt.push('authenticate result');
    walk(authResult, 'authenticate', 0);
  }
  if (root && typeof root === 'object') {
    lookedAt.push('root state (top level except config)', 'agents[] (except models)', '_meta', 'config.values.githubEnterpriseUri');
    for (const [k, v] of Object.entries(root)) {
      if (k === 'config' || k === 'agents') continue;
      walk({ [k]: v }, 'root', 0);
    }
    (root.agents ?? []).forEach((a, i) => {
      const { models, ...rest } = a ?? {};
      walk(rest, `root.agents.${i}`, 0);
    });
    const ghe = root.config?.values?.githubEnterpriseUri;
    if (ghe !== undefined) signals.push({ kind: 'enterprise', path: 'root.config.values.githubEnterpriseUri', set: truthy(ghe), type: typeof ghe });
  }
  const pooledPlan = signals.find((s) => s.kind === 'plan' && s.value !== '[withheld]' && POOLED_VALUE.test(s.value));
  const enterpriseSet = signals.find((s) => s.kind === 'enterprise' && s.set);
  const plan = signals.find((s) => s.kind === 'plan' && s.value !== '[withheld]')?.value ?? null;
  const pooledOrEnterprise = Boolean(pooledPlan || enterpriseSet);
  if (binding === 'individual') {
    const reason = pooledPlan ? `the host reports a pooled plan (${pooledPlan.path} = ${pooledPlan.value})`
      : enterpriseSet ? `the host reports an enterprise-managed or organization account (${enterpriseSet.path} is set)`
        : null;
    return { plan, pooledOrEnterprise, refuse: pooledOrEnterprise, result: pooledOrEnterprise ? 'fail' : plan ? 'pass' : 'inconclusive', reason, signals, lookedAt, binding };
  }
  // The enterprise binding: enterprise or business signals are expected and recorded; a clearly
  // personal plan (free, pro, pro plus, individual, max) stops the run; nothing exposed is
  // inconclusive and the run goes on, as for the personal binding.
  const personalPlan = signals.find((s) => s.kind === 'plan' && s.value !== '[withheld]' && !POOLED_VALUE.test(s.value));
  const refuse = Boolean(personalPlan) && !pooledOrEnterprise;
  const reason = refuse ? `the host reports a personal plan (${personalPlan.path} = ${personalPlan.value}) on the enterprise binding: probably the wrong account`
    : pooledOrEnterprise ? `expected for the enterprise binding: ${pooledPlan ? `a pooled plan (${pooledPlan.path} = ${pooledPlan.value})` : `an enterprise-managed or organization account (${enterpriseSet.path} is set)`}`
      : null;
  return { plan, pooledOrEnterprise, refuse, result: refuse ? 'fail' : pooledOrEnterprise ? 'pass' : 'inconclusive', reason, signals, lookedAt, binding };
}

// ---------------------------------------------------------------- plan after the first turn

/**
 * Copilot Pro's monthly allowance, 1,500 (Documented: GitHub's billing page for individuals,
 * https://docs.github.com/en/copilot/concepts/billing-and-usage/individuals/billing, checked
 * 2026-11-28, as credits). The 1.148.0 host reported `premium_interactions.entitlementRequests`
 * 1500 for the personal Pro account after the first turn (run 20261129T202203Z-P0-9). That the
 * field counts the same unit as the documented allowance is inferred from the equal number.
 */
export const PRO_PREMIUM_ENTITLEMENT = 1500;

const snapshotFields = (s) => (s && typeof s === 'object' ? {
  isUnlimitedEntitlement: s.isUnlimitedEntitlement ?? null,
  entitlementRequests: s.entitlementRequests ?? null,
  usedRequests: s.usedRequests ?? null,
  remainingPercentage: s.remainingPercentage ?? null,
  overage: s.overage ?? null,
  overageAllowedWithExhaustedQuota: s.overageAllowedWithExhaustedQuota ?? null,
  overageEntitlement: s.overageEntitlement ?? null,
  resetDate: s.resetDate ?? null,
} : null);

/**
 * The plan check after a turn: the host shows nothing about the plan before the first turn
 * (`-account-plan` inconclusive in runs P0-6, P0-8 and P0-9), but its `chat/usage` actions carry
 * `_meta.quotaSnapshots` (host-specific, not a protocol field). For the `individual` binding,
 * `premium_interactions` with `entitlementRequests === 1500` and not unlimited is "consistent with
 * Copilot Pro (documented allowance 1,500)". Anything else (an unlimited premium entitlement,
 * another entitlement, no snapshots) is inconclusive with the values recorded, and the caller
 * blocks further turns (AccountConfirmation.recordPlanAfterTurn). `usedRequests` and
 * `remainingPercentage` from the turn's first and last snapshot are the nearest thing to a credit
 * balance the host shows. Entitlement numbers are not private and are recorded as they are.
 * Returns { consistentWithPro, reason, snapshotsSeen, premium, first, last, others }.
 */
export function inspectQuotaAfterTurn(usages = [], { binding = 'individual', expectedQuota = null } = {}) {
  const snaps = (usages ?? []).map((u) => u?._meta?.quotaSnapshots).filter((q) => q && typeof q === 'object');
  const first = snaps[0] ?? null;
  const last = snaps.at(-1) ?? null;
  const pFirst = snapshotFields(first?.premium_interactions);
  const pLast = snapshotFields(last?.premium_interactions);
  const others = last ? Object.fromEntries(Object.entries(last).filter(([k]) => k !== 'premium_interactions').map(([k, v]) => [k, snapshotFields(v)])) : null;
  const premium = pLast ? {
    entitlementRequests: pLast.entitlementRequests, isUnlimitedEntitlement: pLast.isUnlimitedEntitlement, overage: pLast.overage, overageAllowedWithExhaustedQuota: pLast.overageAllowedWithExhaustedQuota, resetDate: pLast.resetDate,
    usedRequestsFirst: pFirst?.usedRequests ?? null, usedRequestsLast: pLast.usedRequests, remainingPercentageFirst: pFirst?.remainingPercentage ?? null, remainingPercentageLast: pLast.remainingPercentage,
  } : null;
  let consistentWithPro = false;
  let reason;
  const shape = pLast ? { entitlementRequests: pLast.entitlementRequests, isUnlimitedEntitlement: pLast.isUnlimitedEntitlement, overage: pLast.overage, overageAllowedWithExhaustedQuota: pLast.overageAllowedWithExhaustedQuota, overageEntitlement: pLast.overageEntitlement, resetDate: pLast.resetDate } : null;
  const base = { snapshotsSeen: snaps.length, premium, shape, first: first ? Object.fromEntries(Object.entries(first).map(([k, v]) => [k, snapshotFields(v)])) : null, last: last ? Object.fromEntries(Object.entries(last).map(([k, v]) => [k, snapshotFields(v)])) : null, others, binding };
  if (binding === 'enterprise') {
    // No snapshots: inconclusive. Pro-shaped (1500, not unlimited): probably the personal account
    // on the work binding, fail. No expectedQuota: discovery (shape recorded, inconclusive). With
    // expectedQuota: every field it names must match. Only a pass allows a further turn.
    const looksPro = Boolean(pLast) && pLast.entitlementRequests === PRO_PREMIUM_ENTITLEMENT && pLast.isUnlimitedEntitlement === false;
    let result;
    if (!snaps.length || !pLast) {
      result = 'inconclusive';
      reason = !snaps.length ? 'no quotaSnapshots in the turn\'s chat/usage _meta' : 'quotaSnapshots without premium_interactions';
    } else if (looksPro) {
      result = 'fail';
      reason = `the snapshot looks like personal Copilot Pro (premium entitlement ${PRO_PREMIUM_ENTITLEMENT}, not unlimited) on the enterprise binding: probably the wrong account`;
    } else if (!expectedQuota) {
      result = 'inconclusive';
      reason = `discovery: no expectedQuota in the binding file yet; the snapshot's shape is recorded (premium entitlement ${pLast.entitlementRequests}, unlimited ${pLast.isUnlimitedEntitlement}, overage allowed when exhausted ${pLast.overageAllowedWithExhaustedQuota}, reset ${pLast.resetDate}) for the operator to review and add`;
    } else {
      const diffs = Object.entries(expectedQuota).filter(([k, v]) => pLast[k] !== v).map(([k]) => k);
      result = diffs.length ? 'fail' : 'pass';
      reason = diffs.length ? `the snapshot differs from expectedQuota in ${diffs.join(', ')}` : `matches expectedQuota (${Object.keys(expectedQuota).join(', ')})`;
    }
    return { ...base, consistentWithPro: false, result, allowFurtherTurns: result === 'pass', reason, mode: !expectedQuota ? 'discovery' : 'expected' };
  }
  if (binding !== 'individual') reason = `binding ${binding} has no expected plan`;
  else if (!snaps.length) reason = 'no quotaSnapshots in the turn\'s chat/usage _meta';
  else if (!pLast) reason = 'quotaSnapshots without premium_interactions';
  else if (pLast.isUnlimitedEntitlement === true) reason = 'premium_interactions has an unlimited entitlement';
  else if (pLast.entitlementRequests !== PRO_PREMIUM_ENTITLEMENT) reason = `premium_interactions.entitlementRequests is ${pLast.entitlementRequests}, not ${PRO_PREMIUM_ENTITLEMENT}`;
  else if (pLast.isUnlimitedEntitlement !== false) reason = 'premium_interactions does not say the entitlement is limited';
  else {
    consistentWithPro = true;
    reason = `consistent with Copilot Pro (documented allowance ${PRO_PREMIUM_ENTITLEMENT}): premium_interactions.entitlementRequests ${pLast.entitlementRequests}, not unlimited`;
  }
  return { ...base, consistentWithPro, result: consistentWithPro ? 'pass' : 'inconclusive', allowFurtherTurns: consistentWithPro, reason, mode: 'pro-check' };
}
