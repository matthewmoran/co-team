// Cost accounting per turn and run, the credit ledger, and the budget gate (docs/12, "Credits").
//
// What the host reports (run 20261129T202203Z-P0-9, VS Code 1.148.0, personal Copilot Pro):
// every `chat/usage` action carries the protocol's UsageInfo (inputTokens, outputTokens,
// cacheReadTokens, model) and, in `_meta`, fields of this host's own: `vscode.modelCall` (one
// model call: tokens, duration, service request identifiers), `cost`, `copilotUsage.totalNanoAiu`
// (and `sessionTotalNanoAiu`, `sessionAiCreditsStatus`), `quotaSnapshots`, `turnTokenTotals` and,
// once per session in that run, `contextAttribution`. The package types UsageInfo._meta only as
// "additional provider-specific metadata", so none of these is a protocol field: they are extras
// of the 1.148.0 host and may change with it.
//
// In P0-9 one turn made two model calls and the host sent three `chat/usage` actions: the first
// call twice (the second copy adding `contextAttribution` and the session totals), then the
// second call. `totalNanoAiu` was 10,466,050,000 after the first call and 11,012,540,000 after the
// second, while `turnTokenTotals` summed both calls: so `totalNanoAiu` reads as a running total for
// the turn (inferred from one turn, not documented). A turn's nano-AIU here is therefore the last
// value when the values never decrease, and the sum of the per-call values otherwise (which over-
// rather than under-counts if they were per call after all).
//
// The budget gate assumes 1e9 nano-AIU = one Copilot credit (NANO_AIU_PER_CREDIT). That
// equivalence is Unverified: GitHub documents credits ("AI credits", 1 credit = $0.01) but not
// this field. The gate is only as good as that assumption. The ceiling is POC_CREDIT_CEILING
// (docs/12: 600 credits on the personal Pro plan); a flag may lower it for a run, and nothing but
// editing the constant raises it. The ledger counts only our runs: the owner's own Copilot use on
// the same account is not in it.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { EvidenceWriter } from './evidence.mjs';
import { EVIDENCE_DIR } from './paths.mjs';

/** The proof of concept's credit ceiling on the personal Pro plan (docs/12, Credits). Only editing this raises it. */
export const POC_CREDIT_CEILING = 600;
/** Assumed nano-AIU per Copilot credit for the gate. Unverified (see the header). */
export const NANO_AIU_PER_CREDIT = 1e9;
/** Exit code when the ledger gate refuses a run or a turn. */
export const LEDGER_EXIT = 6;

/** Thrown by TurnBudget (lib/session.mjs) when the ledger gate refuses a turn. */
export class BudgetGateError extends Error {
  constructor(message) {
    super(message);
    this.name = 'BudgetGateError';
    this.exitCode = LEDGER_EXIT;
  }
}
export const LEDGER_FILE_NAME = 'ledger.json';
export const ledgerFile = (evidenceDir = EVIDENCE_DIR) => path.join(evidenceDir, LEDGER_FILE_NAME);

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const MODEL_CALL = 'vscode.modelCall';

/**
 * The distinct model calls behind a turn's `chat/usage` actions, in order. Actions that repeat one
 * call (same `vscode.modelCall.eventId`, else apiCallId, else the same model, token counts and
 * nano-AIU in a row) are merged; the later copy's extra fields (contextAttribution, session
 * totals) are kept. Identifiers are used here in memory only and never returned.
 */
export function modelCallsOf(usages = []) {
  const calls = [];
  let lastKey = null;
  for (const u of usages) {
    if (!u || typeof u !== 'object') continue;
    const mc = u._meta?.[MODEL_CALL] ?? {};
    const nano = num(u._meta?.copilotUsage?.totalNanoAiu);
    const idKey = mc.eventId ?? mc.apiCallId ?? null;
    const key = idKey && idKey !== '[service-id]' ? `id:${idKey}` : `v:${JSON.stringify([u.model ?? mc.model ?? null, u.inputTokens ?? null, u.outputTokens ?? null, u.cacheReadTokens ?? null, nano])}`;
    const fields = {
      model: u.model ?? mc.model ?? null,
      inputTokens: num(u.inputTokens) ?? num(mc.inputTokens) ?? 0,
      cachedTokens: num(u.cacheReadTokens) ?? num(mc.cacheReadTokens) ?? 0,
      outputTokens: num(u.outputTokens) ?? num(mc.outputTokens) ?? 0,
      cost: num(u._meta?.cost),
      totalNanoAiu: nano,
      sessionTotalNanoAiu: num(u._meta?.copilotUsage?.sessionTotalNanoAiu),
      aiCreditsStatus: u._meta?.copilotUsage?.sessionAiCreditsStatus ?? null,
      durationMs: num(mc.durationMs),
      timeToFirstTokenMs: num(mc.timeToFirstTokenMs),
    };
    const ca = u._meta?.contextAttribution;
    const attribution = ca && typeof ca === 'object' ? { totalTokens: num(ca.totalTokens), entries: (ca.entries ?? []).map((e) => ({ kind: e.kind ?? null, id: e.id ?? null, label: e.label ?? null, tokens: num(e.tokens) })), compactions: num(ca.compactions?.count) } : null;
    if (key === lastKey && calls.length) {
      const c = calls.at(-1);
      c.usageActions += 1;
      for (const [k, v] of Object.entries(fields)) if (v != null) c[k] = v;
      if (attribution) c.contextAttribution = attribution;
    } else {
      calls.push({ index: calls.length + 1, usageActions: 1, ...fields, contextAttribution: attribution });
    }
    lastKey = key;
  }
  return calls;
}

/**
 * A turn's cost record: per model call tokens (input, cached, output), `cost`, nano-AIU and the
 * context attribution; the turn's totals; the nano-AIU and how it was read (`basis`); credits
 * under the Unverified NANO_AIU_PER_CREDIT. Takes the turn record of lib/session.mjs runTurn (its
 * `usage` array is every chat/usage of the turn).
 */
export function turnCost(turn) {
  const calls = modelCallsOf(turn?.usage ?? []);
  const tokens = calls.reduce((t, c) => ({ input: t.input + c.inputTokens, cached: t.cached + c.cachedTokens, output: t.output + c.outputTokens }), { input: 0, cached: 0, output: 0 });
  const nanos = calls.map((c) => c.totalNanoAiu).filter((v) => v != null);
  const monotonic = nanos.every((v, i) => i === 0 || v >= nanos[i - 1]);
  const nanoAiu = !nanos.length ? 0 : monotonic ? nanos.at(-1) : nanos.reduce((a, b) => a + b, 0);
  const basis = !nanos.length ? 'no copilotUsage.totalNanoAiu reported' : monotonic ? 'running total for the turn: the last copilotUsage.totalNanoAiu (values never decreased; inferred from run P0-9)' : 'values decreased within the turn: the sum of the per-call values (over-counts if they are running totals)';
  const perCallNano = calls.map((c, i) => (c.totalNanoAiu == null ? null : monotonic && i > 0 && calls[i - 1].totalNanoAiu != null ? c.totalNanoAiu - calls[i - 1].totalNanoAiu : c.totalNanoAiu));
  const attribution = calls.find((c) => c.contextAttribution)?.contextAttribution ?? null;
  return {
    modelCalls: calls.length,
    usageActions: (turn?.usage ?? []).length,
    calls: calls.map((c, i) => ({ ...c, nanoAiuThisCall: perCallNano[i] })),
    tokens,
    costField: calls.reduce((a, c) => a + (c.cost ?? 0), 0),
    nanoAiu,
    nanoAiuBasis: basis,
    credits: nanoAiu / NANO_AIU_PER_CREDIT,
    creditsAssumption: `1e9 nano-AIU = 1 credit (Unverified)`,
    contextAttribution: attribution,
    aiCreditsStatus: calls.at(-1)?.aiCreditsStatus ?? null,
    turnState: turn?.turnState ?? null,
    turnEnd: turn?.end?.type ?? null,
  };
}

/** Adds a turn's cost to the run (ctx.cost, and ctx.tokens as totals over model calls). */
export function addTurnCost(ctx, cost) {
  ctx.cost ??= { turns: [], modelCalls: 0, tokens: { input: 0, cached: 0, output: 0 }, nanoAiu: 0, credits: 0, creditsAssumption: `1e9 nano-AIU = 1 credit (Unverified)` };
  const c = ctx.cost;
  c.turns.push({ modelCalls: cost.modelCalls, tokens: cost.tokens, nanoAiu: cost.nanoAiu, basis: cost.nanoAiuBasis, turnEnd: cost.turnEnd });
  c.modelCalls += cost.modelCalls;
  for (const k of ['input', 'cached', 'output']) c.tokens[k] += cost.tokens[k];
  c.nanoAiu += cost.nanoAiu;
  c.credits = c.nanoAiu / NANO_AIU_PER_CREDIT;
  ctx.tokens = { ...c.tokens };
  return c;
}

// ---------------------------------------------------------------- the ledger file

const LEDGER_NOTE = [
  'One row per real signed-in run of the proof of concept (runs that sent no turn before 20261129T202203Z-P0-9 spent nothing and are not listed).',
  'nanoAiu is the host\'s _meta.copilotUsage.totalNanoAiu per turn, summed per run (lib/ledger.mjs turnCost).',
  `credits assumes 1e9 nano-AIU = 1 Copilot credit, which is Unverified; the budget gate (lib/ledger.mjs) uses that assumption and the ceiling POC_CREDIT_CEILING in lib/ledger.mjs.`,
  'Only our runs are counted, never the owner\'s own Copilot use on the same account.',
].join(' ');

/** Reads the ledger. A missing or malformed file is an error, never an empty ledger. */
export function readLedger(file = ledgerFile()) {
  if (!existsSync(file)) return { ok: false, file, rows: [], error: `the ledger ${path.basename(file)} is missing; what earlier runs spent is unknown` };
  try {
    const ledger = JSON.parse(readFileSync(file, 'utf8'));
    if (!Array.isArray(ledger?.rows)) return { ok: false, file, rows: [], error: 'the ledger has no rows array' };
    const bad = ledger.rows.findIndex((r) => !r || typeof r.runId !== 'string' || num(r.nanoAiu) == null || r.nanoAiu < 0 || num(r.turns) == null);
    if (bad >= 0) return { ok: false, file, rows: [], error: `ledger row ${bad + 1} lacks runId, turns or a non-negative nanoAiu` };
    return { ok: true, file, ledger, rows: ledger.rows };
  } catch (e) {
    return { ok: false, file, rows: [], error: `the ledger is not readable JSON (${String(e.message).split('\n')[0]})` };
  }
}

export function ledgerTotals(rows) {
  return rows.reduce((t, r) => ({ runs: t.runs + 1, turns: t.turns + (r.turns ?? 0), nanoAiu: t.nanoAiu + (r.nanoAiu ?? 0) }), { runs: 0, turns: 0, nanoAiu: 0 });
}

/** The largest nano-AIU of any one turn in the ledger, or the floor, whichever is larger. */
export function projectTurnNanoAiu(rows, floorNanoAiu) {
  const perTurn = rows.filter((r) => r.turns > 0).map((r) => (Array.isArray(r.turnNanoAiu) && r.turnNanoAiu.length ? Math.max(...r.turnNanoAiu) : r.nanoAiu / r.turns));
  return Math.max(floorNanoAiu ?? 0, ...perTurn);
}

/** `--credit-ceiling <credits>`: a positive number at most POC_CREDIT_CEILING; it can only lower the ceiling. */
export function parseCreditCeiling(value, { max = POC_CREDIT_CEILING, maxName = 'POC_CREDIT_CEILING in poc/lib/ledger.mjs' } = {}) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) throw new Error('--credit-ceiling takes a positive number of credits');
  if (n > max) throw new Error(max === POC_CREDIT_CEILING ? `--credit-ceiling can only lower the ceiling: at most ${POC_CREDIT_CEILING} (POC_CREDIT_CEILING in poc/lib/ledger.mjs)` : `--credit-ceiling can only lower the ceiling: at most the ${maxName}`);
  return n;
}

/**
 * The budget gate: refuses when what the ledger holds plus `turns` projected turns would exceed
 * the ceiling. Returns { ok, reason, spentNanoAiu, spentCredits, projectedNanoAiu, afterCredits,
 * ceilingCredits, rows, file }. A missing or malformed ledger refuses.
 */
export function ledgerGate({ file = ledgerFile(), ceilingCredits = POC_CREDIT_CEILING, maxCredits = POC_CREDIT_CEILING, ceilingName = 'POC_CREDIT_CEILING', showCeiling = true, floorNanoAiu = 0, turns = 1, extraNanoAiu = 0 } = {}) {
  // The personal binding's ceiling is POC_CREDIT_CEILING; the enterprise binding's is its binding
  // file's creditCeiling (maxCredits), whose value its terminal does not show (showCeiling false).
  const ceiling = Math.min(ceilingCredits, maxCredits);
  const l = readLedger(file);
  const base = { file, ceilingCredits: ceiling, maxCredits, ceilingName, showCeiling, assumption: `1e9 nano-AIU = 1 credit (Unverified)` };
  if (!l.ok) return { ...base, ok: false, reason: l.error, spentNanoAiu: null, spentCredits: null, projectedNanoAiu: null, afterCredits: null, rows: 0 };
  const totals = ledgerTotals(l.rows);
  const projectedNanoAiu = projectTurnNanoAiu(l.rows, floorNanoAiu) * turns;
  const spent = totals.nanoAiu + extraNanoAiu;
  const after = (spent + projectedNanoAiu) / NANO_AIU_PER_CREDIT;
  const ok = after <= ceiling;
  return {
    ...base, ok, rows: l.rows.length, spentNanoAiu: spent, spentCredits: spent / NANO_AIU_PER_CREDIT, projectedNanoAiu, afterCredits: after,
    reason: ok ? `ledger ${(spent / NANO_AIU_PER_CREDIT).toFixed(2)} of ${showCeiling ? ceiling : `the ${ceilingName}`} credits spent; this ${turns === 1 ? 'turn' : `${turns} turns`} projected ${(projectedNanoAiu / NANO_AIU_PER_CREDIT).toFixed(2)}; ${after.toFixed(2)} after`
      : `ledger ${(spent / NANO_AIU_PER_CREDIT).toFixed(2)} credits spent plus ${(projectedNanoAiu / NANO_AIU_PER_CREDIT).toFixed(2)} projected would exceed ${showCeiling ? `the ceiling of ${ceiling} credits` : `the ${ceilingName}`}`,
  };
}

/** One sentence for the terminal and the dry run. */
export const describeGate = (g) => (g.showCeiling === false
  ? `${g.ok ? 'allowed' : 'REFUSED'}: ${g.reason} (assumes ${g.assumption}; ceiling: the ${g.ceilingName}, value not shown${g.ceilingCredits < g.maxCredits ? ', lowered by --credit-ceiling' : ''})`
  : `${g.ok ? 'allowed' : 'REFUSED'}: ${g.reason} (assumes ${g.assumption}; ceiling POC_CREDIT_CEILING ${POC_CREDIT_CEILING}${g.ceilingCredits < POC_CREDIT_CEILING ? `, lowered to ${g.ceilingCredits} by --credit-ceiling` : ''})`);

/**
 * Appends one row to the ledger through the evidence writer (so it is redacted and scanned like
 * every committed file). Refuses a second row for the same run id. Returns the row.
 */
export function appendLedgerRow(row, { evidenceDir = EVIDENCE_DIR } = {}) {
  const file = ledgerFile(evidenceDir);
  const l = existsSync(file) ? readLedger(file) : { ok: true, rows: [], ledger: null };
  if (!l.ok) throw new Error(`cannot append to the ledger: ${l.error}`);
  if (l.rows.some((r) => r.runId === row.runId)) throw new Error(`the ledger already has a row for ${row.runId}`);
  const ledger = { note: LEDGER_NOTE, unit: { field: '_meta.copilotUsage.totalNanoAiu of chat/usage (host-specific, VS Code 1.148.0)', nanoAiuPerCredit: NANO_AIU_PER_CREDIT, equivalence: 'Unverified' }, ...(l.ledger ?? {}), rows: [...l.rows, row] };
  ledger.note = LEDGER_NOTE;
  new EvidenceWriter(evidenceDir).writeJson(LEDGER_FILE_NAME, ledger);
  return row;
}

/** An empty ledger for a binding (the setup helper creates the enterprise binding's, git-ignored). */
export function createEmptyLedger({ evidenceDir, binding }) {
  const file = ledgerFile(evidenceDir);
  if (existsSync(file)) return { created: false, file };
  new EvidenceWriter(evidenceDir).writeJson(LEDGER_FILE_NAME, { note: LEDGER_NOTE, binding, unit: { field: '_meta.copilotUsage.totalNanoAiu of chat/usage (host-specific, VS Code 1.148.0)', nanoAiuPerCredit: NANO_AIU_PER_CREDIT, equivalence: 'Unverified' }, ceiling: binding === 'individual' ? 'POC_CREDIT_CEILING in poc/lib/ledger.mjs' : 'creditCeiling in the machine-local enterprise binding file', rows: [] });
  return { created: true, file };
}

/** The ledger row for a finished run (ctx from lib/runner.mjs startRun, with ctx.cost). */
export function ledgerRowFor(ctx, { script, model = null, quota = null, recordedBy = 'runner' } = {}) {
  const c = ctx.cost ?? { turns: [], modelCalls: 0, tokens: { input: 0, cached: 0, output: 0 }, nanoAiu: 0 };
  return {
    runId: ctx.runId,
    date: ctx.startedAt?.slice(0, 10) ?? null,
    experiment: ctx.experiment,
    steps: ctx.steps,
    script,
    account: ctx.account,
    model,
    turns: c.turns.length,
    modelCalls: c.modelCalls,
    tokens: c.tokens,
    nanoAiu: c.nanoAiu,
    turnNanoAiu: c.turns.map((t) => t.nanoAiu),
    credits: c.nanoAiu / NANO_AIU_PER_CREDIT,
    creditsAssumption: `1e9 nano-AIU = 1 credit (Unverified)`,
    premiumRequests: quota,
    recordedBy,
    recordedAt: new Date().toISOString(),
  };
}
