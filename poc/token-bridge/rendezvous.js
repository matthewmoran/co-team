// Rendezvous and one-click consent for the token bridge (2026-11-29, owner feedback: the typed
// pairing code was too hard to use). Shared by the extension (extension.js) and the runner
// (poc/lib/token-bridge-listener.mjs); CommonJS and free of the `vscode` module, so the self-test
// drives exactly this code.
//
// Rendezvous. When the runner starts listening it writes a request file in the machine-local
// folder, %LOCALAPPDATA%\co-team\poc\bridge\request.json: kind, version, the pipe protocol, pipe
// id, nonce, run id, scopes, created and expiry times. The extension (activated on startup) polls
// that file about once a second and, for a fresh request, runs the send flow by itself: no command
// palette, no pairing code. The runner deletes the file as soon as a bridge has paired, on timeout
// and in every cleanup path; a stale, expired or malformed file is ignored by the bridge and
// removed by the next runner. The pairing proof over the pipe (protocol.js) is unchanged: the file
// carries the same pipe id and nonce the typed code carried.
//
// Security trade-off (docs/10, docs/00): any process running as the same user can read the
// request file and so learn the nonce, which the typed code kept on the runner's terminal. What
// protects the token is the owner's consent in VS Code: the modal dialog naming the account and
// the scopes, or the standing consent the owner switched on for the window's lifetime. The bridge
// still sends only for the owner's expected personal login, only for allowed scopes, and only
// after both sides proved the nonce.
//
// Standing consent. The dialog offers "Send token" (this run only) and "Send for every test run
// until this window closes". The second is held in memory only, for that account and those scopes,
// and is shown as a status bar item that turns it off when clicked. Nothing is written to disk or
// settings by the extension.
//
// Bindings (2026-11-29). A request names its account binding (`individual` when absent). The
// expected login comes from expectedLoginFor(binding): the personal expected-login file, or the
// work login in the machine-local enterprise binding file (binding.js), which must be complete. An
// unknown binding is refused, and so is a binding other than the one this computer is set up for
// (machine.json, binding.js readMachineAccount). The enterprise binding's dialog says it is the
// WORK account, offers "Send token" only, and no standing consent ever covers it.
//
// Old dialogs (2026-11-30, run P0-11). A dialog can stay open after its run has ended. Answering
// it then sends nothing (protocol.js), and it does not block newer requests (createRequestTracker).
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { PROTOCOL, makePairingCode } = require('./protocol.js');
const bindingLib = require('./binding.js');

const REQUEST_KIND = 'coteam-poc-token-request';
const REQUEST_VERSION = 1;
/** A request lives at most this long, whatever its file says. */
const MAX_LIFETIME_MS = 60 * 60 * 1000;
/** Clock skew tolerated for createdAt in the future. */
const SKEW_MS = 60 * 1000;
const PIPE_ID = /^[0-9a-f]{32}$/;
const NONCE = /^[A-Za-z0-9_-]{43}$/;
const RUN_ID = /^[A-Za-z0-9._-]{1,80}$/;
const SCOPE = /^[a-z0-9:_-]{1,64}$/i;
/** The shape of a github.com login (the account guard's LOGIN_SHAPE, poc/lib/account-guard.mjs). */
const LOGIN_SHAPE = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;

const BUTTONS = Object.freeze({ once: 'Send token', standing: 'Send for every test run until this window closes' });

const machineLocalDir = (localAppData = process.env.LOCALAPPDATA) => path.join(String(localAppData ?? ''), 'co-team', 'poc');
const bridgeDir = (localAppData) => path.join(machineLocalDir(localAppData), 'bridge');
const requestFilePath = (localAppData) => path.join(bridgeDir(localAppData), 'request.json');
const expectedLoginPath = (localAppData) => path.join(machineLocalDir(localAppData), 'expected-github-login.txt');

/** The request object the runner writes. */
function makeRequest({ pipeId, nonce, runId, scopes, ttlMs, binding = 'individual', now = Date.now() }) {
  if (!bindingLib.BINDINGS.includes(binding)) throw new Error(`unknown binding ${binding}`);
  return {
    kind: REQUEST_KIND,
    version: REQUEST_VERSION,
    protocol: PROTOCOL,
    binding,
    pipeId,
    nonce,
    runId,
    scopes: [...scopes],
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + Math.min(ttlMs, MAX_LIFETIME_MS)).toISOString(),
  };
}

/** Validates request text. Returns { ok: true, request } or { ok: false, state: 'stale'|'malformed', reason }. */
function parseRequest(text, { now = Date.now() } = {}) {
  let r;
  try {
    r = JSON.parse(String(text));
  } catch {
    return { ok: false, state: 'malformed', reason: 'not JSON' };
  }
  if (!r || typeof r !== 'object' || r.kind !== REQUEST_KIND) return { ok: false, state: 'malformed', reason: 'not a co-team PoC token request' };
  if (r.version !== REQUEST_VERSION || r.protocol !== PROTOCOL) return { ok: false, state: 'malformed', reason: `version ${r.version} / protocol ${r.protocol} not supported` };
  if (!PIPE_ID.test(String(r.pipeId)) || !NONCE.test(String(r.nonce)) || !RUN_ID.test(String(r.runId))) return { ok: false, state: 'malformed', reason: 'bad pipe id, nonce or run id' };
  // A request names the account binding it is for (since 2026-11-29); one without is a personal request, as before.
  const binding = r.binding === undefined ? 'individual' : r.binding;
  if (!bindingLib.BINDINGS.includes(binding)) return { ok: false, state: 'malformed', reason: 'unknown binding' };
  if (!Array.isArray(r.scopes) || r.scopes.length > 10 || !r.scopes.every((s) => typeof s === 'string' && SCOPE.test(s))) return { ok: false, state: 'malformed', reason: 'bad scopes' };
  const created = Date.parse(r.createdAt);
  const expires = Date.parse(r.expiresAt);
  if (!Number.isFinite(created) || !Number.isFinite(expires) || expires <= created || expires - created > MAX_LIFETIME_MS) return { ok: false, state: 'malformed', reason: 'bad times' };
  if (created > now + SKEW_MS) return { ok: false, state: 'malformed', reason: 'created in the future' };
  if (now >= expires) return { ok: false, state: 'stale', reason: 'expired' };
  return { ok: true, request: { binding, pipeId: r.pipeId, nonce: r.nonce, runId: r.runId, scopes: r.scopes.slice(), createdAt: r.createdAt, expiresAt: r.expiresAt } };
}

/** Reads the request file (read only). Returns { state: 'none'|'fresh'|'stale'|'malformed', request?, reason? }. */
function readRequestFile(file = requestFilePath(), { now = Date.now() } = {}) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (e) {
    return { state: e && e.code === 'ENOENT' ? 'none' : 'malformed', reason: e && e.code };
  }
  const p = parseRequest(text, { now });
  return p.ok ? { state: 'fresh', request: p.request } : { state: p.state, reason: p.reason };
}

const pairingCodeOf = (request) => makePairingCode(request.pipeId, request.nonce);

/** Text of a small file written by any Windows tool: UTF-16LE or UTF-8, with or without a BOM. */
function decodeSmallTextFile(buf) {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return buf.subarray(2).toString('utf16le');
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    const swapped = Buffer.from(buf.subarray(2));
    swapped.swap16();
    return swapped.toString('utf16le');
  }
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return buf.subarray(3).toString('utf8');
  return buf.toString('utf8');
}

/** The owner's expected login from the file's bytes, by the account guard's rules. Returns { ok, login, reason }. */
function parseExpectedLogin(buf) {
  const lines = decodeSmallTextFile(buf).split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  if (lines.length !== 1) return { ok: false, login: null, reason: lines.length ? 'the expected-login file must hold exactly one login' : 'the expected-login file is empty' };
  if (!LOGIN_SHAPE.test(lines[0])) return { ok: false, login: null, reason: 'the expected-login file does not hold a github.com login' };
  return { ok: true, login: lines[0], reason: null };
}

function readExpectedLoginFile(file = expectedLoginPath()) {
  try {
    return parseExpectedLogin(fs.readFileSync(file));
  } catch (e) {
    return { ok: false, login: null, reason: e && e.code === 'ENOENT' ? `no expected-login file (${file})` : 'the expected-login file could not be read' };
  }
}

/**
 * The expected login for a request's binding: `individual` reads the expected-login file (as
 * before); `enterprise` reads the machine-local binding file (binding.js) and needs it complete.
 * Returns { ok, login, accountKind, binding, reason } (reason never holds a value).
 */
function expectedLoginFor(binding, localAppData = process.env.LOCALAPPDATA) {
  const which = binding === undefined ? 'individual' : binding;
  if (!bindingLib.BINDINGS.includes(which)) return { ok: false, login: null, binding, reason: `the bridge does not know the binding ${binding}` };
  // One machine, one account: a computer set up for the other account gets no token from this
  // bridge, whatever the request says; a computer that is not set up has no expected-login file.
  const machine = bindingLib.readMachineAccount(localAppData);
  if (machine.ok && machine.account !== which) return { ok: false, login: null, binding: which, reason: `this computer is set up for the ${bindingLib.ACCOUNT_LABEL[machine.account]} account; the bridge sends no token for the ${which} binding here` };
  if (!machine.ok && !machine.notSetUp) return { ok: false, login: null, binding: which, reason: machine.reason };
  if (which === 'individual') return { ...readExpectedLoginFile(expectedLoginPath(localAppData)), accountKind: 'github.com', binding: 'individual' };
  if (!machine.ok) return { ok: false, login: null, binding: which, reason: machine.reason };
  const b = bindingLib.readBindingFile(bindingLib.bindingFilePath(localAppData));
  if (!b.ok) return { ok: false, login: null, binding, reason: `the enterprise binding is not set up (${b.reasons.join('; ')})` };
  return { ok: true, login: b.binding.login, accountKind: b.binding.accountKind, binding, reason: null };
}

// ---------------------------------------------------------------- standing consent (memory only)

const sameScopes = (want, have) => want.every((s) => have.includes(s));

/** The bridge's consent state: { standing: null | { account, scopes, since, binding } }. */
const createConsentState = () => ({ standing: null });

/**
 * 'send' when a standing consent covers this account, these scopes and this binding, else 'ask'.
 * There is no standing consent for the enterprise binding (2026-11-29): with one, any process of
 * the same user could obtain the work token without a dialog; that residual risk was accepted for
 * the personal account only. A personal standing consent therefore never covers an enterprise
 * request, even for the same label.
 */
function decideSend(state, { accountLabel, scopes, binding = 'individual' }) {
  if (binding !== 'individual') return 'ask';
  const s = state && state.standing;
  if (s && (s.binding ?? 'individual') === 'individual' && typeof accountLabel === 'string' && s.account === accountLabel.toLowerCase() && sameScopes(scopes, s.scopes)) return 'send';
  return 'ask';
}

/**
 * Applies the owner's answer to the dialog: BUTTONS.once sends this time; BUTTONS.standing sends
 * and keeps a standing consent for this account and these scopes (personal binding only); anything
 * else (the dialog closed) sends nothing. For the enterprise binding only BUTTONS.once sends.
 * Returns { send, standingChanged }.
 */
function applyChoice(state, choice, { accountLabel, scopes, binding = 'individual' }) {
  if (binding !== 'individual') return { send: choice === BUTTONS.once, standingChanged: false };
  if (choice === BUTTONS.standing) {
    state.standing = { account: String(accountLabel).toLowerCase(), scopes: [...scopes], since: new Date().toISOString(), binding: 'individual' };
    return { send: true, standingChanged: true };
  }
  return { send: choice === BUTTONS.once, standingChanged: false };
}

function revokeStanding(state) {
  const had = Boolean(state.standing);
  state.standing = null;
  return had;
}

/** The dialog's buttons: the enterprise binding gets "Send token" only, every run. */
const buttonsFor = (binding = 'individual') => (binding === 'individual' ? [BUTTONS.once, BUTTONS.standing] : [BUTTONS.once]);

/** The dialog text: the account, the scopes and, for the enterprise binding, that it is the WORK account. */
const consentText = ({ accountLabel, scopes, runId, binding = 'individual' }) => (binding === 'individual'
  ? `Send a GitHub access token for "${accountLabel}" (scopes: ${scopes.join(', ') || 'none'}) to the co-team proof-of-concept runner on this machine${runId ? ` (run ${runId})` : ''}? It stays in the runner's memory and signs in only its own agent host.`
  : `Send a GitHub access token for your WORK account "${accountLabel}" (binding: ${binding}, the job's Enterprise seat; scopes: ${scopes.join(', ') || 'none'}) to the co-team proof-of-concept runner on this machine${runId ? ` (run ${runId})` : ''}? This is the work account, not your personal one. It stays in the runner's memory and signs in only its own agent host. This question is asked for every run.`);

/**
 * The automatic send flow for one fresh request, with VS Code reached only through the functions
 * passed in (the extension passes the real API, the self-test fakes):
 *   getAccountSession(login, scopes) -> { session } | { notSignedIn: true }   (no account picker)
 *   ask({ accountLabel, scopes, runId }) -> the label of the button the owner chose, or undefined
 *   sendTokenOverPipe (protocol.js)
 * Sends only for the expected login, after a standing consent or the owner's answer. Returns
 * { sent, reason, notSignedIn?, accountLabel?, standing }.
 */
async function autoSend({ request, expectedLogin, getAccountSession, ask, consent, sendTokenOverPipe, allowedScopes }) {
  const binding = request.binding ?? 'individual';
  if (!bindingLib.BINDINGS.includes(binding)) return { sent: false, reason: `the bridge does not know the binding ${binding}`, standing: Boolean(consent.standing) };
  if (expectedLogin && expectedLogin.binding && expectedLogin.binding !== binding) return { sent: false, reason: `the expected login was read for the ${expectedLogin.binding} binding, not for ${binding}`, standing: Boolean(consent.standing) };
  if (!expectedLogin || !expectedLogin.ok) return { sent: false, reason: `no expected ${binding === 'individual' ? 'personal' : 'work'} login: ${expectedLogin ? expectedLogin.reason : 'not read'}`, standing: Boolean(consent.standing) };
  const login = expectedLogin.login;
  // Before pairing: is that account signed in? If not, say so and send nothing (the request stays
  // open for the runner's fallback; the bridge tries again when the sign-ins change).
  const probe = await getAccountSession(login, request.scopes, { probeOnly: true });
  if (probe && probe.notSignedIn) return { sent: false, notSignedIn: true, reason: `the GitHub account ${login} is not signed in to this VS Code, so nothing was sent`, standing: Boolean(consent.standing) };
  let otherAccount = false;
  let askedOwner = null;
  const result = await sendTokenOverPipe({
    pairingCode: pairingCodeOf(request),
    allowedScopes,
    getSession: async (scopes) => {
      const got = await getAccountSession(login, scopes, { probeOnly: false });
      const s = got && got.session;
      if (!s) return null;
      if (typeof s.accountLabel !== 'string' || s.accountLabel.toLowerCase() !== login.toLowerCase()) {
        otherAccount = true;
        return null;
      }
      return s;
    },
    confirmSend: async ({ scopes, accountLabel }) => {
      if (decideSend(consent, { accountLabel, scopes, binding }) === 'send') {
        askedOwner = false;
        return true;
      }
      askedOwner = true;
      const choice = await ask({ accountLabel, scopes, runId: request.runId, binding, buttons: buttonsFor(binding) });
      return applyChoice(consent, choice, { accountLabel, scopes, binding }).send;
    },
  });
  if (otherAccount) return { sent: false, reason: `VS Code returned a session for another account than ${login}, so nothing was sent`, standing: Boolean(consent.standing) };
  return { ...result, askedOwner, standing: Boolean(consent.standing) };
}

/**
 * Which fresh requests the bridge handles (2026-11-30, after run 20261130T021254Z-P0-11). Each
 * request (pipe id) is handled once. A request whose dialog is still open does not block a newer
 * one: VS Code's API cannot close a modal message from code (its MessageOptions are `modal` and
 * `detail` only, and showWarningMessage takes no cancellation token; read in the installed
 * 1.148.0 vscode.d.ts), so an unanswered dialog of a run that has ended would otherwise block
 * every later run. When the owner answers such an old dialog, the bridge sends nothing (protocol.js,
 * RUN_ENDED). A request whose account was not signed in waits until the sign-ins change.
 */
function createRequestTracker() {
  const state = new Map(); // pipeId -> 'in-progress' | 'done' | 'waiting-for-account'
  return {
    shouldHandle: (pipeId) => !state.has(pipeId),
    start: (pipeId) => state.set(pipeId, 'in-progress'),
    finish: (pipeId, { notSignedIn = false } = {}) => state.set(pipeId, notSignedIn ? 'waiting-for-account' : 'done'),
    retryWaiting: () => {
      for (const [id, s] of state) if (s === 'waiting-for-account') state.delete(id);
    },
    inProgress: () => [...state].filter(([, s]) => s === 'in-progress').map(([id]) => id),
  };
}

module.exports = {
  REQUEST_KIND,
  REQUEST_VERSION,
  MAX_LIFETIME_MS,
  BUTTONS,
  machineLocalDir,
  bridgeDir,
  requestFilePath,
  expectedLoginPath,
  makeRequest,
  parseRequest,
  readRequestFile,
  pairingCodeOf,
  decodeSmallTextFile,
  parseExpectedLogin,
  readExpectedLoginFile,
  expectedLoginFor,
  createConsentState,
  decideSend,
  applyChoice,
  revokeStanding,
  buttonsFor,
  consentText,
  autoSend,
  createRequestTracker,
};
