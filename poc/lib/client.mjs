// Common procedure C1, steps 5 to 7 (docs/12-proof-of-concept-plan.md, "Common procedures"):
//
//   5  connect with AhpClient over WebSocketTransport with ?tkn=; initialize offering protocol
//      1.1.0 with clientId coteam-poc-<experiment>; record InitializeResult.protocolVersion
//   6  subscribe to ahp-root://; record RootState.agents[] (providers, protectedResources, models)
//   7  authenticate {channel: 'ahp-root://', resource, token} with the resource from
//      protectedResources; the token comes from a provider function and is never stored
//
// API used, from @microsoft/agent-host-protocol 1.1.0 as installed: AhpClient (connect,
// initialize, subscribe, request, dispatch, shutdown) from ./client, WebSocketTransport.connect
// from ./ws. AhpClient has no typed helper for authenticate, createSession, resolveSessionConfig,
// listSessions or disposeSession; they go through its generic request(method, params), which the
// package types against CommandMap. A `socket` (named pipe) endpoint uses ws-pipe.mjs instead of
// WebSocketTransport, which only dials TCP URLs.
//
// Every frame in both directions passes a TapTransport that writes it, redacted, to the run's
// evidence/.raw/ traffic file. Token fields are removed structurally before redaction, so neither
// the connection token nor the GitHub token reaches disk even in .raw/. The host's `ping` requests
// (about every 10 s) and our answers are counted instead of written one by one: the first exchange
// is kept as a sample.
//
// Server-to-client requests: the host sends `ping` to the client (run 20261129T193715Z-P0-8: id 1,
// 2, 3 ... every 10 s, params {channel: 'ahp-root://'}). AhpClient answers any server request with
// MethodNotFound unless a handler is installed with setServerRequestHandler (the package's own
// mechanism, client.d.ts). answerServerRequests installs one that answers `ping` with a null result
// and keeps MethodNotFound for everything else. A real 1.148.0 host accepts the null answer
// (verified by run 20261130T021254Z-P0-11: 59 pings in about 10 minutes, every 10.0 s, all 59
// answered with a null result, none with an error, and the host kept the connection throughout).
import { createWriteStream, mkdirSync } from 'node:fs';
import path from 'node:path';
import { JsonRpcErrorCodes, PROTOCOL_VERSION, SUPPORTED_PROTOCOL_VERSIONS } from '@microsoft/agent-host-protocol';
import { AhpClient, RpcError } from '@microsoft/agent-host-protocol/client';
import { WebSocketTransport } from '@microsoft/agent-host-protocol/ws';
import { requireConfirmedAccount } from './account-guard.mjs';
import { redact } from './evidence.mjs';
import { reportSlowRequests, reportWait } from './progress.mjs';
import { PipeWebSocketTransport } from './ws-pipe.mjs';

/**
 * C1 step 5 says "offering protocol 1.1.0". The package's own SUPPORTED_PROTOCOL_VERSIONS is
 * ['1.0.0', '0.9.0'] while its PROTOCOL_VERSION is '1.1.0', so the offer is set here explicitly.
 */
export const OFFERED_PROTOCOL_VERSIONS = ['1.1.0'];
/**
 * The Copilot harness's provider id in RootState.agents[] of a dedicated host on VS Code 1.148.0:
 * `copilotcli` (displayName "Copilot", "Copilot SDK agent running in the local agent host
 * process"), beside `claude` and `codex`. Seen in P0 step 6, run 20261129T145444Z-P0-4; the plan
 * and the research notes wrote `copilot`.
 */
export const COPILOT_PROVIDER = 'copilotcli';
export const PACKAGE_PROTOCOL = { PROTOCOL_VERSION, SUPPORTED_PROTOCOL_VERSIONS: [...SUPPORTED_PROTOCOL_VERSIONS] };
export const ROOT = 'ahp-root://';
const LOOPBACK = new Set(['127.0.0.1', '::1', '[::1]', 'localhost']);
const SECRET_KEYS = new Set(['token', 'accesstoken', 'connectiontoken', 'tkn']);

export const clientIdFor = (experiment) => `coteam-poc-${String(experiment).toLowerCase()}`;

/** Deep copy with every token-named field replaced, then the text redacted. */
export function redactMessage(message) {
  let value = message;
  if (typeof message === 'string') {
    try {
      value = JSON.parse(message);
    } catch {
      return redact(message);
    }
  }
  const scrub = (v) => {
    if (Array.isArray(v)) return v.map(scrub);
    if (v && typeof v === 'object') {
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, SECRET_KEYS.has(k.toLowerCase()) && typeof x === 'string' ? '[REDACTED]' : scrub(x)]));
    }
    return v;
  };
  return redact(JSON.stringify(scrub(value)));
}

/**
 * Records frames (redacted) to a JSONL file and keeps counts and notable notifications in memory.
 * The host's `ping` requests and our answers are counted in `stats.pings` (received, answered
 * with a result, answered with an error, first and last time, shortest and longest interval);
 * only the first exchange is written to the file, marked `sample`.
 */
export function trafficRecorder(file) {
  if (file) mkdirSync(path.dirname(file), { recursive: true });
  const out = file ? createWriteStream(file, { flags: 'a' }) : null;
  const started = performance.now();
  const stats = { framesIn: 0, framesOut: 0, methods: {}, actions: {}, notifications: [], pings: { received: 0, answeredWithResult: 0, answeredWithError: 0, errors: [], firstMs: null, lastMs: null, minIntervalMs: null, maxIntervalMs: null, written: 0 } };
  const pingIds = new Map();
  const onFrame = (dir, frame) => {
    let msg = frame;
    if (dir === 'in') msg = frame.kind === 'text' ? frame.text : frame.kind === 'parsed' ? frame.message : new TextDecoder().decode(frame.data);
    let obj = null;
    try {
      obj = typeof msg === 'string' ? JSON.parse(msg) : msg;
    } catch {
      // not JSON
    }
    const ms = Math.round(performance.now() - started);
    if (dir === 'in') stats.framesIn += 1;
    else stats.framesOut += 1;
    const method = obj?.method;
    if (method) stats.methods[`${dir}:${method}`] = (stats.methods[`${dir}:${method}`] ?? 0) + 1;
    const actionType = obj?.method === 'action' ? obj.params?.action?.type : obj?.method === 'dispatchAction' ? obj.params?.action?.type : null;
    if (actionType) stats.actions[`${dir}:${actionType}`] = (stats.actions[`${dir}:${actionType}`] ?? 0) + 1;
    if (dir === 'in' && (method === 'root/progress' || method === 'auth/required')) {
      stats.notifications.push({ ms, method, params: JSON.parse(redactMessage(obj.params ?? {})) });
    }
    // The host's ping (a request to us) and our answer to it: counted; only the first pair written.
    let sample = false;
    const p = stats.pings;
    if (dir === 'in' && method === 'ping' && obj?.id !== undefined) {
      if (p.lastMs != null) {
        const gap = ms - p.lastMs;
        p.minIntervalMs = p.minIntervalMs == null ? gap : Math.min(p.minIntervalMs, gap);
        p.maxIntervalMs = p.maxIntervalMs == null ? gap : Math.max(p.maxIntervalMs, gap);
      }
      p.received += 1;
      p.firstMs ??= ms;
      p.lastMs = ms;
      sample = p.received === 1;
      pingIds.set(obj.id, sample);
      if (!sample) return;
    } else if (dir === 'out' && obj && !obj.method && obj.id !== undefined && pingIds.has(obj.id)) {
      sample = pingIds.get(obj.id);
      pingIds.delete(obj.id);
      if (obj.error) {
        p.answeredWithError += 1;
        if (p.errors.length < 5) p.errors.push({ code: obj.error.code, message: redact(String(obj.error.message ?? '')) });
      } else if ('result' in obj) p.answeredWithResult += 1;
      if (!sample) return;
    }
    if (sample) p.written += 1;
    const safe = obj && typeof obj === 'object' ? JSON.parse(redactMessage(obj)) : redact(String(msg));
    out?.write(`${JSON.stringify({ t: Math.round((performance.now() - started) * 1000) / 1000, dir, msg: safe, ...(sample ? { sample: 'first ping exchange only; later pings are counted (c1-host.json#traffic.pings), not written' } : {}) })}\n`);
  };
  return { onFrame, stats, close: () => out?.end() };
}

/**
 * Answers the host's requests to the client (AhpClient.setServerRequestHandler). `ping`, which the
 * 1.148.0 host sends about every 10 s on `ahp-root://`, gets a null result: the package types
 * `ping` with `result: null` and "Ping carries no payload in either direction; the response itself
 * is the signal" (types/common/commands.d.ts, PingParams; documented there as client to server,
 * while the host sends it the other way, which the package's ServerCommandMap does not list).
 * Every other method keeps the package's default answer, MethodNotFound (-32601). The host
 * accepted the null answer in run P0-11 (59 of 59, over about 10 minutes). Returns the counts:
 * { ping, other: { <method>: n } }.
 */
export function answerServerRequests(client) {
  const counts = { ping: 0, other: {} };
  client.setServerRequestHandler(async (method) => {
    if (method === 'ping') {
      counts.ping += 1;
      return null;
    }
    counts.other[method] = (counts.other[method] ?? 0) + 1;
    throw new RpcError(JsonRpcErrorCodes.MethodNotFound, `no handler for server method "${method}"`);
  });
  return counts;
}

/** Wraps an AhpTransport and reports every frame to onFrame(direction, frameOrMessage). */
export class TapTransport {
  constructor(inner, onFrame) {
    this.inner = inner;
    this.onFrame = onFrame;
  }

  send(message) {
    try {
      this.onFrame('out', message);
    } catch {
      // recording must never break the connection
    }
    return this.inner.send(message);
  }

  async recv() {
    const frame = await this.inner.recv();
    if (frame) {
      try {
        this.onFrame('in', frame);
      } catch {
        // ignore
      }
    }
    return frame;
  }

  close() {
    return this.inner.close();
  }
}

/** Opens the transport for a registry endpoint. Loopback only; the token travels as ?tkn=. */
export async function openTransport(endpoint, connectionToken, { attempts = 3, retryMs = 1000, timeoutMs = 10_000 } = {}) {
  const query = `/?tkn=${encodeURIComponent(connectionToken)}`;
  let lastError = null;
  for (let i = 0; i < attempts; i += 1) {
    try {
      if (endpoint?.type === 'tcp') {
        const host = String(endpoint.host ?? 'localhost');
        if (!LOOPBACK.has(host.toLowerCase())) throw new Error(`refusing non-loopback endpoint host (${host})`);
        const hostForUrl = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
        const transport = await WebSocketTransport.connect(`ws://${hostForUrl}:${Number(endpoint.port)}${query}`);
        return { transport, kind: 'tcp', via: 'WebSocketTransport (@microsoft/agent-host-protocol/ws)' };
      }
      if (endpoint?.type === 'socket') {
        const transport = await PipeWebSocketTransport.connect(endpoint.path, { requestPath: query, timeoutMs });
        return { transport, kind: 'socket', via: 'PipeWebSocketTransport (poc/lib/ws-pipe.mjs)' };
      }
      throw new Error(`unknown endpoint type: ${endpoint?.type ?? 'none'}`);
    } catch (e) {
      lastError = e;
      if (/refusing|unknown endpoint/.test(e.message)) break;
      await new Promise((r) => setTimeout(r, retryMs));
    }
  }
  throw new Error(`could not open the endpoint: ${redact(lastError?.message ?? 'unknown error')}`);
}

/** Error details safe for evidence (no params, message redacted). */
export function rpcErrorInfo(e) {
  if (e instanceof RpcError) return { kind: 'rpc', code: e.code, message: redact(e.message), data: e.data === undefined ? undefined : JSON.parse(redactMessage(e.data)) };
  return { kind: e?.constructor?.name ?? 'Error', message: redact(String(e?.message ?? e)) };
}

/**
 * C1 step 5. Returns the connected client, the InitializeResult and the counts of the host's
 * requests the client answered (answerServerRequests). The handler is installed before the receive
 * loop starts, so even a ping that arrives during initialize gets its null result. Every request
 * the host takes more than 10 s to answer is reported on the terminal (lib/progress.mjs).
 */
export async function connectAndInitialize({ endpoint, connectionToken, clientId, onFrame, requestTimeoutMs = 60_000, print }) {
  const opened = await openTransport(endpoint, connectionToken);
  const transport = onFrame ? new TapTransport(opened.transport, onFrame) : opened.transport;
  const client = new AhpClient(transport, { requestTimeoutMs });
  const serverRequests = answerServerRequests(client);
  reportSlowRequests(client, { maxMs: requestTimeoutMs, ...(print ? { print } : {}) });
  client.connect();
  try {
    const init = await client.initialize({ clientId, protocolVersions: OFFERED_PROTOCOL_VERSIONS });
    return { client, transportKind: opened.kind, transportVia: opened.via, init, serverRequests };
  } catch (e) {
    await client.shutdown().catch(() => {});
    const err = new Error(`initialize failed: ${rpcErrorInfo(e).message}`);
    err.info = rpcErrorInfo(e);
    throw err;
  }
}

/** The parts of InitializeResult worth keeping (snapshots summarised, not copied). */
export function summarizeInit(init) {
  return {
    protocolVersion: init.protocolVersion,
    offered: OFFERED_PROTOCOL_VERSIONS,
    serverSeq: init.serverSeq,
    serverInfo: init.serverInfo ?? null,
    environment: init.environment ?? null,
    defaultDirectoryPresent: Boolean(init.defaultDirectory),
    completionTriggerCharacters: init.completionTriggerCharacters ?? null,
    terminalCommandPrefix: init.terminalCommandPrefix ?? null,
    metaKeys: Object.keys(init._meta ?? {}),
    snapshotResources: (init.snapshots ?? []).map((s) => s.resource),
    otherKeys: Object.keys(init).filter((k) => !['protocolVersion', 'serverSeq', 'serverInfo', 'environment', 'defaultDirectory', 'completionTriggerCharacters', 'terminalCommandPrefix', '_meta', 'snapshots'].includes(k)),
  };
}

/** C1 step 6. Subscribes to the root channel and returns its snapshot state. */
export async function subscribeRoot(client) {
  const { result, subscription } = await client.subscribe(ROOT);
  return { root: result.snapshot?.state ?? null, fromSeq: result.snapshot?.fromSeq ?? null, subscription };
}

/** The root configuration value the 1.148.0 host uses for a provider's model catalogue status. */
export const MODEL_CATALOG_STATUS_KEY = (provider) => `vscode.agentModelCatalog.status.${provider}`;

/**
 * After authenticate: waits up to timeoutMs for the provider's model list. In run
 * 20261129T171145Z-P0-6 the root snapshot read 3 ms after authenticate answered listed no
 * `copilotcli` models, its serverSeq had not moved since startup, and the root configuration value
 * `vscode.agentModelCatalog.status.copilotcli` was `pending`; the runner read it once and moved on.
 * The package documents `root/agentsChanged` ("Fired when available agent backends or their models
 * change") and `root/configChanged`; that the list arrives through them after sign-in is inferred.
 * Subscribes to the root channel, applies those two actions, and ends as soon as the provider lists
 * models or its catalogue status leaves `pending`. Never throws. Returns
 * { outcome: 'models-listed'|'status-changed'|'timeout'|'error', waitedMs, models, statusBefore,
 * statusAfter, actions, root }.
 */
export async function waitForModels(client, { provider = COPILOT_PROVIDER, timeoutMs = 30_000, print } = {}) {
  const started = Date.now();
  const key = MODEL_CATALOG_STATUS_KEY(provider);
  const out = { outcome: 'timeout', waitedMs: 0, models: [], statusBefore: null, statusAfter: null, actions: [], root: null };
  let sub;
  let root = null;
  const progress = reportWait(() => `the ${provider} model list (${out.actions.length} root actions so far; ${key} ${root?.config?.values?.[key] ?? 'absent'})`, { maxMs: timeoutMs, ...(print ? { print } : {}) });
  try {
    const r = await client.subscribe(ROOT);
    sub = r.subscription;
    root = r.result.snapshot?.state ?? null;
    out.statusBefore = root?.config?.values?.[key] ?? null;
    const modelsOf = (s) => (s?.agents ?? []).find((a) => a.provider === provider)?.models ?? [];
    const statusLeftPending = () => {
      const status = root?.config?.values?.[key];
      return status != null && status !== 'pending';
    };
    let result = modelsOf(root).length ? 'models-listed' : null;
    if (!result) {
      // A status that leaves `pending` without models gets a short grace for root/agentsChanged.
      const GRACE_MS = 3000;
      result = await new Promise((resolve) => {
        const timer = setTimeout(() => resolve('timeout'), timeoutMs);
        let grace = null;
        const end = (r) => {
          clearTimeout(timer);
          clearTimeout(grace);
          resolve(r);
        };
        if (statusLeftPending()) grace = setTimeout(() => end('status-changed'), GRACE_MS);
        (async () => {
          for await (const ev of sub) {
            if (ev.type !== 'action') continue;
            const a = ev.params.action;
            out.actions.push({ ms: Date.now() - started, type: a.type });
            if (a.type === 'root/agentsChanged' && root) root = { ...root, agents: a.agents };
            if (a.type === 'root/configChanged' && root) root = { ...root, config: { ...root.config, values: a.replace ? { ...a.config } : { ...(root.config?.values ?? {}), ...a.config } } };
            if (modelsOf(root).length) return end('models-listed');
            if (!grace && statusLeftPending()) grace = setTimeout(() => end('status-changed'), GRACE_MS);
          }
          return undefined;
        })().catch(() => end('error'));
      });
    }
    out.outcome = result;
    out.root = root;
    out.models = modelsOf(root).map((m) => m.id);
    out.statusAfter = root?.config?.values?.[key] ?? null;
  } catch (e) {
    out.outcome = 'error';
    out.error = rpcErrorInfo(e);
  } finally {
    progress.stop();
    out.waitedMs = Date.now() - started;
    sub?.close().catch(() => {});
  }
  return out;
}

/** RootState.agents[]: providers, protected resources and models, for evidence. */
export function summarizeRoot(root) {
  return {
    activeSessions: root?.activeSessions ?? null,
    configKeys: Object.keys(root?.config?.schema?.properties ?? {}),
    agents: (root?.agents ?? []).map((a) => ({
      provider: a.provider,
      displayName: a.displayName,
      description: a.description,
      capabilities: a.capabilities ?? null,
      protectedResources: (a.protectedResources ?? []).map((r) => ({
        resource: r.resource,
        resource_name: r.resource_name ?? null,
        authorization_servers: r.authorization_servers ?? null,
        scopes_supported: r.scopes_supported ?? null,
        required: r.required ?? null,
      })),
      models: (a.models ?? []).map((m) => ({ id: m.id, name: m.name, vendor: m.vendor ?? null, policyState: m.policyState ?? null, maxContextWindow: m.maxContextWindow ?? null, supportsVision: m.supportsVision ?? null })),
      customizations: (a.customizations ?? []).length,
    })),
  };
}

/** The protected resource for authenticate: the provider's first required one, else its first. */
export function pickProtectedResource(root, provider = COPILOT_PROVIDER) {
  const agent = (root?.agents ?? []).find((a) => a.provider === provider);
  const list = agent?.protectedResources ?? [];
  const chosen = list.find((r) => r.required !== false) ?? list[0] ?? null;
  return chosen ? { resource: chosen.resource, scopes: chosen.scopes_supported ?? null, count: list.length, provider } : null;
}

/**
 * C1 step 7. tokenProvider is an async function returning { token, scopes? }; it is called once
 * and its result is dropped after the request. The token is never logged or returned. `account`
 * is the account guard's confirmation (lib/account-guard.mjs): without it nothing is sent.
 * Returns the host's result object (`result`) for the plan check that follows.
 */
export async function authenticate(client, { resource, tokenProvider, account }) {
  requireConfirmedAccount(account, 'authenticate');
  const started = Date.now();
  let supplied = await tokenProvider();
  const params = { channel: ROOT, resource, token: supplied.token };
  const scopes = Array.isArray(supplied.scopes) ? [...supplied.scopes] : null;
  supplied = null;
  try {
    const result = await client.request('authenticate', params);
    return { ok: true, resource, scopesSent: false, scopesGranted: scopes, ms: Date.now() - started, result: result ?? null };
  } catch (e) {
    return { ok: false, resource, error: rpcErrorInfo(e), ms: Date.now() - started };
  } finally {
    params.token = '[REDACTED]';
  }
}
