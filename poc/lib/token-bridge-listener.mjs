// Runner side of the token bridge (poc/token-bridge/, protocol in poc/token-bridge/protocol.js).
//
// Serves a named pipe with a random name, prints nothing itself, and hands the caller a pairing
// code to show the owner. The first bridge that proves the code gets the requested scopes and
// sends the token; the listener then closes. The nonce is one-time: one token per code, and the
// listener closes after maxBadProofs wrong proofs. The token is returned in memory only; it is
// registered with the evidence redactor so that no accidental write could contain it.
import { randomBytes } from 'node:crypto';
import net from 'node:net';
import protocol from '../token-bridge/protocol.js';
import { registerSecret } from './evidence.mjs';

const { LineChannel, PROTOCOL, makePairingCode, pipePathFor, proof, randomChallenge, safeEqual } = protocol;

/**
 * Scopes asked for when the host's AgentInfo.protectedResources lists none. Unverified: the
 * scopes VS Code's own Copilot sign-in uses (docs/12, E2 step 2, "Unverified: not researched").
 */
export const DEFAULT_GITHUB_SCOPES = ['user:email'];

/**
 * Starts the listener. Returns { pairingCode, token: Promise<{ token, scopes }>, events, close }.
 * The promise rejects on timeout, too many wrong proofs, or the owner declining.
 */
export async function startTokenBridgeListener({ scopes = DEFAULT_GITHUB_SCOPES, timeoutMs = 600_000, stepTimeoutMs = 15_000, consentTimeoutMs = 300_000, maxBadProofs = 3 } = {}) {
  const pipeId = randomBytes(16).toString('hex');
  const nonce = randomBytes(32).toString('base64url');
  registerSecret(nonce);
  const events = [];
  const note = (kind, extra = {}) => events.push({ at: new Date().toISOString(), kind, ...extra });
  let consumed = false;
  let badProofs = 0;
  let settle;
  const result = new Promise((resolve, reject) => {
    settle = { resolve, reject };
  });
  result.catch(() => {});

  const server = net.createServer((socket) => {
    const ch = new LineChannel(socket);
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
      note('paired');
      ch.send({ type: 'ready', scopes });
      const msg = await ch.next(consentTimeoutMs, 'the token');
      if (msg.type === 'declined') {
        note('declined', { reason: String(msg.reason ?? '') });
        finish(new Error(`token bridge: the bridge declined (${String(msg.reason ?? 'no reason')})`));
        return;
      }
      if (msg.type !== 'token' || typeof msg.token !== 'string' || !msg.token || msg.token.length > 8192) {
        note('bad-token-message');
        finish(new Error('token bridge: malformed token message'));
        return;
      }
      registerSecret(msg.token);
      ch.send({ type: 'ack' });
      note('token-received', { scopesReported: Array.isArray(msg.scopes) });
      finish(null, { token: msg.token, scopes: Array.isArray(msg.scopes) ? msg.scopes.map(String) : null });
    })().catch((e) => {
      note('connection-error', { error: String(e?.message ?? e).split('\n')[0] });
    }).finally(() => {
      socket.end();
      setTimeout(() => socket.destroy(), 500).unref();
    });
  });

  let timer = null;
  function finish(err, value) {
    clearTimeout(timer);
    if (server.listening) server.close();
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
  timer = setTimeout(() => finish(new Error(`token bridge: no token within ${Math.round(timeoutMs / 1000)} s`)), timeoutMs);
  timer.unref();
  note('listening');

  return {
    pairingCode: makePairingCode(pipeId, nonce),
    scopes,
    token: result,
    events,
    close: () => finish(new Error('token bridge: closed by the runner')),
  };
}
