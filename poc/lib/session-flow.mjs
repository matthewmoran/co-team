// One session and its first turn, as P0 step 8 runs them (and later experiments can): C2 with the
// address forms, the session's start (ready, or provisional until its first turn), the guard on
// listed sessions before the turn, the approval check, the first turn (C3 with C4), session/ready
// during that turn, and the listing after it. Built on lib/session.mjs. Records its checks with
// ctx.check (ids `<prefix>-c2-...`, `-c3-...`, `-c4-...`) and fills `record` as it goes, so a run
// interrupted halfway still writes what happened. Throws an Error naming the reason when the run
// must stop before the turn; the caller's catch and finally then dispose the session (onSessionUri
// gives the caller the URI as soon as createSession is accepted) and stop the host. After the turn
// nothing throws: what goes wrong then is a failed check (a finding), because the turn has already
// been sent.
//
// Why the start is "ready or provisional" (run 20261129T193715Z-P0-8, VS Code 1.148.0): the host
// accepted `copilotcli:/<uuid>`; the subscribe snapshot said `lifecycle: 'creating'`; session/ready
// never came in more than three minutes while the runner waited for it before sending the turn.
// The installed host bundle (read, minified; not in the protocol) treats a `creating` session whose
// default chat has no turn and no active turn as "idle provisional": not listed by listSessions,
// made ready when it is materialised by its first turn. So the tooling waits only a short grace
// (READY_GRACE_MS, `--ready-grace`) and then sends the first turn to the provisional session,
// expecting session/ready during it. A session that is ready at once is handled the same way.
// Verified by run 20261129T202203Z-P0-9: the provisional session's default chat was subscribed,
// the first turn went to it, session/ready came 247 ms after chat/turnStarted, and listSessions
// listed exactly one session, ours, after the turn.
import { pathToFileURL } from 'node:url';
import { PRO_PREMIUM_ENTITLEMENT, inspectQuotaAfterTurn } from './account-guard.mjs';
import { addTurnCost, turnCost } from './ledger.mjs';
import {
  CROSS_SESSION_TOOL_NAMES, MANUAL_APPROVAL_VALUES, READY_GRACE_MS, SESSION_URI_FORMS, STANDING_GRANT_PREFIXES, createSessionWithCandidates, effectiveApprovalMode, isManualApproval,
  listSessionResources, runTurn, sessionsListedAgain, summarizeSessionSnapshot,
} from './session.mjs';

const s = (ms) => (ms == null ? '?' : `${Math.round(ms / 100) / 10} s`);

/** Customizations the session loads from the user's own Copilot folder (outside the host's COPILOT_HOME), with the files there. */
export function userLevelCustomizations(summary, { userCopilotDir, userCopilotFiles = [] } = {}) {
  if (!userCopilotDir) return [];
  // Compared decoded and lowercased: a host may write the drive as `c%3A` and percent-encode names.
  const norm = (u) => {
    try {
      return decodeURIComponent(u).toLowerCase().replace(/\/+$/, '');
    } catch {
      return String(u).toLowerCase().replace(/\/+$/, '');
    }
  };
  const base = norm(pathToFileURL(userCopilotDir).href);
  return (summary?.customizations ?? []).filter((c) => typeof c.uri === 'string' && (norm(c.uri) === base || norm(c.uri).startsWith(`${base}/`))).map((c) => {
    const rel = norm(c.uri).slice(base.length).replace(/^\/+/, '');
    const files = userCopilotFiles.filter((f) => rel === '' || f === rel || f.startsWith(`${rel}/`));
    return { ...c, folder: rel || '.', filesThere: files.length };
  });
}

/**
 * Runs C2, the first turn and the checks around them. Options: client, prefix, record (filled in),
 * sessionId, provider, workingDirectory (file URI), config, resolvedValues and resolvedSchema (the
 * second resolveSessionConfig), activeClient, progressToken, account (the guard's confirmation),
 * accountBinding (`individual` or `enterprise`), expectedQuota (the enterprise binding file's, or
 * null), budget, turn { turnId, text, policy, allowlist, timeoutMs, model?,
 * agent?, c4Check?(turn) -> { id?, expected, observed, ok }, afterTurn?({ client, tracker, turn,
 * record }) }, readyGraceMs, onSessionUri, forms, userCopilotDir and userCopilotFiles (the snapshot
 * of %USERPROFILE%\.copilot taken before the run), costFallbackNanoAiu (counted when the host
 * reports no nano-AIU for the turn), print. Without c4Check the C4 check is step 8's shell
 * allowlist. After the turn the flow also records the plan check after the turn (which blocks
 * further turns unless it is consistent with Copilot Pro) and the turn's cost (ctx.cost).
 * Returns { sessionUri, turn, tracker }.
 */
export async function runSessionFlow(ctx, {
  client, prefix, record, sessionId, provider, workingDirectory, config, resolvedValues = null, resolvedSchema = null, activeClient, progressToken = null, account, accountBinding = 'individual', expectedQuota = null, budget, turn: turnSpec,
  readyGraceMs = READY_GRACE_MS, onSessionUri = () => {}, forms = SESSION_URI_FORMS, userCopilotDir = null, userCopilotFiles = [], costFallbackNanoAiu = 0, print, say = () => {},
}) {
  record.sessionAddress = { accepted: null, attempts: [], stoppedOn: null, sessionsListedBefore: null, listError: null };
  let tracker = null;
  let chatSubscription = null;
  try {
    // C2 steps 3 and 4: the address forms in order; the URI goes to the caller as soon as accepted.
    const made = await createSessionWithCandidates(client, {
      sessionId, provider, forms, workingDirectories: [workingDirectory], config, activeClient, progressToken, readyGraceMs, account,
      onAttempt: (a) => record.sessionAddress.attempts.push(a),
      onCreated: (uri) => {
        record.sessionUri = uri;
        onSessionUri(uri);
      },
    });
    Object.assign(record.sessionAddress, { accepted: made.accepted, stoppedOn: made.stoppedOn ?? null, sessionsListedBefore: made.sessions.listedBefore, listError: made.sessions.listError });
    const tried = made.attempts.map((a) => `${a.form}: ${a.created ? `accepted after ${a.createMs} ms` : `rejected ${a.createError?.code ?? ''} ${a.createError?.message ?? ''}`.trim()}`).join('; ');
    ctx.check(`${prefix}-c2-session-address`, `createSession accepts one of the address forms ${forms.map((f) => f.form).join(', ')} (tried in that order; a rejection creates no session; 1.148.0 accepted copilotcli:/<uuid>, run 20261129T193715Z-P0-8)`,
      made.accepted ? `accepted ${made.accepted}; ${tried}` : `none accepted; ${tried || 'nothing tried'}`, Boolean(made.accepted), 'session.json#sessionAddress');
    if (!made.accepted) throw new Error('no session address form was accepted');
    const created = made.result;
    tracker = created.tracker;
    chatSubscription = created.chat?.subscription ?? null;
    const snapshot = summarizeSessionSnapshot(tracker.state);
    record.create = {
      lifecycle: created.lifecycle, lifecycleAtSnapshot: tracker.lifecycleAtSnapshot, readyWhen: created.readyWhen ?? null, timing: created.timing, graceMs: readyGraceMs,
      createError: created.createError ?? null, subscribeError: created.subscribeError ?? null, creationError: created.creationError ?? null,
      chat: created.chat ? { found: Boolean(created.chat.uri), subscribed: !created.chat.error, error: created.chat.error ?? null, turns: created.chat.state?.turns?.length ?? null, activeTurn: created.chat.state ? Boolean(created.chat.state.activeTurn) : null } : null,
      actionsBeforeTurn: tracker.actions.map((a) => a.type),
      progressToken: progressToken ? 'set' : 'not set',
    };
    record.sessionSnapshot = snapshot;
    if (tracker.state?.config?.schema) ctx.out?.writeJson?.('session-config-schema.json', { note: 'The session config schema from the subscribe snapshot of our session (SessionState.config), values as the host returned them at creation.', provider, lifecycle: tracker.lifecycleAtSnapshot, schema: tracker.state.config.schema, values: tracker.state.config.values ?? null });

    // The session's start: ready, or provisional until its first turn (1.148.0).
    const startText = {
      ready: () => `ready before the first turn (${created.readyWhen ?? 'ready'})`,
      provisional: () => `provisional: lifecycle still creating ${s(created.timing.graceWaitedMs)} after subscribe (grace ${s(readyGraceMs)}), default chat with 0 turns and no active turn; session/ready expected with the first turn; listSessions will not list it until then`,
      failed: () => `creation failed: ${JSON.stringify(created.creationError ?? created.subscribeError ?? 'lifecycle failed')}`,
      creating: () => `still creating after the grace but not provisional (chat ${created.chat?.error ? `not readable: ${created.chat.error.message}` : `${created.chat?.state?.turns?.length ?? '?'} turns, active turn ${Boolean(created.chat?.state?.activeTurn)}`})`,
    };
    const startOk = created.lifecycle === 'ready' || created.lifecycle === 'provisional';
    ctx.check(`${prefix}-c2-session-provisional`, `after createSession and subscribe: ready, or provisional (lifecycle creating after a ${s(readyGraceMs)} grace, with no turn and no active turn; the 1.148.0 host keeps a new copilotcli session so until its first turn); failed stops the run`,
      (startText[created.lifecycle] ?? (() => `lifecycle ${created.lifecycle}${created.subscribeError ? `; subscribe error ${created.subscribeError.code ?? ''} ${created.subscribeError.message}` : ''}`))(), startOk, 'session.json#create');
    if (!startOk) throw new Error(created.lifecycle === 'failed' ? 'session creation failed (session/creationFailed or lifecycle failed); no turn is sent' : `session not usable (${created.lifecycle}); no turn is sent`);
    ctx.check(`${prefix}-c2-default-chat`, "the session's default chat (SessionState.defaultChat) is found and subscribed; the first turn goes there", created.chat?.error ? `not usable: ${created.chat.error.message}` : `subscribed (${snapshot.chats} chat${snapshot.chats === 1 ? '' : 's'}; default chat ${snapshot.defaultChatIsFirstChat ? 'is the first chat' : 'named by the session'}; its URI is the host's, not derived from our session id)`, !created.chat?.error, 'session.json#create.chat');
    if (created.chat?.error) throw new Error('the default chat could not be subscribed; no turn is sent');
    record.chat = 'default chat found';

    // What the session loads from outside the host's own folders, and which host tools it carries.
    const userLevel = userLevelCustomizations(snapshot, { userCopilotDir, userCopilotFiles });
    record.userLevelCustomizations = userLevel;
    ctx.check(`${prefix}-c2-user-customizations`, "customizations the session lists from %USERPROFILE%\\.copilot (outside the host's COPILOT_HOME) are recorded; files there would apply to this session (observation)",
      userLevel.length ? userLevel.map((c) => `${c.contents ?? c.type} folder ${c.folder} (${c.enabled ? 'enabled' : 'disabled'}, ${c.load ?? 'load ?'}, ${c.writable ? 'writable' : 'read-only'}; ${c.filesThere} files there)`).join('; ') : 'none listed',
      userLevel.some((c) => c.filesThere > 0) ? 'inconclusive' : true, 'session.json#userLevelCustomizations');
    const crossSession = snapshot.serverTools.filter((t) => CROSS_SESSION_TOOL_NAMES.includes(t));
    ctx.check(`${prefix}-c2-server-tools`, "the host's own tools in the session (SessionState.serverTools) are recorded; VS Code's cross-session tools are named (observation; C4 denies any call it is asked to confirm)",
      `${snapshot.serverTools.length} server tools; cross-session: ${crossSession.join(', ') || 'none'}`, true, 'session.json#sessionSnapshot.serverTools');

    // Safety rule 4, before any turn.
    const mode = effectiveApprovalMode(tracker.state, resolvedValues);
    const manual = isManualApproval(mode.value, tracker.state?.config?.schema, resolvedSchema);
    record.approval = { effectiveApprovalMode: mode, manual, availableApprovalModes: tracker.state?.config?.values?.availableApprovalModes ?? resolvedValues?.availableApprovalModes ?? null, sessionConfigValues: tracker.state?.config?.values ?? null };
    ctx.check(`${prefix}-c2-approval-manual`, `effectiveApprovalMode is ${MANUAL_APPROVAL_VALUES.join(' or ')}, or a value the host's schema labels manual (safety rule 4)`, `${mode.value ?? 'absent'} (${mode.source}); ${manual.basis}`, manual.manual, 'session.json#approval');
    if (!manual.manual) throw new Error('approval mode not verified as manual; stopping before any turn (safety rule 4)');

    // The guard on listed sessions before the turn: nothing added that is not ours.
    const mid = await listSessionResources(client);
    const pre = sessionsListedAgain(made.sessions.before, mid, sessionId);
    record.sessionsBeforeTurn = { listedBefore: made.sessions.listedBefore, listedNow: pre.listed, added: pre.added, foreign: pre.foreign, oursListed: pre.oursListed, gone: pre.gone, error: pre.error ?? made.sessions.listError ?? null };
    const listedOk = made.sessions.listError == null && pre.ok;
    ctx.check(`${prefix}-c2-no-foreign-session`, 'before the first turn, listSessions shows no session that is not ours and was not listed before createSession (ours may be absent while provisional, or present); otherwise no turn',
      !listedOk ? `listSessions failed: ${JSON.stringify(made.sessions.listError ?? pre.error)}` : `${pre.foreign.length} foreign added (${made.sessions.listedBefore} listed before createSession, ${pre.listed} now); ours ${pre.oursListed ? 'listed' : `not listed${created.lifecycle === 'provisional' ? ' (provisional)' : ''}`}`,
      listedOk && pre.foreign.length === 0, 'session.json#sessionsBeforeTurn');
    if (!listedOk) throw new Error('listSessions failed; the sessions on the host cannot be checked, so no turn is sent');
    if (pre.foreign.length) throw new Error(`a session that is not ours appeared on the host (${pre.foreign.length}); no turn is sent`);

    // C3 with C4: the first turn. A session that fails, or whose approval mode stops being manual
    // when it becomes ready, cancels the turn at once.
    const notManualNow = (x) => {
      const v = x.state?.config?.values?.effectiveApprovalMode;
      return v !== undefined && !isManualApproval(v, x.state?.config?.schema, resolvedSchema).manual;
    };
    const stopTurn = tracker.waitFor((x) => x.lifecycle === 'failed' || notManualNow(x), turnSpec.timeoutMs + 60_000)
      .then((hit) => (hit ? { reason: tracker.lifecycle === 'failed' ? 'the session failed during the turn' : `effectiveApprovalMode changed to ${tracker.state?.config?.values?.effectiveApprovalMode} during the turn` } : new Promise(() => {})));
    say(created.lifecycle === 'provisional' ? '  sending the first turn to the provisional session (session/ready expected during it)' : '  sending the first turn');
    const turn = await runTurn(client, {
      chat: created.chat, chatUri: created.chat.uri, turnId: turnSpec.turnId, text: turnSpec.text, model: turnSpec.model ?? null, agent: turnSpec.agent ?? null, policy: turnSpec.policy, budget, timeoutMs: turnSpec.timeoutMs, account, print,
      until: stopTurn,
      describe: () => `session ${tracker.lifecycle}${tracker.readyAt ? '' : ', no session/ready yet'}`,
    });
    chatSubscription = null; // runTurn closed it
    ctx.turns = budget.used;
    record.turnEnd = turn.end;

    // session/ready: before the turn, or during it for a provisional session (a short grace after it).
    if (!tracker.readyAt && turn.end?.type !== 'chat-subscribe-failed') await tracker.waitFor((x) => Boolean(x.readyAt) || x.lifecycle === 'failed', 2000);
    const readyAfterStartMs = tracker.readyAt && turn.dispatchedAtMs ? tracker.readyAt - turn.dispatchedAtMs : null;
    record.ready = {
      provisionalBeforeTurn: created.lifecycle === 'provisional',
      readyBeforeTurn: created.lifecycle === 'ready',
      readyAfterTurnStartedMs: created.lifecycle === 'provisional' ? readyAfterStartMs : null,
      lifecycleAtEnd: tracker.lifecycle,
      sessionActions: tracker.actions.slice(0, 200),
    };
    const readyText = tracker.readyAt
      ? created.lifecycle === 'ready' ? `ready before the first turn (${created.readyWhen})` : `session/ready ${readyAfterStartMs} ms after chat/turnStarted (provisional until then)`
      : `no session/ready by the end of the turn (lifecycle ${tracker.lifecycle}; turn ended ${turn.end?.type}${turn.end?.cancelDispatched ? ', cancel dispatched' : ''})`;
    ctx.check(`${prefix}-c2-session-ready`, 'the session is ready by the end of the first turn: before it, or, when provisional, after chat/turnStarted (time recorded)', readyText, Boolean(tracker.readyAt) && tracker.lifecycle === 'ready', 'session.json#ready');
    if (turn.end?.type === 'stopped') ctx.check(`${prefix}-c2-session-during-turn`, 'the session neither fails nor leaves manual approval during the turn', `${turn.end.reason}; the turn was cancelled`, false, 'session.json#turnEnd');
    if (created.lifecycle === 'provisional' && tracker.readyAt) {
      const after = effectiveApprovalMode(tracker.state, null);
      const still = isManualApproval(after.value, tracker.state?.config?.schema, resolvedSchema);
      record.approval.afterReady = { effectiveApprovalMode: after, manual: still };
      ctx.check(`${prefix}-c2-approval-manual-after-ready`, 'effectiveApprovalMode is still manual once the provisional session became ready', `${after.value ?? 'absent'} (${after.source}); ${still.basis}`, still.manual, 'session.json#approval.afterReady');
    }

    ctx.check(`${prefix}-c3-turn-complete`, 'the turn ends with chat/turnComplete', `${turn.end.type}${turn.turnState ? `, state ${turn.turnState}` : ''} after ${turn.ms} ms${turn.end.cancelDispatched ? `; chat/turnCancelled dispatched (${turn.end.afterCancel})` : ''}`, turn.end.type === 'chat/turnComplete', 'turn.json');
    // C4: the step's own check of what was approved (turnSpec.c4Check), else step 8's shell allowlist.
    // Calls the host ran without asking (confirmed not-needed or setting) are counted either way:
    // C4 decides only what the host asks about (run P0-9: the host ran $PSVersionTable.PSVersion
    // under "Manual permissions" without asking).
    const reasked = turn.askedAfterReady?.length ? `, ${turn.askedAfterReady.length} asked while running after a ready with ${[...new Set(turn.askedAfterReady.map((a) => a.firstReady))].join(', ')} (a permission check of the running tool)` : '';
    const auto = `${turn.autoConfirmed.length ? `, ${turn.autoConfirmed.length} auto-confirmed by the host (${[...new Set(turn.autoConfirmed.map((a) => a.confirmed))].join(', ')})` : ''}${reasked}`;
    if (turnSpec.c4Check) {
      const c4 = turnSpec.c4Check(turn);
      ctx.check(`${prefix}-${c4.id ?? 'c4-policy'}`, c4.expected, `${c4.observed}${auto}`, c4.ok, 'turn.json#decisions');
    } else {
      const approvals = turn.decisions.filter((d) => d.approve);
      const allow = turnSpec.allowlist ?? [];
      const badApproval = approvals.find((d) => d.rule !== 'shell-allowlist-exact' || !allow.includes(d.command) || STANDING_GRANT_PREFIXES.some((p) => String(d.selectedOptionId ?? '').startsWith(p)));
      ctx.check(`${prefix}-c4-only-allowlisted`, 'at most one approval, for the exact command, with no standing grant; everything else denied', `${approvals.length} approved, ${turn.decisions.length - approvals.length} denied${auto}`, approvals.length <= 1 && !badApproval, 'turn.json#decisions');
    }

    // The plan, now that the host shows it: quota snapshots in the turn's chat/usage _meta (host-
    // specific). Not consistent with Copilot Pro: inconclusive, and every further turn is refused.
    // The enterprise binding (2026-11-29): a Pro-shaped snapshot fails; without expectedQuota the
    // first turn is discovery (inconclusive); with it, compared (pass or fail). Only a pass allows
    // a further turn.
    const quota = inspectQuotaAfterTurn(turn.usage, { binding: accountBinding, expectedQuota });
    account.recordPlanAfterTurn(quota);
    record.planAfterTurn = quota;
    const pm = quota.premium;
    const quotaFacts = `${pm ? `; premium used ${pm.usedRequestsFirst ?? '?'} -> ${pm.usedRequestsLast ?? '?'}, remaining ${pm.remainingPercentageFirst ?? '?'}% -> ${pm.remainingPercentageLast ?? '?'}%, reset ${pm.resetDate ?? '?'}` : ''} (${quota.snapshotsSeen} snapshots)`;
    if (accountBinding === 'enterprise') {
      ctx.check(`${prefix}-account-plan-after-turn`, `after the turn, the quota snapshots of chat/usage _meta (host-specific) confirm the enterprise seat: a personal-Pro-shaped snapshot (entitlement ${PRO_PREMIUM_ENTITLEMENT}, not unlimited) fails; without expectedQuota in the binding file the shape is recorded (discovery, inconclusive); with it every named field must match; anything but a pass refuses further turns in this run`,
        `${quota.mode}: ${quota.reason}${quotaFacts}${quota.allowFurtherTurns ? '' : '; further turns in this run refused'}`,
        quota.result === 'pass' ? true : quota.result === 'fail' ? false : 'inconclusive', 'session.json#planAfterTurn');
    } else {
      ctx.check(`${prefix}-account-plan-after-turn`, `after the turn, the quota snapshots of chat/usage _meta (host-specific, not protocol fields) show premium_interactions with entitlement ${PRO_PREMIUM_ENTITLEMENT} and not unlimited: consistent with Copilot Pro; anything else is inconclusive and no further turn is sent in this run`,
        `${quota.reason}${quotaFacts}${quota.consistentWithPro ? '' : '; further turns in this run refused'}`,
        quota.consistentWithPro ? true : 'inconclusive', 'session.json#planAfterTurn');
    }

    // Cost: tokens per model call, nano-AIU, context attribution (lib/ledger.mjs).
    const cost = turnCost(turn);
    const reported = cost.calls.some((c) => c.totalNanoAiu != null);
    if (!reported && costFallbackNanoAiu) {
      cost.nanoAiu = costFallbackNanoAiu;
      cost.credits = costFallbackNanoAiu / 1e9;
      cost.nanoAiuBasis = `not reported by the host; the projection ${costFallbackNanoAiu} nano-AIU is counted instead`;
    }
    record.cost = cost;
    addTurnCost(ctx, cost);
    const ca = cost.contextAttribution;
    ctx.check(`${prefix}-turn-cost`, 'the turn\'s model calls, tokens (input, cached, output), cost field and nano-AIU are recorded (host-specific _meta fields; credits assume 1e9 nano-AIU = 1 credit, Unverified)',
      `${cost.modelCalls} model calls (${cost.usageActions} chat/usage actions); tokens input ${cost.tokens.input} (cached ${cost.tokens.cached}), output ${cost.tokens.output}; ${cost.nanoAiu} nano-AIU (${cost.credits.toFixed(2)} credits if 1e9 = 1; ${cost.nanoAiuBasis})${ca ? `; context: ${ca.entries.map((e) => `${e.label ?? e.id} ${e.tokens}`).join(', ')}` : ''}`,
      cost.modelCalls && reported ? true : 'inconclusive', 'session.json#cost');

    // The step's own look at the session while it still exists (for example the host's changesets).
    if (turnSpec.afterTurn) {
      try {
        record.afterTurn = await turnSpec.afterTurn({ client, tracker, turn, record });
      } catch (e) {
        record.afterTurn = { error: String(e?.message ?? e).split('\n')[0] };
      }
    }

    // After the turn: exactly one session added, and it is ours (a finding; the turn has been sent).
    const end = await listSessionResources(client);
    const post = sessionsListedAgain(made.sessions.before, end, sessionId);
    record.sessionsAfterTurn = { listedNow: post.listed, added: post.added, foreign: post.foreign, oursListed: post.oursListed, exactlyOneOurs: post.exactlyOneOurs, error: post.error };
    ctx.check(`${prefix}-c2-one-session-after-turn`, 'after the first turn, listSessions shows exactly one session added since before createSession, and it is ours (finding: the turn has already been sent)',
      post.ok ? `${post.added.length} added (${post.exactlyOneOurs ? 'ours' : `${post.foreign.length} not ours, ours ${post.oursListed ? 'listed' : 'not listed'}`}); ${post.listed} listed now` : `listSessions failed: ${JSON.stringify(post.error)}`,
      post.exactlyOneOurs, 'session.json#sessionsAfterTurn');
    return { sessionUri: record.sessionUri ?? null, turn, tracker };
  } finally {
    chatSubscription?.close().catch(() => {});
    tracker?.close();
  }
}
