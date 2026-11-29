// Common procedures C2 (create a session), C3 (send a turn) and C4 (answer a confirmation) of
// docs/12-proof-of-concept-plan.md, on an AhpClient that C1 connected and authenticated.
//
// State is kept with the package's own reducers (sessionReducer, chatReducer from
// @microsoft/agent-host-protocol) applied to subscription snapshots and server action envelopes.
// Action type strings are the package's ActionType values.
//
// Verified by run 20261129T193715Z-P0-8 (1.148.0): the session address `copilotcli:/<uuid>`; a new
// session's snapshot is `lifecycle: 'creating'` with its default chat, our active client and the
// config values (VS Code's keys: `isolation`, `autoApprove`, `effectiveApprovalMode`), and it stays
// `creating`, unlisted by listSessions, until its first turn (READY_GRACE_MS below; the reason was
// read in the host bundle, not in the protocol). The run flow over these pieces is
// lib/session-flow.mjs.
//
// Verified by run 20261129T202203Z-P0-9 (1.148.0): the first turn makes a provisional session
// ready (session/ready 247 ms after chat/turnStarted), its default chat can be subscribed while it
// is provisional, and listSessions lists it after the turn; the shell tool is `powershell` with
// `_meta.toolKind` `terminal` and toolInput `{"command": ..., "description": ...}`; and under
// `autoApprove: 'default'` ("Manual permissions") the host ran that read-only command with
// `confirmed: 'not-needed'`, without asking the client: manual approval does not mean every call
// asks (which calls the host runs by itself is Unverified).
//
// Unverified, and recorded by the scripts so a real turn settles them:
// - the Copilot harness's confirmation option ids (C4 selects only a once-only approve option);
// - how the harness presents a file edit for confirmation, and whether it asks at all for an edit
//   inside the working directory (makeFileEditPolicy records every request in full).
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ActionType, changesetReducer, chatReducer, sessionReducer } from '@microsoft/agent-host-protocol';
import { requireConfirmedAccount } from './account-guard.mjs';
import { redact } from './evidence.mjs';
import { COPILOT_PROVIDER, rpcErrorInfo } from './client.mjs';
import { BudgetGateError } from './ledger.mjs';
import { APPDATA, HOME, LOCALAPPDATA } from './paths.mjs';
import { reportWait } from './progress.mjs';

/**
 * Approval values that count as manual without further evidence: Copilot's own `approvalMode`
 * default (research note, section 1). VS Code's key `autoApprove` uses `default` for the same mode
 * (research note: `autoApprove` default / assisted / autoApprove maps to `approvalMode` manual /
 * assisted / allow-all); `default` counts as manual only where the schema the host returned labels
 * it so (isManualApproval). The 1.148.0 host returned `effectiveApprovalMode: 'default'` with
 * `autoApprove.enumLabels` "Manual permissions" for `default` (run 20261129T171145Z-P0-6).
 */
export const MANUAL_APPROVAL_VALUES = ['manual'];
/** A label the host gives a manual approval value (`Manual permissions` on 1.148.0). */
const MANUAL_LABEL = /^manual\b/i;

/**
 * Whether an effectiveApprovalMode value is manual: one of MANUAL_APPROVAL_VALUES, or a value the
 * host's own schema (the `autoApprove` or `approvalMode` property) labels "Manual ...". Returns
 * { manual, basis }.
 */
export function isManualApproval(value, ...schemas) {
  if (value == null) return { manual: false, basis: 'no effectiveApprovalMode' };
  if (MANUAL_APPROVAL_VALUES.includes(value)) return { manual: true, basis: `value ${value}` };
  for (const schema of schemas) {
    for (const key of ['autoApprove', 'approvalMode']) {
      const p = schema?.properties?.[key];
      const i = Array.isArray(p?.enum) ? p.enum.indexOf(value) : -1;
      const label = i >= 0 && Array.isArray(p.enumLabels) ? p.enumLabels[i] : null;
      if (label && MANUAL_LABEL.test(String(label))) return { manual: true, basis: `the host's schema labels ${key} '${value}' "${label}"` };
    }
  }
  return { manual: false, basis: `'${value}' is not ${MANUAL_APPROVAL_VALUES.join(' or ')} and no schema labels it manual` };
}
/** Keys looked up, in order, for the command in a shell tool's JSON toolInput (Unverified). */
export const SHELL_INPUT_KEYS = ['command', 'cmd', 'commandLine', 'script', 'input'];
/** Standing grants VS Code encodes as option ids (common/permissionRules.ts); never selected. */
export const STANDING_GRANT_PREFIXES = ['allow-session-rules:', 'allow-always-rules:'];
const STANDING_GRANT_WORDS = /\b(session|always|workspace|forever|remember|all)\b/i;

export const nowIso = () => new Date().toISOString();

/** A name-based UUID (version 5 layout over SHA-1), so URIs follow from run-local ids. */
export function deterministicUuid(name) {
  const h = createHash('sha1').update(`co-team-poc:${name}`).digest();
  h[6] = (h[6] & 0x0f) | 0x50;
  h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString('hex');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`;
}

/** C2 step 1: the session id (a UUID) from the run id and a run-local attempt id. */
export const sessionIdFor = (runId, attempt) => deterministicUuid(`${runId}:session:${attempt}`);
/** `ahp-session:/<uuid>`, the form of the AHP package's own examples. */
export const sessionUriFor = (runId, attempt) => `ahp-session:/${sessionIdFor(runId, attempt)}`;
export const turnIdFor = (runId, n) => deterministicUuid(`${runId}:turn:${n}`);

/**
 * The forms of a client-chosen session address, tried in this order by
 * createSessionWithCandidates, all with the same UUID.
 *
 * Verified by run 20261129T193715Z-P0-8 (VS Code 1.148.0, dedicated host): `createSession` on
 * `copilotcli:/<uuid>`, the first form, answered `result: null` after about 200 ms, and a subscribe
 * to that address returned the session's snapshot. That is the form a 1.148.0 host accepts for
 * the `copilotcli` provider. The other two forms stay in the list, untried while the first is
 * accepted, for a host that behaves differently. What the sources said before that run:
 * - `@microsoft/agent-host-protocol` 1.1.0 (CreateSessionParams.channel, its README, the root
 *   notification examples): "Session URI (client-chosen, e.g. `ahp-session:/<uuid>`)".
 * - Research note (agent-host-protocol-client-capabilities.md, section 1): VS Code's link code
 *   treats backend URIs as `<provider>:/<rawSessionId>`; "use whatever the host gives you".
 * - Recorded CLI help of `code agent stop` and `logs` (1.148.0): "e.g. copilot:/<uuid>".
 * - Run 20261129T171145Z-P0-6: a `subscribe` to `ahp-session:/<uuid>`, sent right after
 *   `createSession` on that URI and before its answer, was rejected with -32001 "No agent for
 *   session: ahp-session:/<uuid>".
 * A createSession that is rejected creates no session, so each try before the accepted one costs
 * nothing; the same UUID in every form also means a session created silently by an earlier form
 * would make the next one fail with SessionAlreadyExists.
 */
export const SESSION_URI_FORMS = [
  { form: '<provider>:/<uuid>', make: (id, provider) => `${provider}:/${id}`, basis: 'accepted by the 1.148.0 host as copilotcli:/<uuid> (Verified by run 20261129T193715Z-P0-8); VS Code\'s link code treats backend URIs as <provider>:/<rawSessionId> (research note)' },
  { form: 'ahp-session:/<uuid>', make: (id) => `ahp-session:/${id}`, basis: '@microsoft/agent-host-protocol 1.1.0 CreateSessionParams.channel example' },
  { form: 'copilot:/<uuid>', make: (id) => `copilot:/${id}`, basis: 'CLI help of code agent stop and logs, 1.148.0: e.g. copilot:/<uuid>' },
];
/**
 * createSession rejections after which the next form is tried: -32001 (the code the 1.148.0 host
 * used for "No agent for session") and -32602 (invalid params). Anything else, a timeout above all,
 * may mean a session exists, so no further form is tried.
 */
export const NEXT_FORM_CODES = [-32001, -32602];

/**
 * Refuses a turn beyond the budget ("Budget" in the plan's conventions). With `gate`, a function
 * returning { ok, reason } (lib/ledger.mjs ledgerGate), also refuses a turn the credit ledger does
 * not allow, with a BudgetGateError (exit code LEDGER_EXIT); every gate answer is kept in
 * `gateResults`.
 */
export class TurnBudget {
  constructor(limit, { gate = null } = {}) {
    this.limit = limit;
    this.used = 0;
    this.gate = gate;
    this.gateResults = [];
  }

  take() {
    if (this.used >= this.limit) throw new Error(`turn budget of ${this.limit} reached; refusing to send another turn`);
    if (this.gate) {
      const g = this.gate(this.used);
      this.gateResults.push({ beforeTurn: this.used + 1, ok: g.ok, reason: g.reason, spentCredits: g.spentCredits ?? null, afterCredits: g.afterCredits ?? null, ceilingCredits: g.ceilingCredits ?? null });
      if (!g.ok) throw new BudgetGateError(`credit ledger: ${g.reason}; refusing to send the turn`);
    }
    this.used += 1;
  }
}

// ---------------------------------------------------------------- C2

/** resolveSessionConfig on the root channel. */
export async function resolveConfig(client, { provider = COPILOT_PROVIDER, workingDirectory, config }) {
  return client.request('resolveSessionConfig', { channel: 'ahp-root://', provider, workingDirectory, ...(config ? { config } : {}) });
}

/** The isolation key and folder value the schema offers: `isolation: 'folder'` or Copilot's `target: 'workspace'`. */
export function chooseIsolation(schema) {
  const props = schema?.properties ?? {};
  if (props.isolation && (!props.isolation.enum || props.isolation.enum.includes('folder'))) return { key: 'isolation', value: 'folder' };
  if (props.target && (!props.target.enum || props.target.enum.includes('workspace'))) return { key: 'target', value: 'workspace' };
  return null;
}

/** Schema keys with the flags C2 and E1 compare, for evidence. */
export function summarizeSchema(schema) {
  return Object.fromEntries(Object.entries(schema?.properties ?? {}).map(([k, p]) => [k, {
    type: p.type, title: p.title, default: p.default ?? null, enum: p.enum ?? null, readOnly: p.readOnly ?? false, sessionMutable: p.sessionMutable ?? false, chatMutable: p.chatMutable ?? false, enumDynamic: p.enumDynamic ?? false,
  }]));
}

/** Approval keys never sent, so the approval mode stays at the host's manual default (C2 step 3). */
export const APPROVAL_KEYS = ['approvalMode', 'autoApprove'];

/** createSession config: the resolved values without read-only and approval keys, plus our additions. */
export function createConfigFrom(values, schema, extra = {}) {
  const props = schema?.properties ?? {};
  const out = {};
  for (const [k, v] of Object.entries(values ?? {})) if (!props[k]?.readOnly && !APPROVAL_KEYS.includes(k)) out[k] = v;
  return { ...out, ...extra };
}

export function effectiveApprovalMode(sessionState, resolvedValues) {
  const fromSession = sessionState?.config?.values?.effectiveApprovalMode;
  if (fromSession !== undefined) return { value: fromSession, source: 'SessionState.config.values' };
  const fromResolve = resolvedValues?.effectiveApprovalMode;
  if (fromResolve !== undefined) return { value: fromResolve, source: 'resolveSessionConfig values' };
  return { value: null, source: 'absent' };
}

/**
 * How long after subscribe a `creating` session gets for session/ready or session/creationFailed
 * before it counts as provisional (p0-step8 `--ready-grace`, in seconds).
 *
 * Why a grace and not a long wait for session/ready: run 20261129T193715Z-P0-8 (1.148.0) created
 * `copilotcli:/<uuid>`, subscribed, and got a snapshot with `lifecycle: 'creating'`, one chat
 * (also `defaultChat`), our client in `activeClients` and the config values; then one
 * `session/metaChanged` and, for more than three minutes, nothing but pings. The installed host
 * bundle (agentHostMain.js, minified; read, not documented) calls a session whose lifecycle is
 * `creating` with no active turn and zero turns in its default chat "idle provisional", leaves it
 * out of listSessions, and dispatches session/ready either at creation for a session that is not
 * provisional or when the session is materialised, which happens when the first turn is sent. So a
 * new `copilotcli` session on 1.148.0 stays `creating` until its first turn, and waiting for
 * session/ready before that turn never ends. Not described by the package types; behaviour of
 * that host version, which may change. The tooling therefore accepts both: ready before the first
 * turn, or provisional until it.
 */
export const READY_GRACE_MS = 5_000;

/**
 * A session's state while we hold its subscription: the snapshot, then every action applied with
 * the package's sessionReducer. Keeps reading after the caller has moved on, so a session/ready
 * that arrives during the first turn is seen (readyAt). `waitFor(predicate, ms)` resolves true as
 * soon as the predicate holds for the tracker, false after ms. Never throws.
 */
export function trackSession(subscription, snapshotState, { onAction = () => {} } = {}) {
  const listeners = new Set();
  const t0 = Date.now();
  const tracker = {
    state: snapshotState ?? null,
    lifecycleAtSnapshot: snapshotState?.lifecycle ?? null,
    subscribedAt: t0,
    readyAt: snapshotState?.lifecycle === 'ready' ? t0 : null,
    failedAt: snapshotState?.lifecycle === 'failed' ? t0 : null,
    failed: snapshotState?.lifecycle === 'failed' ? (snapshotState.creationError ?? { message: 'lifecycle failed in the snapshot' }) : null,
    actions: [],
    rejected: [],
    ended: false,
    get lifecycle() {
      return tracker.failed ? 'failed' : tracker.state?.lifecycle ?? null;
    },
    waitFor(predicate, ms) {
      if (predicate(tracker)) return Promise.resolve(true);
      return new Promise((resolve) => {
        const done = (v) => {
          clearTimeout(timer);
          listeners.delete(check);
          resolve(v);
        };
        const check = () => {
          if (predicate(tracker)) done(true);
          else if (tracker.ended) done(false);
        };
        const timer = setTimeout(() => done(false), ms);
        timer.unref?.();
        listeners.add(check);
      });
    },
    close: () => subscription?.close().catch(() => {}),
  };
  (async () => {
    for await (const ev of subscription) {
      if (ev.type !== 'action') continue;
      const env = ev.params;
      tracker.actions.push({ type: env.action.type, ms: Date.now() - t0 });
      try {
        onAction(env);
      } catch {
        // a recorder must never break tracking
      }
      if (env.rejectionReason !== undefined) {
        tracker.rejected.push({ type: env.action.type, reason: redact(env.rejectionReason) });
      } else {
        if (env.action.type === ActionType.SessionCreationFailed) {
          tracker.failed = env.action.error ?? { message: 'creation failed' };
          tracker.failedAt ??= Date.now();
        }
        if (tracker.state) tracker.state = sessionReducer(tracker.state, env.action, () => {});
        if (env.action.type === ActionType.SessionReady || tracker.state?.lifecycle === 'ready') tracker.readyAt ??= Date.now();
        if (tracker.state?.lifecycle === 'failed') tracker.failedAt ??= Date.now();
      }
      for (const l of [...listeners]) l();
    }
  })().catch(() => {}).finally(() => {
    tracker.ended = true;
    for (const l of [...listeners]) l();
  });
  return tracker;
}

/** A chat state with no turns and no active turn (the 1.148.0 host's test for an idle provisional session). */
const chatIsEmpty = (chat) => Boolean(chat) && !chat.activeTurn && (chat.turns?.length ?? 0) === 0;

/**
 * C2 steps 3 and 4 for one session address: createSession, awaited, then subscribe to the session,
 * then (unless the session failed) subscribe to its default chat, which the first turn needs.
 * Every request's rejection is caught and returned, never left floating (run
 * 20261129T171145Z-P0-6 died on a subscribe rejected while nothing waited for it).
 *
 * The session's lifecycle after this (READY_GRACE_MS above):
 * - `ready`: ready in the snapshot, or session/ready within the grace;
 * - `provisional`: still `creating` after the grace, and its default chat has no turns and no
 *   active turn (the 1.148.0 host's own rule); the first turn is expected to make it ready;
 * - `failed`: `lifecycle: 'failed'` or session/creationFailed;
 * - `creating`: still `creating` after the grace but its chat already has a turn, or the chat
 *   could not be read: not provisional by the host's rule, so the caller stops.
 * `ok` is true for ready and provisional with the chat subscribed. `created` true means a session
 * may exist, and the caller must dispose it on any failure; `onCreated(uri)` is called as soon as
 * createSession is accepted, before anything else, so a cleanup can dispose it even if the run is
 * interrupted from here on. `account` is the account guard's confirmation (lib/account-guard.mjs);
 * without it, or after the plan check revoked it, nothing is sent.
 * Returns { ok, created, lifecycle, readyWhen, createError?, subscribeError?, tracker,
 * subscription, chat: { uri, result, subscription, state, error } | null, creationError, timing }.
 */
export async function createSessionAndWait(client, { uri, provider = COPILOT_PROVIDER, workingDirectories, config, activeClient, progressToken, readyGraceMs = READY_GRACE_MS, onAction = () => {}, onCreated = () => {}, account }) {
  requireConfirmedAccount(account, 'createSession');
  const params = { channel: uri, provider, workingDirectories, config, activeClient, ...(progressToken ? { progressToken } : {}) };
  const timing = { createMs: null, subscribeMs: null, graceWaitedMs: null };
  const empty = { state: null, actions: [], rejected: [], failed: null, lifecycle: null, readyAt: null, waitFor: async () => false, close: async () => {} };
  let t = Date.now();
  try {
    await client.request('createSession', params);
    timing.createMs = Date.now() - t;
  } catch (e) {
    return { ok: false, created: false, lifecycle: null, createError: rpcErrorInfo(e), tracker: empty, chat: null, timing };
  }
  try {
    onCreated(uri);
  } catch {
    // recording must never stop the creation flow
  }
  let sub;
  let snap;
  t = Date.now();
  try {
    ({ result: snap, subscription: sub } = await client.subscribe(uri));
    timing.subscribeMs = Date.now() - t;
  } catch (e) {
    return { ok: false, created: true, lifecycle: null, subscribeError: rpcErrorInfo(e), tracker: empty, chat: null, timing };
  }
  const tracker = trackSession(sub, snap?.snapshot?.state ?? null, { onAction });
  let readyWhen = tracker.lifecycleAtSnapshot === 'ready' ? 'snapshot' : null;
  if (tracker.lifecycle === 'creating') {
    t = Date.now();
    await tracker.waitFor((x) => x.lifecycle !== 'creating', readyGraceMs);
    timing.graceWaitedMs = Date.now() - t;
    if (tracker.lifecycle === 'ready') readyWhen = `session/ready ${tracker.readyAt - tracker.subscribedAt} ms after subscribe`;
  }
  const base = { created: true, tracker, subscription: sub, timing, readyWhen };
  if (tracker.lifecycle === 'failed') {
    return { ...base, ok: false, lifecycle: 'failed', chat: null, creationError: tracker.failed ?? tracker.state?.creationError ?? null };
  }
  if (tracker.lifecycle !== 'creating' && tracker.lifecycle !== 'ready') {
    return { ...base, ok: false, lifecycle: tracker.lifecycle ?? 'unknown', chat: null, creationError: tracker.state?.creationError ?? null };
  }
  const chat = await openDefaultChat(client, tracker, { timeoutMs: Math.max(readyGraceMs, 1000) });
  let lifecycle = tracker.lifecycle;
  if (lifecycle === 'creating') lifecycle = chat.state && chatIsEmpty(chat.state) ? 'provisional' : 'creating';
  return { ...base, ok: (lifecycle === 'ready' || lifecycle === 'provisional') && !chat.error, lifecycle, chat, creationError: null };
}

/**
 * C2 step 5: the session's default chat (SessionState.defaultChat, else its first chat), waiting up
 * to timeoutMs if the snapshot named none, then subscribed. On 1.148.0 the chat's URI is chosen by
 * the host (`ahp-chat:/<another uuid>`, run 20261129T193715Z-P0-8), so it is always read from the
 * session, never derived from the session id. Returns { uri, result, subscription, state, error }.
 */
export async function openDefaultChat(client, tracker, { timeoutMs = 5000 } = {}) {
  const uriOf = (x) => x.state?.defaultChat ?? x.state?.chats?.[0]?.resource ?? null;
  await tracker.waitFor((x) => Boolean(uriOf(x)), timeoutMs);
  const uri = uriOf(tracker);
  if (!uri) return { uri: null, result: null, subscription: null, state: null, error: { kind: 'none', message: `the session names no chat after ${Math.round(timeoutMs / 1000)} s` } };
  try {
    const { result, subscription } = await client.subscribe(uri);
    return { uri, result, subscription, state: result?.snapshot?.state ?? null, error: null };
  } catch (e) {
    return { uri, result: null, subscription: null, state: null, error: rpcErrorInfo(e) };
  }
}

/** Every session the host lists (listSessions, paginated): their `resource` URIs. Never throws. */
export async function listSessionResources(client, { maxPages = 20 } = {}) {
  const resources = [];
  let cursor;
  try {
    for (let i = 0; i < maxPages; i += 1) {
      const r = await client.request('listSessions', { channel: 'ahp-root://', limit: 50, ...(cursor ? { cursor } : {}) });
      for (const s of r?.items ?? []) if (typeof s?.resource === 'string') resources.push(s.resource);
      cursor = r?.nextCursor;
      if (!cursor) break;
    }
    return { ok: true, resources };
  } catch (e) {
    return { ok: false, resources, error: rpcErrorInfo(e) };
  }
}

/**
 * C2 with the session address tried in SESSION_URI_FORMS order with one UUID: lists the host's
 * sessions first (`sessions.before`), then tries the forms. A createSession rejected with one of
 * NEXT_FORM_CODES moves on to the next form; any other rejection, or an accepted one, ends the
 * loop. `onAttempt(attempt)` is called after each form, `onCreated(uri)` as soon as one is
 * accepted. Listing the sessions again is the caller's: on 1.148.0 a provisional session is not
 * listed until its first turn (sessionsListedAgain below). Returns { accepted, uri, attempts,
 * result, stoppedOn?, sessions: { before, listedBefore, listError } }.
 */
export async function createSessionWithCandidates(client, { sessionId, provider = COPILOT_PROVIDER, forms = SESSION_URI_FORMS, onAttempt = () => {}, ...rest }) {
  const before = await listSessionResources(client);
  const sessions = { before: before.resources, listedBefore: before.ok ? before.resources.length : null, listError: before.error ?? null };
  const attempts = [];
  for (const f of forms) {
    const uri = f.make(sessionId, provider);
    const r = await createSessionAndWait(client, { uri, provider, ...rest });
    const attempt = { form: f.form, uri, basis: f.basis, created: r.created, createError: r.createError ?? null, subscribeError: r.subscribeError ?? null, lifecycle: r.lifecycle ?? null, createMs: r.timing?.createMs ?? null };
    attempts.push(attempt);
    try {
      onAttempt(attempt);
    } catch {
      // recording only
    }
    if (r.created) return { accepted: f.form, uri, attempts, result: r, sessions };
    if (!(r.createError?.kind === 'rpc' && NEXT_FORM_CODES.includes(r.createError.code))) {
      return { accepted: null, uri: null, attempts, result: r, stoppedOn: r.createError, sessions };
    }
  }
  return { accepted: null, uri: null, attempts, result: null, sessions };
}

/**
 * Sessions listed now against the listing taken before createSession. `foreign`: listed now, not
 * listed before and not carrying our UUID; any foreign session before the first turn stops the run
 * (another client created a session on our host meanwhile). `ours`: listed now and carrying our
 * UUID; absent is normal for a provisional session on 1.148.0. `added`: everything new.
 * `exactlyOneOurs`: exactly one added and it is ours (expected after the first turn).
 */
export function sessionsListedAgain(beforeResources, now, sessionId) {
  const before = new Set(beforeResources ?? []);
  const added = (now.resources ?? []).filter((r) => !before.has(r));
  const isOurs = (r) => String(r).includes(sessionId);
  const foreign = added.filter((r) => !isOurs(r));
  const ours = (now.resources ?? []).filter(isOurs);
  return {
    ok: Boolean(now.ok),
    listed: now.ok ? now.resources.length : null,
    added,
    foreign,
    oursListed: ours.length > 0,
    exactlyOneOurs: Boolean(now.ok) && added.length === 1 && isOurs(added[0]),
    gone: [...before].filter((r) => !(now.resources ?? []).includes(r)),
    error: now.error ?? null,
  };
}

/** The default chat's URI from a session tracker (or null): defaultChat, else the first chat. */
export const defaultChatUri = (tracker) => tracker?.state?.defaultChat ?? tracker?.state?.chats?.[0]?.resource ?? null;

/**
 * What a session snapshot says that matters for isolation and the plan's experiments, made safe for
 * evidence (URIs are redacted by the writer): customizations (kind, where they come from, enabled,
 * loaded, writable, children by type), MCP servers and their state, server tools by name, the config
 * schema's keys and the config values, and _meta keys. Run 20261129T193715Z-P0-8 showed a
 * user-level hooks folder under %USERPROFILE%\.copilot in a dedicated host's session although the
 * host had its own COPILOT_HOME, and VS Code's cross-session tools among the server tools.
 */
export function summarizeSessionSnapshot(state) {
  const items = (list) => (list ?? []).map((c) => ({
    type: c.type,
    uri: c.uri ?? c.id ?? null,
    name: c.name ?? null,
    contents: c.contents ?? null,
    enabled: c.enabled ?? null,
    writable: c.writable ?? null,
    load: c.load?.kind ?? null,
    state: c.state?.kind ?? null,
    source: c._meta?.['agentHost.mcpServerSource'] ?? c._meta?.['vscode.customizationDiscovery']?.source ?? null,
    controllingSetting: c._meta?.['vscode.mcpServerControllingSetting'] ?? null,
    children: (c.children ?? []).reduce((acc, ch) => ({ ...acc, [ch.type]: (acc[ch.type] ?? 0) + 1 }), {}),
  }));
  return {
    provider: state?.provider ?? null,
    lifecycle: state?.lifecycle ?? null,
    status: state?.status ?? null,
    chats: (state?.chats ?? []).length,
    defaultChatIsFirstChat: Boolean(state?.defaultChat) && state?.defaultChat === state?.chats?.[0]?.resource,
    activeClients: (state?.activeClients ?? []).map((c) => ({ clientId: c.clientId, tools: (c.tools ?? []).length })),
    customizations: items(state?.customizations),
    serverTools: (state?.serverTools ?? []).map((t) => t.name),
    configKeys: Object.keys(state?.config?.schema?.properties ?? {}),
    configValues: state?.config?.values ?? null,
    metaKeys: Object.keys(state?._meta ?? {}),
  };
}

/** VS Code's cross-session tool names a session may carry in serverTools (seen on 1.148.0, run P0-8). */
export const CROSS_SESSION_TOOL_NAMES = ['list_sessions', 'get_current_session', 'create_session', 'send_message', 'get_session_context', 'delete_session', 'archive_chat', 'isolate_session', 'set_workspace'];

export async function disposeSession(client, uri) {
  try {
    await client.request('disposeSession', { channel: uri });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: rpcErrorInfo(e) };
  }
}

// ---------------------------------------------------------------- C4

/** The command in a shell tool's input: a JSON object's command field, or the raw text. */
export function extractShellCommand(toolInput) {
  if (typeof toolInput !== 'string') return { command: null, form: toolInput && typeof toolInput === 'object' ? 'content-ref' : 'absent' };
  const text = toolInput.trim();
  try {
    const parsed = JSON.parse(text);
    if (typeof parsed === 'string') return { command: parsed, form: 'json-string' };
    if (parsed && typeof parsed === 'object') {
      for (const key of SHELL_INPUT_KEYS) if (typeof parsed[key] === 'string') return { command: parsed[key], form: 'json-object', key, otherKeys: Object.keys(parsed).filter((k) => k !== key) };
      return { command: null, form: 'json-object', keys: Object.keys(parsed) };
    }
  } catch {
    // plain text
  }
  return { command: text, form: 'text' };
}

const optionText = (o) => `${o.id} ${o.label ?? ''}`;
const isStandingGrant = (o) => STANDING_GRANT_PREFIXES.some((p) => String(o.id).startsWith(p)) || STANDING_GRANT_WORDS.test(optionText(o));

/** A once-only approve option, or none. Standing grants are never chosen. */
export function pickOnceApproveOption(options) {
  if (!options?.length) return { ok: true, optionId: undefined, note: 'no options offered' };
  const once = options.filter((o) => o.kind === 'approve' && !isStandingGrant(o));
  if (once.length === 1) return { ok: true, optionId: once[0].id };
  const explicit = once.filter((o) => /\bonce\b|this time|allow-once/i.test(optionText(o)));
  if (explicit.length === 1) return { ok: true, optionId: explicit[0].id };
  return { ok: false, note: once.length ? `${once.length} once-only candidates, none marked once` : 'no once-only approve option' };
}

const pickDenyOption = (options) => (options ?? []).find((o) => o.kind === 'deny' && !isStandingGrant(o))?.id;

const insideDir = (uri, dir) => {
  try {
    const rel = path.relative(path.resolve(dir), path.resolve(fileURLToPath(uri)));
    return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
  } catch {
    return false;
  }
};

/** A result confirmation is approved only for a call whose every confirmation this policy approved. */
function resultDecision(decisions, toolCall) {
  const mine = decisions.filter((d) => d.toolCallId === toolCall.toolCallId);
  return mine.length && mine.every((d) => d.approve) ? { approve: true, rule: 'result-of-approved-call' } : { approve: false, rule: 'result-of-unapproved-call' };
}

/**
 * At most this many confirmation requests of one tool call are decided by the policy; later
 * requests for the same call are denied by runTurn itself, with a reason (2026-11-29).
 */
export const MAX_ANSWERS_PER_CALL = 3;

/**
 * C4 as a policy object. Approves with a once-only option only when every edits target is inside
 * the worktree (and edits are allowed) or the shell command exactly matches the allowlist, each
 * allowlisted command at most maxApprovalsPerCommand times. Denies anything else with a message.
 */
export function makeC4Policy({ shellAllowlist = [], worktree = null, allowEdits = false, maxApprovalsPerCommand = 1, readContent = null } = {}) {
  const approvals = new Map();
  // Every confirmation request is decided on its own (2026-11-29): one call may ask more than once
  // (run P0-10: a ready, then the running tool's own permission request); maxApprovalsPerCommand
  // still caps the approvals.
  const decisions = [];
  const deny = (toolCall, rule, message) => ({
    approve: false, rule, reasonMessage: message, selectedOptionId: pickDenyOption(toolCall.options),
  });

  async function decide(toolCall) {
    let decision;
    let command = null;
    let inputForm = null;
    let toolInput = toolCall.toolInput;
    if (toolInput && typeof toolInput === 'object' && toolInput.uri && readContent) {
      try {
        toolInput = await readContent(toolInput.uri);
        inputForm = 'content-ref (read)';
      } catch {
        toolInput = null;
      }
    }
    const edits = toolCall.edits?.items ?? [];
    if (toolCall.contributor) {
      decision = deny(toolCall, 'not-native', `PoC policy: only native tools are approved here (contributor ${toolCall.contributor.kind}).`);
    } else if (edits.length) {
      const targets = edits.flatMap((e) => [e.before?.uri, e.after?.uri]).filter(Boolean);
      if (allowEdits && worktree && targets.length && targets.every((u) => insideDir(u, worktree))) {
        const pick = pickOnceApproveOption(toolCall.options);
        decision = pick.ok ? { approve: true, rule: 'edits-inside-worktree', selectedOptionId: pick.optionId, note: pick.note }
          : deny(toolCall, 'no-once-option', `PoC policy: ${pick.note}; standing grants are never selected.`);
      } else {
        decision = deny(toolCall, 'edits-not-allowed', 'PoC policy: file edits are not allowed in this step.');
      }
    } else {
      const extracted = extractShellCommand(toolInput);
      inputForm ??= extracted.form;
      command = extracted.command;
      const exact = command != null ? shellAllowlist.find((a) => a === command.trim()) : undefined;
      if (exact === undefined) {
        decision = deny(toolCall, 'not-allowlisted', 'PoC policy: only the exact allowlisted command may run in this step.');
      } else if ((approvals.get(exact) ?? 0) >= maxApprovalsPerCommand) {
        decision = deny(toolCall, 'already-approved', 'PoC policy: this command was already approved once in this step.');
      } else {
        const pick = pickOnceApproveOption(toolCall.options);
        if (pick.ok) {
          approvals.set(exact, (approvals.get(exact) ?? 0) + 1);
          decision = { approve: true, rule: 'shell-allowlist-exact', selectedOptionId: pick.optionId, note: pick.note };
        } else {
          decision = deny(toolCall, 'no-once-option', `PoC policy: ${pick.note}; standing grants are never selected.`);
        }
      }
    }
    const record = {
      toolCallId: toolCall.toolCallId,
      toolName: toolCall.toolName,
      displayName: toolCall.displayName,
      contributor: toolCall.contributor?.kind ?? null,
      inputForm,
      command: command == null ? null : redact(command),
      editsCount: edits.length,
      options: (toolCall.options ?? []).map((o) => ({ id: o.id, label: o.label, kind: o.kind, group: o.group ?? null })),
      ...decision,
    };
    decisions.push(record);
    return record;
  }

  /** Result confirmation: approved only for a call this policy approved. */
  function decideResult(toolCall) {
    return resultDecision(decisions, toolCall);
  }

  return { decide, decideResult, decisions: () => [...decisions] };
}

// ---------------------------------------------------------------- C4 for one file edit

/**
 * Tool names that are shells (lowercased). The 1.148.0 Copilot harness's shell tool is
 * `powershell`, with `_meta.toolKind` `terminal` (run 20261129T202203Z-P0-9); the others are
 * guesses kept so a renamed shell tool is still refused.
 */
export const SHELL_TOOL_NAMES = ['powershell', 'pwsh', 'bash', 'sh', 'zsh', 'cmd', 'shell', 'terminal', 'run_in_terminal', 'runinterminal', 'run_command', 'execute_command', 'run_shell_command'];
/** Input keys that hold a command line in a shell tool's input (Unverified beyond `command`, seen in P0-9). */
const SHELL_COMMAND_KEYS = ['command', 'cmd', 'commandLine', 'script'];
/** `command` values of an editor-style tool (str_replace_editor's sub-commands): not shell commands. */
const EDITOR_SUBCOMMANDS = ['view', 'create', 'str_replace', 'insert', 'undo_edit', 'edit', 'replace', 'write', 'append'];
/**
 * Input keys that name a file in an edit tool's JSON input. The Copilot harness's edit tool input
 * is not documented; these are the names VS Code's and the Copilot CLI's file tools use in their
 * public sources and help (`path`, `filePath`, `file_path`, ...), Unverified for 1.148.0. Any other
 * top-level string that looks like an absolute path or a file URI counts too, and so do the paths
 * in an `*** Begin Patch` text and in the confirmation's `edits`.
 */
export const PATH_INPUT_KEYS = ['path', 'filePath', 'file_path', 'file', 'fileName', 'filename', 'uri', 'target_file', 'targetFile', 'paths', 'filePaths', 'file_paths', 'files'];
/** Keys whose values are file contents or prose, never read as paths. */
const CONTENT_INPUT_KEYS = new Set(['old_str', 'new_str', 'oldString', 'newString', 'file_text', 'content', 'contents', 'text', 'insert_text', 'new_content', 'description', 'explanation', 'intent', 'view_range', 'insert_line', 'command', 'old_text', 'new_text']);
/** Tool names that only read (a call by one of them never counts as the edit). */
const READ_TOOL = /^(view|read|read_file|readfile|open|cat|ls|list|list_dir|glob|grep|search|find|fetch|file_search|grep_search)$/i;

const ALIASES = [['%USERPROFILE%', HOME], ['%LOCALAPPDATA%', LOCALAPPDATA], ['%APPDATA%', APPDATA]];
/** Expands the evidence writer's path aliases (tool records are redacted) back to real paths. */
const expandAliases = (s, { uri = false } = {}) => ALIASES.reduce((t, [alias, real]) => t.split(alias).join(uri ? real.replace(/\\/g, '/') : real), String(s));

/**
 * A path a tool names, as an absolute local path: a file URI, an absolute path, or a path relative
 * to the working directory. Null for another URI scheme (never the target).
 */
export function resolveToolPath(value, workingDir) {
  const v = String(value ?? '').trim();
  if (!v) return null;
  if (/^file:\/\//i.test(v)) {
    try {
      return path.resolve(fileURLToPath(expandAliases(v, { uri: true })));
    } catch {
      return null;
    }
  }
  if (/^[a-z][a-z0-9+.-]+:\/\//i.test(v)) return null;
  return path.resolve(workingDir, expandAliases(v));
}
const samePath = (a, b) => Boolean(a && b) && path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
const looksLikePath = (v) => /^(?:[A-Za-z]:[\\/]|\\\\|file:\/\/|%USERPROFILE%|%LOCALAPPDATA%|%APPDATA%)/i.test(v.trim()) && !/\n/.test(v);
const patchPaths = (t) => [...String(t).matchAll(/^\*\*\* (?:Update|Add|Delete) File: (.+)$|^\*\*\* Move to: (.+)$/gm)].map((m) => (m[1] ?? m[2]).trim());
const parseJson = (t) => {
  if (typeof t !== 'string') return null;
  try {
    const v = JSON.parse(t);
    return v && typeof v === 'object' ? v : null;
  } catch {
    return null;
  }
};

/** Why a tool call is a shell command (its toolKind, its name or a command line in its input), or null. */
export function shellReason(toolCall, parsedInput = parseJson(toolCall?.toolInput)) {
  const kind = toolCall?._meta?.toolKind ?? toolCall?.toolKind ?? null;
  if (kind === 'terminal') return 'toolKind terminal';
  if (SHELL_TOOL_NAMES.includes(String(toolCall?.toolName ?? '').toLowerCase())) return `shell tool ${toolCall.toolName}`;
  if (parsedInput && !Array.isArray(parsedInput)) {
    for (const k of SHELL_COMMAND_KEYS) {
      const v = parsedInput[k];
      if (typeof v === 'string' && !(k === 'command' && EDITOR_SUBCOMMANDS.includes(v.trim().toLowerCase()))) return `input key ${k} holds a command`;
    }
  }
  return null;
}

/**
 * Every path a tool call names: the PATH_INPUT_KEYS of its JSON input, other top-level strings
 * that look like absolute paths or file URIs, the files of an `*** Begin Patch` text, and the
 * before and after URIs of its `edits` (or of fileEdit results). Each with where it was found and
 * its resolved absolute path (null when it cannot be resolved).
 */
export function pathsNamed({ toolInput = null, parsed = parseJson(toolInput), edits = [] } = {}, workingDir) {
  const out = [];
  const add = (v, from) => {
    if (typeof v === 'string' && v.trim()) out.push({ from, value: v.trim(), resolved: resolveToolPath(v, workingDir) });
  };
  if (parsed && !Array.isArray(parsed)) {
    for (const k of PATH_INPUT_KEYS) {
      const v = parsed[k];
      if (Array.isArray(v)) v.forEach((x) => add(typeof x === 'string' ? x : x?.path ?? x?.uri, `toolInput.${k}[]`));
      else add(v, `toolInput.${k}`);
    }
    for (const [k, v] of Object.entries(parsed)) {
      if (PATH_INPUT_KEYS.includes(k) || CONTENT_INPUT_KEYS.has(k) || typeof v !== 'string') continue;
      if (/^\*\*\* Begin Patch/m.test(v)) for (const p of patchPaths(v)) add(p, `toolInput.${k} (patch)`);
      else if (looksLikePath(v)) add(v, `toolInput.${k}`);
    }
  } else if (typeof toolInput === 'string' && /^\*\*\* Begin Patch/m.test(toolInput)) {
    for (const p of patchPaths(toolInput)) add(p, 'toolInput (patch)');
  }
  for (const e of edits ?? []) {
    add(e?.before?.uri ?? e?.before, 'edits.before');
    add(e?.after?.uri ?? e?.after, 'edits.after');
  }
  return out;
}

/** Distinct resolved paths (case-insensitive; an unresolvable value is its own entry). */
const distinctPaths = (named) => [...new Map(named.map((n) => [n.resolved ? n.resolved.toLowerCase() : `unresolved:${n.value}`, n])).values()];

const textOrNull = (v) => (v == null ? null : redact(textOf(v)));
const jsonOrNull = (v) => (v == null ? null : JSON.parse(redact(JSON.stringify(v))));

/** A confirmation request recorded in full (redacted), so an unrecognised shape can be read after the run. */
export function confirmationRequestRecord(toolCall, { toolInputText = null, inputForm = null } = {}) {
  return {
    toolCallId: toolCall.toolCallId,
    status: toolCall.status ?? null,
    toolName: toolCall.toolName ?? null,
    displayName: toolCall.displayName ?? null,
    intention: toolCall.intention ?? null,
    invocationMessage: textOrNull(toolCall.invocationMessage),
    confirmationTitle: textOrNull(toolCall.confirmationTitle),
    toolKind: toolCall._meta?.toolKind ?? null,
    meta: jsonOrNull(toolCall._meta ?? null),
    inputForm,
    toolInput: typeof toolInputText === 'string' ? redact(toolInputText) : typeof toolCall.toolInput === 'string' ? redact(toolCall.toolInput) : null,
    toolInputRef: toolCall.toolInput && typeof toolCall.toolInput === 'object' ? jsonOrNull(toolCall.toolInput) : null,
    edits: (toolCall.edits?.items ?? []).map((e) => ({ before: e.before?.uri ?? null, after: e.after?.uri ?? null, beforeContent: e.before?.content?.uri ?? null, afterContent: e.after?.content?.uri ?? null, diff: e.diff ?? null })),
    riskAssessment: jsonOrNull(toolCall.riskAssessment ?? null),
    editable: toolCall.editable ?? null,
    contributor: jsonOrNull(toolCall.contributor ?? null),
    options: (toolCall.options ?? []).map((o) => ({ id: o.id, label: o.label, kind: o.kind, group: o.group ?? null })),
  };
}

/**
 * C4 for the file-change run (poc/preflight/p0-file-change.mjs). How the 1.148.0 host presents an
 * edit for confirmation, and whether it asks at all for an edit inside the working directory, is
 * not known, so: a confirmation is approved only when the call is native (no contributor), is not
 * a shell command (shellReason), its input, parsed, and its `edits` name exactly one path, and that
 * path is `targetFile` (inside the working directory); at most `maxApprovals` (1) times, with a
 * once-only option, never a standing grant (STANDING_GRANT_PREFIXES). Everything else is denied
 * with a reason. Every request is recorded in full (confirmationRequestRecord, redacted).
 */
export function makeFileEditPolicy({ targetFile, workingDir, maxApprovals = 1, readContent = null } = {}) {
  if (!targetFile || !workingDir) throw new Error('makeFileEditPolicy needs targetFile and workingDir');
  let approvals = 0;
  // Every confirmation request is decided on its own; maxApprovals still caps the approvals.
  const decisions = [];
  const deny = (toolCall, rule, message) => ({ approve: false, rule, reasonMessage: message, selectedOptionId: pickDenyOption(toolCall.options) });

  async function decide(toolCall) {
    let toolInput = toolCall.toolInput;
    let inputForm = typeof toolInput === 'string' ? 'text' : toolInput ? 'content-ref' : 'absent';
    if (toolInput && typeof toolInput === 'object' && toolInput.uri && readContent) {
      try {
        toolInput = await readContent(toolInput.uri);
        inputForm = 'content-ref (read)';
      } catch {
        toolInput = null;
        inputForm = 'content-ref (not readable)';
      }
    }
    const parsed = parseJson(toolInput);
    const edits = toolCall.edits?.items ?? [];
    const shell = shellReason(toolCall, parsed);
    const named = pathsNamed({ toolInput: typeof toolInput === 'string' ? toolInput : null, parsed, edits }, workingDir);
    const distinct = distinctPaths(named);
    let decision;
    if (toolCall.contributor) decision = deny(toolCall, 'not-native', `PoC policy: only native tools are approved here (contributor ${toolCall.contributor.kind}).`);
    else if (shell) decision = deny(toolCall, 'shell-not-allowed', 'PoC policy: no shell or terminal command may run in this step; use the file edit tool.');
    else if (distinct.length === 0) decision = deny(toolCall, 'no-path', 'PoC policy: this request names no file the policy can read; only an edit of README.md is approved.');
    else if (distinct.length > 1) decision = deny(toolCall, 'more-than-one-path', 'PoC policy: only an edit of exactly one file, README.md, is approved.');
    else if (!samePath(distinct[0].resolved, targetFile)) decision = deny(toolCall, 'other-path', 'PoC policy: only README.md in the working directory may be changed.');
    else if (approvals >= maxApprovals) decision = deny(toolCall, 'already-approved', 'PoC policy: one edit of README.md was already approved in this step.');
    else {
      const pick = pickOnceApproveOption(toolCall.options);
      if (pick.ok) {
        approvals += 1;
        decision = { approve: true, rule: 'edit-target-exact', selectedOptionId: pick.optionId, note: pick.note };
      } else {
        decision = deny(toolCall, 'no-once-option', `PoC policy: ${pick.note}; standing grants are never selected.`);
      }
    }
    const record = {
      toolCallId: toolCall.toolCallId,
      toolName: toolCall.toolName,
      displayName: toolCall.displayName,
      contributor: toolCall.contributor?.kind ?? null,
      inputForm,
      shell,
      pathsNamed: named.map((n) => ({ from: n.from, value: redact(n.value), resolved: n.resolved ? redact(n.resolved) : null, isTarget: samePath(n.resolved, targetFile) })),
      distinctPaths: distinct.length,
      editsCount: edits.length,
      options: (toolCall.options ?? []).map((o) => ({ id: o.id, label: o.label, kind: o.kind, group: o.group ?? null })),
      request: confirmationRequestRecord(toolCall, { toolInputText: typeof toolInput === 'string' ? toolInput : null, inputForm }),
      ...decision,
    };
    decisions.push(record);
    return record;
  }

  function decideResult(toolCall) {
    return resultDecision(decisions, toolCall);
  }

  return { decide, decideResult, decisions: () => [...decisions], approvals: () => approvals };
}

/**
 * How a completed tool call relates to one target file, from the turn record (toolCallsOf, whose
 * paths are redacted; aliases are expanded back here): shell or not, whether it only reads,
 * whether it names the target, and whether it reported a fileEdit of it.
 */
export function describeToolCallForTarget(t, { targetFile, workingDir }) {
  const parsed = parseJson(t.toolInput);
  const shell = shellReason({ toolName: t.toolName, _meta: { toolKind: t.toolKind ?? null } }, parsed);
  const named = pathsNamed({ toolInput: typeof t.toolInput === 'string' ? t.toolInput : null, parsed, edits: (t.fileEdits ?? []).map((f) => ({ before: f.before, after: f.after })) }, workingDir);
  const readOnly = READ_TOOL.test(String(t.toolName ?? '')) || (parsed && typeof parsed.command === 'string' && parsed.command.trim().toLowerCase() === 'view');
  return {
    toolCallId: t.toolCallId, toolName: t.toolName, toolKind: t.toolKind ?? null, status: t.status, success: t.success, confirmed: t.confirmed, contributor: t.contributor,
    shell, readOnly: Boolean(readOnly) && !(t.fileEdits ?? []).length, namesTarget: named.some((n) => samePath(n.resolved, targetFile)),
    fileEditOfTarget: (t.fileEdits ?? []).some((f) => samePath(resolveToolPath(f.after ?? f.before, workingDir), targetFile)),
    command: shell ? (extractShellCommand(t.toolInput).command ?? null) : null,
  };
}

/**
 * C2/C3 side channel: one changeset (channels-changeset), subscribed, read until it is `ready` or
 * `error` (at most timeoutMs), then unsubscribed. Read-only. Returns { uri, ok, status, error,
 * files: [{ id, before, after, diff, status }] }.
 */
export async function readChangeset(client, uri, { timeoutMs = 5000 } = {}) {
  let sub = null;
  try {
    const r = await client.subscribe(uri);
    sub = r.subscription;
    let state = r.result?.snapshot?.state ?? null;
    const done = (s) => s && (s.status === 'ready' || s.status === 'error');
    if (!done(state) && sub) {
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, timeoutMs);
        timer.unref?.();
        (async () => {
          for await (const ev of sub) {
            if (ev.type !== 'action' || ev.params.rejectionReason !== undefined) continue;
            if (state) state = changesetReducer(state, ev.params.action, () => {});
            if (done(state)) break;
          }
        })().catch(() => {}).finally(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
    return { uri, ok: true, status: state?.status ?? null, error: state?.error ?? null, files: (state?.files ?? []).map((f) => ({ id: f.id ?? null, before: f.edit?.before?.uri ?? null, after: f.edit?.after?.uri ?? null, diff: f.edit?.diff ?? null, status: f.status ?? null })) };
  } catch (e) {
    return { uri, ok: false, status: null, error: rpcErrorInfo(e), files: [] };
  } finally {
    sub?.close().catch(() => {});
  }
}

/** The chat/toolCallConfirmed action for a decision. */
export function confirmationAction(turnId, toolCallId, decision) {
  if (decision.approve) {
    return { type: ActionType.ChatToolCallConfirmed, turnId, toolCallId, approved: true, confirmed: 'user-action', ...(decision.selectedOptionId ? { selectedOptionId: decision.selectedOptionId } : {}) };
  }
  return { type: ActionType.ChatToolCallConfirmed, turnId, toolCallId, approved: false, reason: 'denied', reasonMessage: decision.reasonMessage, ...(decision.selectedOptionId ? { selectedOptionId: decision.selectedOptionId } : {}) };
}

// ---------------------------------------------------------------- C3

const textOf = (v) => (typeof v === 'string' ? v : v?.markdown ?? '');

/** Tool calls of a turn with their final state and any text output (terminal previews included). */
export function toolCallsOf(turn) {
  return (turn?.responseParts ?? []).filter((p) => p.kind === 'toolCall').map(({ toolCall: t }) => ({
    toolCallId: t.toolCallId,
    toolName: t.toolName,
    displayName: t.displayName,
    toolKind: t._meta?.toolKind ?? null,
    intention: t.intention ?? null,
    status: t.status,
    contributor: t.contributor?.kind ?? null,
    confirmed: t.confirmed ?? null,
    reason: t.reason ?? null,
    selectedOptionId: t.selectedOption?.id ?? null,
    success: t.success ?? null,
    invocationMessage: redact(textOf(t.invocationMessage)),
    pastTenseMessage: t.pastTenseMessage ? redact(textOf(t.pastTenseMessage)) : null,
    toolInput: typeof t.toolInput === 'string' ? redact(t.toolInput) : t.toolInput ? '[content-ref]' : null,
    output: redact((t.content ?? []).map((c) => (c.type === 'text' ? c.text : c.type === 'terminal' ? c.result?.preview ?? '' : '')).join('\n')),
    contentKinds: (t.content ?? []).map((c) => c.type),
    fileEdits: (t.content ?? []).filter((c) => c.type === 'fileEdit').map((c) => ({ before: c.before?.uri ?? null, after: c.after?.uri ?? null, diff: c.diff ?? null })),
    meta: t._meta ? Object.keys(t._meta) : [],
  }));
}

/**
 * Which PowerShell ran `$PSVersionTable.PSVersion`, from a completed tool call's output or the
 * reply. Windows PowerShell 5.1 prints columns Major Minor Build Revision; PowerShell 7 prints
 * Major Minor Patch PreReleaseLabel BuildLabel.
 */
export function detectPowerShell(turn) {
  const calls = (turn?.toolCalls ?? []).filter((t) => t.status === 'completed');
  const sources = [...calls.map((t) => ({ from: `tool ${t.toolName}`, text: t.output })), { from: 'reply', text: turn?.reply ?? '' }];
  for (const s of sources) {
    const text = String(s.text ?? '');
    const table = /Major\s+Minor\s+(Build|Patch)\b[^\n]*\r?\n[\s-]+\r?\n\s*(\d+)\s+(\d+)\s+(\d+)(?:[ \t]+(\d+))?/i.exec(text);
    if (table) {
      const desktop = /build/i.test(table[1]);
      return { source: s.from, version: [table[2], table[3], table[4], desktop ? table[5] : null].filter(Boolean).join('.'), edition: desktop ? 'Desktop (Windows PowerShell)' : 'Core (PowerShell 7+)', basis: `PSVersion columns Major Minor ${table[1]}` };
    }
    const v = /\b([57])\.(\d+)\.(\d+)(?:\.(\d+))?\b/.exec(text);
    if (v) return { source: s.from, version: v.slice(1).filter(Boolean).join('.'), edition: v[1] === '5' ? 'Desktop (Windows PowerShell)' : 'Core (PowerShell 7+)', basis: 'version number in text' };
  }
  return { source: null, version: null, edition: null, basis: 'not found' };
}

export const replyTextOf = (turn) => (turn?.responseParts ?? []).filter((p) => p.kind === 'markdown').map((p) => p.content).join('');

/**
 * C3 with C4: on the chat (subscribed here, or the subscription `chat` the caller already holds,
 * as createSessionAndWait leaves it), dispatches chat/turnStarted with our turnId and answers
 * every distinct confirmation request (each asking ready of a call is one; the policy decides the
 * first MAX_ANSWERS_PER_CALL of a call, later ones are denied here with a reason; each decision
 * carries `requestNumber`, its number for that call) until the turn ends (chat/turnComplete, chat/turnCancelled,
 * chat/error), the timeout cancels it, or `until` (a promise resolving to { reason }) cancels it
 * earlier: the step uses that when the session fails or its approval mode stops being manual
 * during the turn. Questions (chat/inputRequested) are declined. `account` is the account guard's
 * confirmation, as for createSessionAndWait; the budget is taken just before the dispatch. Nothing
 * here depends on the session's lifecycle: on 1.148.0 the first turn is sent to a session that is
 * still `creating` (provisional), and the turn is what makes it ready. `describe()` adds to the
 * progress line printed about every 15 s while the turn runs. Never throws after the budget check;
 * a chat that cannot be subscribed ends the record with { type: 'chat-subscribe-failed' } and
 * nothing dispatched. `record.dispatchedAtMs` is when chat/turnStarted was sent (epoch ms).
 */
export async function runTurn(client, { chatUri, chat = null, turnId, text, model = null, agent = null, policy, budget, timeoutMs = 300_000, until = null, describe = () => '', onEvent = () => {}, account, print }) {
  requireConfirmedAccount(account, 'a turn');
  const record = { chatUri, turnId, text, model, agent, startedAt: nowIso(), dispatchedAtMs: null, usage: [], decisions: [], resultDecisions: [], questionsDeclined: [], rejected: [], autoConfirmed: [], readyActions: [], askedAfterReady: [], actions: [], end: null };
  let result;
  let subscription;
  if (chat?.subscription) {
    ({ result, subscription } = chat);
  } else {
    try {
      ({ result, subscription } = await client.subscribe(chatUri));
    } catch (e) {
      record.end = { type: 'chat-subscribe-failed', error: rpcErrorInfo(e) };
      record.ms = 0;
      record.toolCalls = [];
      record.reply = '';
      return record;
    }
  }
  let state = result?.snapshot?.state ?? null;
  record.chatStateAtStart = state ? { turns: state.turns?.length ?? 0, activeTurn: Boolean(state.activeTurn) } : null;
  // Every distinct confirmation request is answered (2026-11-29): a request is the n-th ready that
  // asks for the call (asks), answered once (answeredRequests); the policy decides the first
  // MAX_ANSWERS_PER_CALL of a call, later ones are denied here with a reason.
  const asks = new Map();
  const answeredRequests = new Set();
  const answersPerCall = new Map();
  const answeredResults = new Set();
  const dispatch = (action) => client.dispatch(chatUri, action);

  const handlePending = async () => {
    const turn = state?.activeTurn;
    if (!turn || turn.id !== turnId) return;
    for (const part of turn.responseParts ?? []) {
      if (part.kind !== 'toolCall') continue;
      const t = part.toolCall;
      const requestKey = `${t.toolCallId}#${Math.max(1, asks.get(t.toolCallId) ?? 0)}`;
      if (t.status === 'pending-confirmation' && !answeredRequests.has(requestKey)) {
        answeredRequests.add(requestKey);
        const n = (answersPerCall.get(t.toolCallId) ?? 0) + 1;
        answersPerCall.set(t.toolCallId, n);
        const d = n > MAX_ANSWERS_PER_CALL
          ? { toolCallId: t.toolCallId, toolName: t.toolName, displayName: t.displayName, approve: false, rule: 'too-many-requests', reasonMessage: `PoC runner: this tool call asked for confirmation more than ${MAX_ANSWERS_PER_CALL} times; denied.`, selectedOptionId: pickDenyOption(t.options), requestNumber: n }
          : { ...(await policy.decide(t)), requestNumber: n };
        record.decisions.push(d);
        onEvent({ kind: 'decision', decision: d });
        dispatch(confirmationAction(turnId, t.toolCallId, d));
      } else if (t.status === 'pending-result-confirmation' && !answeredResults.has(t.toolCallId)) {
        answeredResults.add(t.toolCallId);
        const d = policy.decideResult(t);
        record.resultDecisions.push({ toolCallId: t.toolCallId, ...d });
        dispatch({ type: ActionType.ChatToolCallResultConfirmed, turnId, toolCallId: t.toolCallId, approved: d.approve });
      }
    }
  };

  const ended = new Promise((resolve) => {
    (async () => {
      for await (const ev of subscription) {
        if (ev.type !== 'action') continue;
        const env = ev.params;
        const a = env.action;
        onEvent({ kind: 'action', type: a.type });
        if (record.actions.length < 500) record.actions.push({ type: a.type, ms: record.dispatchedAtMs ? Date.now() - record.dispatchedAtMs : null });
        if (env.rejectionReason !== undefined) {
          record.rejected.push({ type: a.type, reason: redact(env.rejectionReason) });
          continue;
        }
        if (state) state = chatReducer(state, a, () => {});
        if (a.type === ActionType.ChatUsage && a.turnId === turnId) record.usage.push(a.usage);
        if (a.type === ActionType.ChatToolCallReady && a.turnId === turnId) {
          // Every ready, in order: one call can be marked ready with `confirmed` (the host needs no
          // confirmation to start it) and then become pending-confirmation again when the tool asks
          // a permission while it runs (run 20261129T213337Z-P0-10: the edit tool's "Write file?").
          record.readyActions.push({ toolCallId: a.toolCallId, confirmed: a.confirmed ?? null, asks: !a.confirmed, options: (a.options ?? []).length, edits: a.edits?.items?.length ?? 0, ms: record.dispatchedAtMs ? Date.now() - record.dispatchedAtMs : null });
          if (a.confirmed) record.autoConfirmed.push({ toolCallId: a.toolCallId, confirmed: a.confirmed });
          else asks.set(a.toolCallId, (asks.get(a.toolCallId) ?? 0) + 1);
        }
        if (a.type === ActionType.ChatInputRequested) {
          record.questionsDeclined.push({ requestId: a.request.id, questions: (a.request.questions ?? []).map((q) => ({ id: q.id, kind: q.kind })) });
          dispatch({ type: ActionType.ChatInputCompleted, requestId: a.request.id, response: 'decline' });
        }
        await handlePending();
        if ([ActionType.ChatTurnComplete, ActionType.ChatTurnCancelled, ActionType.ChatError].includes(a.type) && a.turnId === turnId) {
          resolve({ type: a.type, duration: a.duration ?? null, error: a.type === ActionType.ChatError ? { errorType: a.part?.error?.errorType ?? null, message: redact(String(a.part?.error?.message ?? '')), resumable: a.part?.resumable ?? null } : null });
          return;
        }
      }
      resolve({ type: 'subscription-ended' });
    })().catch((e) => resolve({ type: 'error', message: redact(String(e?.message ?? e)) }));
  });

  const message = { text, origin: { kind: 'user' }, ...(model ? { model: { id: model } } : {}), ...(agent ? { agent: { uri: agent } } : {}) };
  try {
    budget.take();
  } catch (e) {
    await subscription.close().catch(() => {});
    throw e;
  }
  const started = Date.now();
  record.dispatchedAtMs = started;
  dispatch({ type: ActionType.ChatTurnStarted, turnId, startedAt: nowIso(), message });
  const progress = reportWait(() => {
    const extra = describe();
    return `the turn to end (${record.actions.length} chat actions so far${extra ? `; ${extra}` : ''})`;
  }, { maxMs: timeoutMs, ...(print ? { print } : {}) });
  let timer;
  const timedOut = new Promise((resolve) => {
    timer = setTimeout(() => resolve({ type: 'timeout' }), timeoutMs);
    timer.unref?.();
  });
  const stopped = until ? Promise.resolve(until).then((r) => ({ type: 'stopped', reason: r?.reason ?? String(r ?? 'stopped') })) : new Promise(() => {});
  record.end = await Promise.race([ended, timedOut, stopped]);
  clearTimeout(timer);
  if (record.end.type === 'timeout' || record.end.type === 'stopped') {
    dispatch({ type: ActionType.ChatTurnCancelled, turnId, duration: Date.now() - started });
    record.end.cancelDispatched = true;
    const after = await Promise.race([ended, new Promise((r) => setTimeout(() => r(null), 15_000).unref?.())]);
    record.end.afterCancel = after?.type ?? 'no end within 15 s';
  }
  progress.stop();
  record.ms = Date.now() - started;
  const turn = state?.turns?.find((t) => t.id === turnId) ?? (state?.activeTurn?.id === turnId ? state.activeTurn : null);
  record.turnState = turn?.state ?? null;
  record.turnUsage = turn?.usage ?? null;
  record.toolCalls = toolCallsOf(turn);
  record.reply = redact(replyTextOf(turn));
  // A call counts as run without asking only if the host never asked about it: a ready with
  // `confirmed` followed by a confirmation request for the same call (decided by the policy) is a
  // re-confirmation, recorded in askedAfterReady, not an auto-confirmed call.
  const decided = new Set(record.decisions.map((d) => d.toolCallId));
  const finalConfirmed = new Map(record.toolCalls.map((t) => [t.toolCallId, t.confirmed]));
  record.askedAfterReady = record.autoConfirmed.filter((x) => decided.has(x.toolCallId)).map((x) => ({ toolCallId: x.toolCallId, firstReady: x.confirmed, thenAsked: true, finalConfirmed: finalConfirmed.get(x.toolCallId) ?? null }));
  record.autoConfirmed = record.autoConfirmed.filter((x) => !decided.has(x.toolCallId) && (finalConfirmed.get(x.toolCallId) ?? x.confirmed) === x.confirmed);
  // What the host itself says about file changes in this chat (ChatState.changes, the changeset
  // catalogue of chat/changesetsChanged); the changesets are read by the caller if it needs them.
  record.chatAtEnd = state ? { changes: state.changes ?? null, changesets: (state.changesets ?? []).map((c) => ({ label: c.label ?? null, changeKind: c.changeKind ?? null, uriTemplate: c.uriTemplate ?? null })) } : null;
  await subscription.close().catch(() => {});
  return record;
}
