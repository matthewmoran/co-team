// Token bridge protocol, shared by the extension (extension.js) and the PoC runner
// (poc/lib/token-bridge-listener.mjs). CommonJS so the extension needs no build step.
//
// The runner serves a named pipe with a random name and prints a pairing code:
//   ctpoc1.<pipeId: 32 hex>.<nonce: 32 random bytes, base64url>
// The owner pastes it into the bridge command. Newline-delimited JSON over the pipe:
//   bridge -> runner  {type:'hello', protocol, clientChallenge}
//   runner -> bridge  {type:'challenge', serverChallenge, serverProof}   serverProof = HMAC(nonce, server|cc|sc)
//   bridge -> runner  {type:'proof', clientProof}                        clientProof = HMAC(nonce, client|sc|cc)
//   runner -> bridge  {type:'ready', scopes} or {type:'rejected', reason}
//   bridge -> runner  {type:'token', token, scopes, provider, account: {label}} or {type:'declined', reason}
//   runner -> bridge  {type:'ack'}
// Both sides prove knowledge of the nonce without sending it, so neither a process squatting on
// the pipe name nor a client without the code learns anything. The runner accepts one token per
// nonce and a few wrong proofs before it closes. The token is never written, logged or put in an
// error message on either side.
//
// Version 2 (2026-11-29, account guard): the token comes only from VS Code's `github`
// authentication provider (AUTH_PROVIDER_ID; never `github-enterprise`), and the bridge sends the
// account label VS Code reports for that session, so the runner can show it to the owner and
// compare it with the personal login the owner expects (poc/lib/account-guard.mjs). The label is
// held in memory only, like the token. A version 1 bridge is refused at `hello`.
'use strict';

const crypto = require('node:crypto');
const net = require('node:net');

const PROTOCOL = 'coteam-poc-token-bridge/2';
/** The only VS Code authentication provider the bridge asks; never 'github-enterprise'. */
const AUTH_PROVIDER_ID = 'github';
const MAX_LABEL = 256;
const PAIRING_PREFIX = 'ctpoc1';
const PIPE_PREFIX = '\\\\.\\pipe\\coteam-poc-token-bridge-';
const MAX_LINE = 64 * 1024;
const PIPE_ID = /^[0-9a-f]{32}$/;
const NONCE = /^[A-Za-z0-9_-]{43}$/;

const pipePathFor = (pipeId) => `${PIPE_PREFIX}${pipeId}`;
const makePairingCode = (pipeId, nonce) => `${PAIRING_PREFIX}.${pipeId}.${nonce}`;

function parsePairingCode(code) {
  const parts = String(code ?? '').trim().split('.');
  if (parts.length !== 3 || parts[0] !== PAIRING_PREFIX || !PIPE_ID.test(parts[1]) || !NONCE.test(parts[2])) {
    throw new Error('not a co-team PoC pairing code');
  }
  return { pipeId: parts[1], nonce: parts[2] };
}

const randomChallenge = () => crypto.randomBytes(16).toString('base64url');
const proof = (nonce, role, a, b) => crypto.createHmac('sha256', Buffer.from(nonce, 'base64url')).update(`${PROTOCOL}|${role}|${a}|${b}`).digest('base64url');

function safeEqual(a, b) {
  const x = Buffer.from(String(a ?? ''));
  const y = Buffer.from(String(b ?? ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** Newline-delimited JSON on a socket; next() waits for one message. */
class LineChannel {
  constructor(socket) {
    this.socket = socket;
    this.buf = '';
    this.queue = [];
    this.waiters = [];
    this.ended = false;
    socket.setEncoding('utf8');
    socket.on('data', (chunk) => {
      this.buf += chunk;
      if (this.buf.length > MAX_LINE) {
        this.fail(new Error('message too large'));
        socket.destroy();
        return;
      }
      let i;
      while ((i = this.buf.indexOf('\n')) !== -1) {
        const line = this.buf.slice(0, i);
        this.buf = this.buf.slice(i + 1);
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          this.fail(new Error('malformed message'));
          socket.destroy();
          return;
        }
        const w = this.waiters.shift();
        if (w) w.resolve(msg);
        else this.queue.push(msg);
      }
    });
    const end = () => {
      this.ended = true;
      this.fail(new Error('connection closed'));
    };
    socket.on('end', end);
    socket.on('close', end);
    socket.on('error', () => end());
  }

  fail(err) {
    for (const w of this.waiters.splice(0)) w.reject(err);
  }

  /** Writes one message, never to a connection the other side has ended (it would go nowhere). */
  send(obj) {
    if (this.ended || this.socket.destroyed || !this.socket.writable) return false;
    this.socket.write(`${JSON.stringify(obj)}\n`);
    return true;
  }

  next(timeoutMs, what = 'message') {
    if (this.queue.length) return Promise.resolve(this.queue.shift());
    if (this.ended) return Promise.reject(new Error('connection closed'));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const i = this.waiters.indexOf(entry);
        if (i !== -1) this.waiters.splice(i, 1);
        reject(new Error(`timed out waiting for ${what}`));
      }, timeoutMs);
      const entry = {
        resolve: (m) => {
          clearTimeout(timer);
          resolve(m);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      };
      this.waiters.push(entry);
    });
  }
}

function connectPipe(pipePath, timeoutMs) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(pipePath);
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error('timed out connecting to the runner'));
    }, timeoutMs);
    socket.once('connect', () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.once('error', (e) => {
      clearTimeout(timer);
      reject(new Error(`cannot reach the runner (${e.code ?? 'error'}); is it waiting for the token?`));
    });
  });
}

/** What the bridge says when the owner answers after the runner has ended the connection. */
const RUN_ENDED = 'that test run has already ended; nothing was sent; start the run again';

/**
 * Bridge side. getSession(scopes) returns { token, scopes, accountLabel, provider } (the session
 * VS Code's `github` provider gave) and is called only after both proofs succeed and the scopes
 * are allowed. confirmSend({ scopes, accountLabel }) then asks the owner; only a yes sends the
 * token with the account label. Resolves { sent, scopes?, accountLabel?, reason?, ended? }; never
 * returns the token.
 *
 * The owner's dialog can outlive the run (2026-11-30, run 20261130T021254Z-P0-11: the runner had
 * ended the connection minutes before). The connection's end is tracked (LineChannel.ended), and a
 * token is never written to a connection the runner has ended: after getSession and after the
 * owner's answer the bridge checks, and returns { sent: false, ended: true, reason: RUN_ENDED }.
 */
async function sendTokenOverPipe({ pairingCode, getSession, confirmSend = async () => true, allowedScopes = null, timeoutMs = 30_000, consentTimeoutMs = 300_000 }) {
  const { pipeId, nonce } = parsePairingCode(pairingCode);
  const socket = await connectPipe(pipePathFor(pipeId), timeoutMs);
  const ch = new LineChannel(socket);
  try {
    const clientChallenge = randomChallenge();
    ch.send({ type: 'hello', protocol: PROTOCOL, clientChallenge });
    const challenge = await ch.next(timeoutMs, 'the runner challenge');
    if (challenge.type !== 'challenge' || !safeEqual(challenge.serverProof, proof(nonce, 'server', clientChallenge, challenge.serverChallenge))) {
      return { sent: false, reason: 'the pipe server did not prove the pairing code; nothing was sent' };
    }
    ch.send({ type: 'proof', clientProof: proof(nonce, 'client', challenge.serverChallenge, clientChallenge) });
    const ready = await ch.next(timeoutMs, 'the runner answer');
    if (ready.type !== 'ready') return { sent: false, reason: `the runner rejected the pairing code (${ready.reason ?? ready.type})` };
    const scopes = Array.isArray(ready.scopes) ? ready.scopes.map(String) : [];
    if (allowedScopes && scopes.some((s) => !allowedScopes.includes(s))) {
      ch.send({ type: 'declined', reason: 'scope-not-allowed' });
      return { sent: false, reason: `the runner asked for scopes outside ALLOWED_SCOPES: ${scopes.filter((s) => !allowedScopes.includes(s)).join(', ')}` };
    }
    let session = await getSession(scopes);
    if (ch.ended) {
      session = null;
      return { sent: false, ended: true, reason: RUN_ENDED };
    }
    if (!session || typeof session.token !== 'string' || !session.token) {
      ch.send({ type: 'declined', reason: 'no-session' });
      return { sent: false, reason: 'no GitHub session was obtained' };
    }
    if (session.provider !== AUTH_PROVIDER_ID) {
      session = null;
      ch.send({ type: 'declined', reason: 'wrong-provider' });
      return { sent: false, reason: `the session is not from VS Code's ${AUTH_PROVIDER_ID} provider; nothing was sent` };
    }
    const accountLabel = typeof session.accountLabel === 'string' && session.accountLabel && session.accountLabel.length <= MAX_LABEL ? session.accountLabel : null;
    if (!accountLabel) {
      session = null;
      ch.send({ type: 'declined', reason: 'no-account-label' });
      return { sent: false, reason: 'VS Code reported no account label for the session; nothing was sent' };
    }
    const granted = Array.isArray(session.scopes) ? session.scopes.map(String) : null;
    const yes = await confirmSend({ scopes, accountLabel });
    // The runner may have ended while the dialog was open: nothing is written to that connection.
    if (ch.ended) {
      session = null;
      return { sent: false, ended: true, reason: RUN_ENDED };
    }
    if (!yes) {
      session = null;
      ch.send({ type: 'declined', reason: 'owner-declined' });
      return { sent: false, reason: 'declined' };
    }
    if (!ch.send({ type: 'token', token: session.token, scopes: granted, provider: AUTH_PROVIDER_ID, account: { label: accountLabel } })) {
      session = null;
      return { sent: false, ended: true, reason: RUN_ENDED };
    }
    session = null;
    let ack;
    try {
      ack = await ch.next(consentTimeoutMs, 'the runner acknowledgement');
    } catch {
      return { sent: false, reason: 'the test run ended before it confirmed the token; look at its terminal' };
    }
    return ack.type === 'ack' ? { sent: true, scopes: granted, accountLabel } : { sent: false, reason: `unexpected answer ${ack.type}` };
  } finally {
    socket.end();
    setTimeout(() => socket.destroy(), 500).unref?.();
  }
}

module.exports = {
  PROTOCOL,
  AUTH_PROVIDER_ID,
  MAX_LABEL,
  PAIRING_PREFIX,
  PIPE_PREFIX,
  pipePathFor,
  makePairingCode,
  parsePairingCode,
  randomChallenge,
  proof,
  safeEqual,
  LineChannel,
  RUN_ENDED,
  sendTokenOverPipe,
};
