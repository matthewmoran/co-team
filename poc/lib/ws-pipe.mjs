// A minimal WebSocket client (RFC 6455) over a Windows named pipe, implementing the AhpTransport
// interface of @microsoft/agent-host-protocol/client ({ send, recv, close }).
//
// Why it exists: the package's WebSocketTransport is built on the global WebSocket, which only
// dials ws:// and wss:// URLs over TCP. A registry entry of `endpoint.type: 'socket'` (a named
// pipe; docs/research-notes/agent-host-protocol-client-capabilities.md, section 9) cannot be
// reached with it. A TCP endpoint (`type: 'tcp'`) uses the package's own WebSocketTransport.
//
// Text frames only on send; text and binary accepted on receive; pings answered; fragmented
// messages reassembled. The pipe path and the request path (which carries `?tkn=`) are held in
// memory and never logged. Only the standard library is used.
import { createHash, randomBytes } from 'node:crypto';
import net from 'node:net';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_MESSAGE_BYTES = 64 * 1024 * 1024;

export const OPCODE = { continuation: 0x0, text: 0x1, binary: 0x2, close: 0x8, ping: 0x9, pong: 0xa };

/** The Sec-WebSocket-Accept value for a key (RFC 6455 section 4.2.2). */
export function acceptFor(key) {
  return createHash('sha1').update(key + GUID).digest('base64');
}

/** One frame. Client-to-server frames must be masked; server-to-client frames must not. */
export function encodeFrame(opcode, payload, { mask = true, fin = true } = {}) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(payload ?? '', 'utf8');
  const len = data.length;
  const head = [((fin ? 0x80 : 0) | opcode) & 0xff];
  const maskBit = mask ? 0x80 : 0;
  let ext = Buffer.alloc(0);
  if (len < 126) head.push(maskBit | len);
  else if (len < 65536) {
    head.push(maskBit | 126);
    ext = Buffer.alloc(2);
    ext.writeUInt16BE(len);
  } else {
    head.push(maskBit | 127);
    ext = Buffer.alloc(8);
    ext.writeBigUInt64BE(BigInt(len));
  }
  if (!mask) return Buffer.concat([Buffer.from(head), ext, data]);
  const key = randomBytes(4);
  const masked = Buffer.alloc(len);
  for (let i = 0; i < len; i += 1) masked[i] = data[i] ^ key[i & 3];
  return Buffer.concat([Buffer.from(head), ext, key, masked]);
}

/** Incremental frame parser. push() returns the complete frames found so far. */
export class FrameParser {
  constructor({ expectMasked }) {
    this.expectMasked = expectMasked;
    this.buf = Buffer.alloc(0);
  }

  push(chunk) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    const frames = [];
    for (;;) {
      if (this.buf.length < 2) break;
      const b0 = this.buf[0];
      const b1 = this.buf[1];
      const masked = (b1 & 0x80) !== 0;
      if (masked !== this.expectMasked) throw new Error(masked ? 'unexpected masked frame' : 'unmasked client frame');
      let len = b1 & 0x7f;
      let off = 2;
      if (len === 126) {
        if (this.buf.length < 4) break;
        len = this.buf.readUInt16BE(2);
        off = 4;
      } else if (len === 127) {
        if (this.buf.length < 10) break;
        const big = this.buf.readBigUInt64BE(2);
        if (big > BigInt(MAX_MESSAGE_BYTES)) throw new Error('frame too large');
        len = Number(big);
        off = 10;
      }
      const keyLen = masked ? 4 : 0;
      if (this.buf.length < off + keyLen + len) break;
      let payload = this.buf.subarray(off + keyLen, off + keyLen + len);
      if (masked) {
        const key = this.buf.subarray(off, off + 4);
        const out = Buffer.alloc(len);
        for (let i = 0; i < len; i += 1) out[i] = payload[i] ^ key[i & 3];
        payload = out;
      } else {
        payload = Buffer.from(payload);
      }
      frames.push({ fin: (b0 & 0x80) !== 0, opcode: b0 & 0x0f, payload });
      this.buf = this.buf.subarray(off + keyLen + len);
    }
    return frames;
  }
}

class TransportClosed extends Error {
  constructor(kind, message) {
    super(message);
    this.kind = kind;
  }
}

/**
 * AhpTransport over a WebSocket on a named pipe. `requestPath` is the HTTP request target, for
 * example `/?tkn=<token>`; it is sent once in the upgrade request and not kept afterwards.
 */
export class PipeWebSocketTransport {
  static connect(pipePath, { requestPath = '/', host = 'localhost', timeoutMs = 10_000 } = {}) {
    return new Promise((resolve, reject) => {
      const socket = net.connect(pipePath);
      const key = randomBytes(16).toString('base64');
      let head = Buffer.alloc(0);
      let settled = false;
      const timer = setTimeout(() => fail(new TransportClosed('io', 'websocket upgrade timed out')), timeoutMs);
      const fail = (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        socket.destroy();
        reject(err);
      };
      socket.once('error', (e) => fail(new TransportClosed('io', `pipe connect failed: ${e.code ?? 'error'}`)));
      socket.once('connect', () => {
        socket.write([
          `GET ${requestPath} HTTP/1.1`,
          `Host: ${host}`,
          'Upgrade: websocket',
          'Connection: Upgrade',
          `Sec-WebSocket-Key: ${key}`,
          'Sec-WebSocket-Version: 13',
          '',
          '',
        ].join('\r\n'));
      });
      const onData = (chunk) => {
        head = Buffer.concat([head, chunk]);
        const end = head.indexOf('\r\n\r\n');
        if (end === -1) {
          if (head.length > 16 * 1024) fail(new TransportClosed('protocol', 'upgrade response too large'));
          return;
        }
        socket.off('data', onData);
        const lines = head.subarray(0, end).toString('latin1').split('\r\n');
        const status = /^HTTP\/1\.1 (\d{3})/.exec(lines[0] ?? '')?.[1];
        const headers = Object.fromEntries(lines.slice(1).map((l) => {
          const i = l.indexOf(':');
          return [l.slice(0, i).trim().toLowerCase(), l.slice(i + 1).trim()];
        }));
        if (status !== '101') return fail(new TransportClosed('closed', `websocket upgrade refused (HTTP ${status ?? '?'})`));
        if (headers['sec-websocket-accept'] !== acceptFor(key)) return fail(new TransportClosed('protocol', 'bad Sec-WebSocket-Accept'));
        settled = true;
        clearTimeout(timer);
        socket.removeAllListeners('error');
        resolve(new PipeWebSocketTransport(socket, head.subarray(end + 4)));
      };
      socket.on('data', onData);
    });
  }

  constructor(socket, rest) {
    this.socket = socket;
    this.parser = new FrameParser({ expectMasked: false });
    this.inbox = [];
    this.waiters = [];
    this.error = null;
    this.closed = false;
    this.fragments = null;
    socket.on('data', (chunk) => this.onData(chunk));
    socket.on('error', (e) => this.fail(new TransportClosed('io', `pipe error: ${e.code ?? 'error'}`)));
    socket.on('close', () => {
      if (!this.closed) this.fail(new TransportClosed('closed', 'pipe closed without a close frame'));
    });
    if (rest.length) this.onData(rest);
  }

  onData(chunk) {
    let frames;
    try {
      frames = this.parser.push(chunk);
    } catch (e) {
      this.fail(new TransportClosed('protocol', e.message));
      return;
    }
    for (const f of frames) {
      if (f.opcode === OPCODE.ping) {
        this.writeFrame(OPCODE.pong, f.payload);
      } else if (f.opcode === OPCODE.pong) {
        // ignored
      } else if (f.opcode === OPCODE.close) {
        this.writeFrame(OPCODE.close, f.payload.subarray(0, 2));
        this.closed = true;
        this.socket.end();
        this.drain(null);
      } else if (f.opcode === OPCODE.text || f.opcode === OPCODE.binary) {
        if (f.fin) this.deliver(f.opcode, f.payload);
        else this.fragments = { opcode: f.opcode, parts: [f.payload] };
      } else if (f.opcode === OPCODE.continuation && this.fragments) {
        this.fragments.parts.push(f.payload);
        if (f.fin) {
          const { opcode, parts } = this.fragments;
          this.fragments = null;
          this.deliver(opcode, Buffer.concat(parts));
        }
      }
    }
  }

  deliver(opcode, payload) {
    const frame = opcode === OPCODE.text ? { kind: 'text', text: payload.toString('utf8') } : { kind: 'binary', data: new Uint8Array(payload) };
    const w = this.waiters.shift();
    if (w) w.resolve(frame);
    else this.inbox.push(frame);
  }

  drain(value) {
    for (const w of this.waiters.splice(0)) w.resolve(value);
  }

  fail(err) {
    if (this.error || this.closed) return;
    this.error = err;
    for (const w of this.waiters.splice(0)) w.reject(err);
  }

  writeFrame(opcode, payload) {
    if (this.socket.writable) this.socket.write(encodeFrame(opcode, payload, { mask: true }));
  }

  send(message) {
    if (this.closed) throw new TransportClosed('closed', 'transport closed');
    if (this.error) throw this.error;
    this.writeFrame(OPCODE.text, typeof message === 'string' ? message : JSON.stringify(message));
  }

  recv() {
    if (this.inbox.length) return Promise.resolve(this.inbox.shift());
    if (this.error) return Promise.reject(this.error);
    if (this.closed) return Promise.resolve(null);
    return new Promise((resolve, reject) => this.waiters.push({ resolve, reject }));
  }

  close() {
    if (!this.closed && !this.error) {
      const code = Buffer.alloc(2);
      code.writeUInt16BE(1000);
      this.writeFrame(OPCODE.close, code);
    }
    this.closed = true;
    this.drain(null);
    this.socket.end();
    setTimeout(() => this.socket.destroy(), 1000).unref();
    return Promise.resolve();
  }
}
