// Runner side of the token bridge (poc/token-bridge/, protocol in poc/token-bridge/protocol.js).
//
// Serves a named pipe with a random name, prints nothing itself, and hands the caller a pairing
// code to show the owner. The first bridge that proves the code gets the requested scopes and
// sends the token; the listener then closes. The nonce is one-time: one token per code, and the
// listener closes after maxBadProofs wrong proofs. The token is returned in memory only; it is
// registered with the evidence redactor so that no accidental write could contain it.
//
// Protocol version 2 (account guard, 2026-11-29): the token message also carries the provider
// the bridge used and the account label VS Code reports. Both are returned in memory; the label
// is registered with the redactor as an identifier (lib/evidence.mjs registerIdentifier), so no
// evidence or log line can carry it. Whether the account is acceptable is decided by
// lib/account-guard.mjs, not here: the listener only passes on what the bridge said.
//
// Rendezvous (2026-11-29, owner feedback): with `rendezvous: { file, runId, binding }` the listener also
// writes the request file the bridge polls (token-bridge/rendezvous.js), so the owner only clicks
// "Send token" in VS Code; the pairing code is still returned as the fallback. The file is written
// after the pipe listens and deleted as soon as a bridge has paired, on timeout, on close and
// when the listener settles in any way (the run guard closes the listener on every cleanup path,
// and removes the file in its exit handler). An earlier file (stale, expired, malformed, or left by
// a runner killed hard) is removed first and recorded.
//
// After pairing (2026-11-30, run 20261130T021254Z-P0-11): the wait for the token lasts the rest of
// the overall timeout, so the runner's "at most N s" holds. Before, it was a separate 300 s, after
// which the connection ended while the runner kept waiting for a token no click could deliver. A
// paired connection that ends without a token, for any reason (no answer by the deadline, the
// connection closed because the bridge window was closed or reloaded, a malformed message, the
// bridge declining), ends the wait at once with an error that says the bridge window answered,
// sent no token, and why. The pairing code stays one-time: no second pairing, no new request file.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import protocol from '../token-bridge/protocol.js';
import rendezvousLib from '../token-bridge/rendezvous.js';
import { registerIdentifier, registerSecret } from './evidence.mjs';
import { LOCALAPPDATA } from './paths.mjs';

const { LineChannel, MAX_LABEL, PROTOCOL, makePairingCode, pipePathFor, proof, randomChallenge, safeEqual } = protocol;
const { makeRequest, readRequestFile, requestFilePath } = rendezvousLib;

/** The rendezvous request file: %LOCALAPPDATA%\co-team\poc\bridge\request.json. */
export const BRIDGE_REQUEST_FILE = requestFilePath(LOCALAPPDATA);

/** The bridge extension's folder, loaded with --extensionDevelopmentPath (never installed). */
export const BRIDGE_EXTENSION_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'token-bridge');
/** Seconds the runner waits for a bridge to pair before it opens the bridge window itself. */
export const OPEN_HELPER_AFTER_S = 10;

/**
 * Opens the bridge window: `code --extensionDevelopmentPath=<poc\token-bridge>` through the
 * code.cmd launcher, detached; the runner does not wait for it, and it is not part of any host
 * tree. Returns { command, pid } (no secret is involved).
 */
export function openBridgeHelper(codeCli, { dir = BRIDGE_EXTENSION_DIR } = {}) {
  if (!codeCli) throw new Error('code is not on PATH');
  if (/["%]/.test(dir) || /["%]/.test(codeCli)) throw new Error('refusing a path with quotes or percent signs');
  const child = spawn(`"${codeCli}" "--extensionDevelopmentPath=${dir}"`, { shell: true, detached: true, stdio: 'ignore', windowsHide: true });
  child.on('error', () => {});
  child.unref();
  return { command: `code --extensionDevelopmentPath=${dir}`, pid: child.pid ?? null };
}

/** Removes an earlier request file and says what it was ('none', 'fresh', 'stale', 'malformed'). */
export function clearRequestFile(file = BRIDGE_REQUEST_FILE) {
  const was = readRequestFile(file);
  if (was.state !== 'none') rmSync(file, { force: true });
  return { state: was.state, reason: was.reason ?? null, removed: was.state !== 'none' && !existsSync(file) };
}

/**
 * Scopes asked for when the host's AgentInfo.protectedResources lists none. Unverified: the
 * scopes VS Code's own Copilot sign-in uses (docs/12, E2 step 2, "Unverified: not researched").
 */
export const DEFAULT_GITHUB_SCOPES = ['user:email'];

/** Why a paired connection ended without a token, from the channel's error, in plain words. */
function whyNoToken(error, waitedS) {
  if (/^timed out waiting for the token/.test(error)) return `nobody clicked "Send token" or "Cancel" in its pop-up within ${waitedS} s`;
  if (/connection closed/.test(error)) return 'its connection closed before a token came (the bridge window was probably closed or reloaded)';
  if (/malformed message|message too large/.test(error)) return 'it sent a malformed message';
  return `its connection failed (${error})`;
}

/**
 * Starts the listener. Returns { pairingCode, token: Promise<{ token, scopes, provider,
 * accountLabel }>, paired: Promise<{ afterMs }>, pairedAfterMs(), requestFile, events, close }.
 * The token promise rejects on timeout, too many wrong proofs, the owner declining, or a paired
 * connection ending without a token. After pairing the wait lasts the rest of `timeoutMs`
 * (`consentTimeoutMs` only shortens it, for the self-test). With `rendezvous: { file, runId }`
 * the request file for the bridge is written and removed as described above.
 */
export async function startTokenBridgeListener({ scopes = DEFAULT_GITHUB_SCOPES, timeoutMs = 600_000, stepTimeoutMs = 15_000, consentTimeoutMs = null, maxBadProofs = 3, rendezvous = null } = {}) {
  const pipeId = randomBytes(16).toString('hex');
  const nonce = randomBytes(32).toString('base64url');
  registerSecret(nonce);
  const events = [];
  const note = (kind, extra = {}) => events.push({ at: new Date().toISOString(), kind, ...extra });
  let consumed = false;
  let badProofs = 0;
  let settled = false;
  let listeningAt = Date.now();
  let deadline = listeningAt + timeoutMs;
  let pairedAfterMs = null;
  const waitedS = () => Math.round((Date.now() - listeningAt) / 1000);
  const noTokenAfterPairing = (why) => new Error(`token bridge: the bridge window answered after ${pairedAfterMs} ms but sent no token: ${why}`);
  let settle;
  const result = new Promise((resolve, reject) => {
    settle = { resolve, reject };
  });
  result.catch(() => {});
  let markPaired;
  const paired = new Promise((resolve) => {
    markPaired = resolve;
  });
  const requestFile = rendezvous ? rendezvous.file ?? BRIDGE_REQUEST_FILE : null;
  const removeRequest = (why) => {
    if (!requestFile || !existsSync(requestFile)) return;
    // Only our own request: a later runner's file is not ours to remove.
    let owner = null;
    try {
      owner = JSON.parse(readFileSync(requestFile, 'utf8'))?.pipeId ?? null;
    } catch {
      owner = null;
    }
    if (owner && owner !== pipeId) return;
    rmSync(requestFile, { force: true });
    note('request-file-removed', { why });
  };

  // Open connections: ended when the listener settles, so a bridge whose dialog is still open sees
  // that the run has ended and sends nothing when the owner answers (protocol.js).
  const sockets = new Set();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    const ch = new LineChannel(socket);
    let pairedHere = false;
    (async () => {
      const hello = await ch.next(stepTimeoutMs, 'hello');
      if (hello.type !== 'hello' || hello.protocol !== PROTOCOL || typeof hello.clientChallenge !== 'string') {
        note('bad-hello');
        ch.send({ type: 'rejected', reason: 'bad-hello' });
        return;
      }
      const serverChallenge = randomChallenge();
      ch.send({ type: 'challenge', serverChallenge, serverProof: proof(nonce, 'server', hello.clientChallenge, serverChallenge) });
      const p = await ch.next(stepTimeoutMs, 'proof');
      if (p.type !== 'proof' || !safeEqual(p.clientProof, proof(nonce, 'client', serverChallenge, hello.clientChallenge))) {
        badProofs += 1;
        note('bad-proof', { badProofs });
        ch.send({ type: 'rejected', reason: 'bad-proof' });
        if (badProofs >= maxBadProofs) finish(new Error(`token bridge: ${badProofs} wrong pairing proofs; listener closed`));
        return;
      }
      if (consumed) {
        note('reuse-refused');
        ch.send({ type: 'rejected', reason: 'code-already-used' });
        return;
      }
      consumed = true;
      pairedHere = true;
      pairedAfterMs = Date.now() - listeningAt;
      note('paired', { afterMs: pairedAfterMs });
      removeRequest('paired');
      markPaired({ afterMs: pairedAfterMs });
      ch.send({ type: 'ready', scopes });
      // The rest of the overall timeout: the owner may take that long to click.
      const left = Math.max(1, deadline - Date.now());
      const msg = await ch.next(consentTimeoutMs == null ? left : Math.min(consentTimeoutMs, left), 'the token');
      if (msg.type === 'declined') {
        note('declined', { reason: String(msg.reason ?? '') });
        finish(noTokenAfterPairing(`the bridge declined (${String(msg.reason ?? 'no reason')})`));
        return;
      }
      if (msg.type !== 'token' || typeof msg.token !== 'string' || !msg.token || msg.token.length > 8192) {
        note('bad-token-message');
        finish(noTokenAfterPairing('it sent a malformed token message'));
        return;
      }
      registerSecret(msg.token);
      const label = typeof msg.account?.label === 'string' && msg.account.label && msg.account.label.length <= MAX_LABEL ? msg.account.label : null;
      if (label) registerIdentifier(label);
      ch.send({ type: 'ack' });
      note('token-received', { scopesReported: Array.isArray(msg.scopes), providerReported: typeof msg.provider === 'string' ? msg.provider : null, accountLabelReported: Boolean(label) });
      finish(null, { token: msg.token, scopes: Array.isArray(msg.scopes) ? msg.scopes.map(String) : null, provider: typeof msg.provider === 'string' ? msg.provider : null, accountLabel: label });
    })().catch((e) => {
      const error = String(e?.message ?? e).split('\n')[0];
      note('connection-error', { error, ...(pairedHere ? { afterPairing: true } : {}) });
      // The paired connection ended without a token: the code is used up and the request file is
      // gone, so no later click can deliver one. End the wait now, saying why (run P0-11 waited
      // 300 s more for nothing).
      if (pairedHere && !settled) finish(noTokenAfterPairing(whyNoToken(error, waitedS())));
    }).finally(() => {
      socket.end();
      setTimeout(() => socket.destroy(), 500).unref();
    });
  });

  let timer = null;
  function finish(err, value) {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    removeRequest(err ? 'listener ended without a token' : 'token received');
    if (server.listening) server.close();
    // Without a token, at once: on a Windows named pipe the other side may not see a half-close
    // (end) until the handle is destroyed, and a bridge must know the run has ended before the
    // owner answers. With a token, the ack is flushed first.
    for (const s of sockets) {
      if (err) s.destroy();
      else {
        s.end();
        setTimeout(() => s.destroy(), 500).unref();
      }
    }
    if (err) settle.reject(err);
    else settle.resolve(value);
  }

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(pipePathFor(pipeId), () => {
      server.off('error', reject);
      resolve();
    });
  });
  listeningAt = Date.now();
  deadline = listeningAt + timeoutMs;
  timer = setTimeout(() => finish(pairedAfterMs === null
    ? new Error(`token bridge: no token within ${Math.round(timeoutMs / 1000)} s: no bridge window answered the request`)
    : noTokenAfterPairing(`nobody clicked "Send token" or "Cancel" in its pop-up within ${Math.round(timeoutMs / 1000)} s`)), timeoutMs);
  timer.unref();
  note('listening');
  let earlier = null;
  if (requestFile) {
    earlier = clearRequestFile(requestFile);
    if (earlier.state !== 'none') note('earlier-request-file-removed', { state: earlier.state });
    mkdirSync(path.dirname(requestFile), { recursive: true });
    const tmp = `${requestFile}.${pipeId}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(makeRequest({ pipeId, nonce, runId: rendezvous.runId, scopes, ttlMs: timeoutMs, binding: rendezvous.binding ?? 'individual' }), null, 2)}\n`, { encoding: 'utf8' });
    renameSync(tmp, requestFile);
    note('request-file-written');
  }

  return {
    pairingCode: makePairingCode(pipeId, nonce),
    scopes,
    token: result,
    paired,
    pairedAfterMs: () => pairedAfterMs,
    requestFile,
    earlierRequest: earlier,
    events,
    close: () => finish(new Error('token bridge: closed by the runner')),
  };
}
