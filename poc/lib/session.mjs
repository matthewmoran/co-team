// Common procedures C2 (create a session), C3 (send a turn) and C4 (answer a confirmation) of
// docs/12-proof-of-concept-plan.md, on an AhpClient that C1 connected and authenticated.
//
// State is kept with the package's own reducers (sessionReducer, chatReducer from
// @microsoft/agent-host-protocol) applied to subscription snapshots and server action envelopes.
// Action type strings are the package's ActionType values.
//
// Unverified, and recorded by the scripts so the first real run settles them:
// - the configuration key names (`isolation` or Copilot's `target`; `effectiveApprovalMode`):
//   taken from the schema resolveSessionConfig returns, as C2 says;
// - the shape of the Copilot shell tool's toolInput (SHELL_INPUT_KEYS below);
// - the Copilot harness's confirmation option ids (C4 selects only a once-only approve option).
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ActionType, chatReducer, sessionReducer } from '@microsoft/agent-host-protocol';
import { requireConfirmedAccount } from './account-guard.mjs';
import { redact } from './evidence.mjs';
import { COPILOT_PROVIDER, rpcErrorInfo } from './client.mjs';

/** Approval values that count as manual (Copilot `approvalMode` default, research note section 1). */
export const MANUAL_APPROVAL_VALUES = ['manual'];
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

/** C2 step 1: `ahp-session:/<uuid>` from the run id and a run-local attempt id. */
export const sessionUriFor = (runId, attempt) => `ahp-session:/${deterministicUuid(`${runId}:session:${attempt}`)}`;
export const turnIdFor = (runId, n) => deterministicUuid(`${runId}:turn:${n}`);

/** Refuses a turn beyond the budget ("Budget" in the plan's conventions). */
export class TurnBudget {
  constructor(limit) {
    this.limit = limit;
    this.used = 0;
  }

  take() {
    if (this.used >= this.limit) throw new Error(`turn budget of ${this.limit} reached; refusing to send another turn`);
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

const withTimeout = (promise, ms, what) => Promise.race([promise, new Promise((_, rej) => setTimeout(() => rej(new Error(`${what} timed out after ${Math.round(ms / 1000)} s`)), ms).unref())]);

/**
 * C2 steps 3 and 4: createSession batched with subscribe; waits for session/ready or
 * session/creationFailed. Returns the session state and a live tracker. `account` is the account
 * guard's confirmation (lib/account-guard.mjs); without it, or after the plan check revoked it,
 * nothing is sent.
 */
export async function createSessionAndWait(client, { uri, provider = COPILOT_PROVIDER, workingDirectories, config, activeClient, progressToken, readyTimeoutMs = 600_000, onAction = () => {}, account }) {
  requireConfirmedAccount(account, 'createSession');
  const sub = client.attachSubscription(uri);
  const params = { channel: uri, provider, workingDirectories, config, activeClient, ...(progressToken ? { progressToken } : {}) };
  const created = client.request('createSession', params);
  const subscribed = client.request('subscribe', { channel: uri });
  const tracker = { state: null, actions: [], rejected: [], failed: null };
  let createError = null;
  await created.catch((e) => {
    createError = rpcErrorInfo(e);
  });
  if (createError) {
    await sub.close();
    subscribed.catch(() => {});
    return { ok: false, createError, tracker };
  }
  let snap;
  try {
    snap = await subscribed;
  } catch {
    snap = await client.request('subscribe', { channel: uri });
  }
  tracker.state = snap?.snapshot?.state ?? null;
  const ready = new Promise((resolve) => {
    const check = () => {
      if (tracker.state?.lifecycle === 'ready') resolve('ready');
      else if (tracker.state?.lifecycle === 'failed' || tracker.failed) resolve('failed');
    };
    check();
    (async () => {
      for await (const ev of sub) {
        if (ev.type !== 'action') continue;
        const env = ev.params;
        tracker.actions.push(env.action.type);
        onAction(env);
        if (env.rejectionReason !== undefined) {
          tracker.rejected.push({ type: env.action.type, reason: redact(env.rejectionReason) });
          continue;
        }
        if (env.action.type === ActionType.SessionCreationFailed) tracker.failed = env.action.error ?? { message: 'creation failed' };
        if (tracker.state) tracker.state = sessionReducer(tracker.state, env.action, () => {});
        check();
      }
    })().catch(() => {});
  });
  const lifecycle = await withTimeout(ready, readyTimeoutMs, 'waiting for session/ready');
  return { ok: lifecycle === 'ready', lifecycle, tracker, subscription: sub, creationError: tracker.failed ?? tracker.state?.creationError ?? null };
}

/** C2 step 5: the default chat (or the first chat), waiting briefly if the catalogue is empty. */
export async function defaultChatOf(tracker, { timeoutMs = 30_000 } = {}) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const s = tracker.state;
    const uri = s?.defaultChat ?? s?.chats?.[0]?.resource;
    if (uri) return uri;
    await new Promise((r) => setTimeout(r, 250));
  }
  return null;
}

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

/**
 * C4 as a policy object. Approves with a once-only option only when every edits target is inside
 * the worktree (and edits are allowed) or the shell command exactly matches the allowlist, each
 * allowlisted command at most maxApprovalsPerCommand times. Denies anything else with a message.
 */
export function makeC4Policy({ shellAllowlist = [], worktree = null, allowEdits = false, maxApprovalsPerCommand = 1, readContent = null } = {}) {
  const approvals = new Map();
  const decisions = new Map();
  const deny = (toolCall, rule, message) => ({
    approve: false, rule, reasonMessage: message, selectedOptionId: pickDenyOption(toolCall.options),
  });

  async function decide(toolCall) {
    if (decisions.has(toolCall.toolCallId)) return { ...decisions.get(toolCall.toolCallId), repeat: true };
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
    decisions.set(toolCall.toolCallId, record);
    return record;
  }

  /** Result confirmation: approved only for a call this policy approved. */
  function decideResult(toolCall) {
    const earlier = decisions.get(toolCall.toolCallId);
    return earlier?.approve ? { approve: true, rule: 'result-of-approved-call' } : { approve: false, rule: 'result-of-unapproved-call' };
  }

  return { decide, decideResult, decisions: () => [...decisions.values()] };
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
 * C3 with C4: subscribes to the chat, dispatches chat/turnStarted with our turnId and answers
 * confirmations through the policy until the turn ends (chat/turnComplete, chat/turnCancelled,
 * chat/error) or the timeout cancels it. Questions (chat/inputRequested) are declined. `account`
 * is the account guard's confirmation, as for createSessionAndWait.
 */
export async function runTurn(client, { chatUri, turnId, text, model = null, agent = null, policy, budget, timeoutMs = 300_000, onEvent = () => {}, account }) {
  requireConfirmedAccount(account, 'a turn');
  budget.take();
  const { result, subscription } = await client.subscribe(chatUri);
  let state = result.snapshot?.state ?? null;
  const record = { chatUri, turnId, text, model, agent, startedAt: nowIso(), usage: [], decisions: [], resultDecisions: [], questionsDeclined: [], rejected: [], autoConfirmed: [], end: null };
  const answered = new Set();
  const answeredResults = new Set();
  const dispatch = (action) => client.dispatch(chatUri, action);

  const handlePending = async () => {
    const turn = state?.activeTurn;
    if (!turn || turn.id !== turnId) return;
    for (const part of turn.responseParts ?? []) {
      if (part.kind !== 'toolCall') continue;
      const t = part.toolCall;
      if (t.status === 'pending-confirmation' && !answered.has(t.toolCallId)) {
        answered.add(t.toolCallId);
        const d = await policy.decide(t);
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
        if (env.rejectionReason !== undefined) {
          record.rejected.push({ type: a.type, reason: redact(env.rejectionReason) });
          continue;
        }
        if (state) state = chatReducer(state, a, () => {});
        if (a.type === ActionType.ChatUsage && a.turnId === turnId) record.usage.push(a.usage);
        if (a.type === ActionType.ChatToolCallReady && a.turnId === turnId && a.confirmed) {
          record.autoConfirmed.push({ toolCallId: a.toolCallId, confirmed: a.confirmed });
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
  const started = Date.now();
  dispatch({ type: ActionType.ChatTurnStarted, turnId, startedAt: nowIso(), message });
  let timer;
  const timedOut = new Promise((resolve) => {
    timer = setTimeout(() => resolve({ type: 'timeout' }), timeoutMs);
  });
  record.end = await Promise.race([ended, timedOut]);
  clearTimeout(timer);
  if (record.end.type === 'timeout') {
    dispatch({ type: ActionType.ChatTurnCancelled, turnId, duration: Date.now() - started });
    record.end.cancelDispatched = true;
    await Promise.race([ended, new Promise((r) => setTimeout(r, 15_000))]);
  }
  record.ms = Date.now() - started;
  const turn = state?.turns?.find((t) => t.id === turnId) ?? (state?.activeTurn?.id === turnId ? state.activeTurn : null);
  record.turnState = turn?.state ?? null;
  record.turnUsage = turn?.usage ?? null;
  record.toolCalls = toolCallsOf(turn);
  record.reply = redact(replyTextOf(turn));
  await subscription.close();
  return record;
}
