// A fake AHP host for the self-test (poc/selftest.mjs) and its child runs
// (poc/selftest/cleanup-child.mjs): WebSocket upgrade with ?tkn=, JSON-RPC, and one scripted turn.
// Not an agent host; it speaks just enough of AHP 1.1.0 for C1 steps 5 to 7, C2, C3 and C4.
//
// Session addresses, modelled on what the 1.148.0 host did (run 20261129T171145Z-P0-6): a
// `subscribe` to a session that does not exist is rejected with -32001 "No agent for session:
// <uri>". The fake rejects a createSession with another scheme than `acceptedSessionScheme`
// (default: the provider id, `copilotcli`, the form 1.148.0 accepted in run 20261129T193715Z-P0-8)
// the same way; that rejection is the fake's assumption.
//
// Session lifecycle, modelled on run 20261129T193715Z-P0-8 and the 1.148.0 host bundle (readyOn,
// default 'first-turn'): a new session is `lifecycle: 'creating'` with one chat whose URI is the
// host's own (`ahp-chat:/<another uuid>`), not listed by listSessions while it has no turn, and
// gets session/ready when the first chat/turnStarted arrives (then it is listed). 'snapshot' gives
// a session that is ready in the subscribe snapshot, 'soon' one that gets session/ready 20 ms
// after subscribe, 'never' one that never gets it. The host also sends `ping` requests to the
// client (pingEveryMs; the 1.148.0 host every 10 s) and records the answers.
import { randomUUID } from 'node:crypto';
import net from 'node:net';
import { pathToFileURL } from 'node:url';
import { COPILOT_PROVIDER } from '../lib/client.mjs';
import { FrameParser, OPCODE, acceptFor, encodeFrame } from '../lib/ws-pipe.mjs';

const schemeOf = (uri) => /^([a-z][a-z0-9+.-]*):/i.exec(String(uri))?.[1] ?? null;
const idOf = (uri) => String(uri).replace(/^[a-z][a-z0-9+.-]*:\/*/i, '');
export const MODEL_STATUS_KEY = `vscode.agentModelCatalog.status.${COPILOT_PROVIDER}`;

/**
 * Options: connectionToken (a string, or a function returning it: the child reads the runner's
 * token file), githubToken, approvalMode, psTable, afterAuthMeta (plan fields after sign-in),
 * acceptedSessionScheme, createSessionError ({ code, message }: every createSession rejected),
 * createDelayMs (delay before createSession answers), vscodeApprovalKeys (VS Code's autoApprove
 * keys with enum labels, as 1.148.0 returned them), modelsAfterAuthMs (no models and a `pending`
 * catalogue status until this long after authenticate, then root/agentsChanged and
 * root/configChanged; null lists models from the start), readyOn ('first-turn', 'snapshot',
 * 'soon', 'never'), creationFails ({ errorType, message }: session/creationFailed 20 ms after
 * subscribe), stallTurn (the turn starts and never ends), foreignSessionOnCreate (another client's
 * session appears, listed, when ours is created), approvalAfterReady (effectiveApprovalMode the
 * session switches to when it becomes ready), pingEveryMs (server ping requests), usageMeta
 * ('pro': chat/usage carries _meta as the 1.148.0 host sent it in run P0-9, with service request
 * identifiers, cost, copilotUsage.totalNanoAiu, a Pro quota snapshot and contextAttribution, the
 * first model call reported twice; 'unlimited': the same with an unlimited premium entitlement;
 * 'none': no _meta), turnPlay ('shell', the step-8 play; 'file-edit', the file-change play) and
 * fileEdit ({ workingDir, target, other, scenario, apply(kind) } for 'file-edit'; scenario
 * 'confirm' plays an edit of another path (to be denied), a shell attempt (to be denied), an edit
 * of the target that needs confirmation (to be approved; `apply('edit')` changes the file) and a
 * second edit of the target (to be denied: at most once); 'reconfirm' run P0-10's sequence, a
 * ready with `confirmed: 'not-needed'` and then, while the tool runs, a confirmation request for
 * the same call (to be approved once); 'auto' an edit of the target the host
 * confirms itself (`confirmed: 'not-needed'`); 'shell' a shell command the host runs without asking
 * that changes the target (`apply('shell')`); 'none' a reply without any tool call; 'ask-twice' one
 * edit call of the target that asks for confirmation, and after an approval asks again for the same
 * call (the second request must be answered too); 'ask-many' the same call asking again after every
 * approval, up to five times; a denial ends the call and the turn).
 */
export function startFakeHost({ connectionToken, githubToken, approvalMode = 'manual', psTable = '', afterAuthMeta = null, acceptedSessionScheme = COPILOT_PROVIDER, createSessionError = null, createDelayMs = 0, vscodeApprovalKeys = false, modelsAfterAuthMs = null, readyOn = 'first-turn', creationFails = null, stallTurn = false, foreignSessionOnCreate = false, approvalAfterReady = null, pingEveryMs = null, usageMeta = 'pro', turnPlay = 'shell', fileEdit = null }) {
  const seen = { confirmations: [], authenticated: false, created: [], createRejected: [], subscribeRejected: [], disposed: [], connections: 0, refused: 0, turnsStarted: [], turnsCancelled: [], readySent: [], pingsSent: 0, pings: [], listed: [], changesetSubscribes: [], edits: [] };
  const sessions = new Map();
  const chatSession = new Map();
  let seq = 0;
  let modelsReady = modelsAfterAuthMs == null;
  const tokenNow = () => (typeof connectionToken === 'function' ? connectionToken() : connectionToken);
  /** Listed by listSessions: not provisional (creating with no turn), as 1.148.0 does. */
  const isListed = (s) => !(s.lifecycle === 'creating' && s.turns === 0);
  const server = net.createServer((socket) => {
    let head = Buffer.alloc(0);
    let parser = null;
    let pingTimer = null;
    let pingId = 0;
    const send = (obj) => socket.writable && socket.write(encodeFrame(OPCODE.text, JSON.stringify(obj), { mask: false }));
    const action = (channel, a, origin) => send({ jsonrpc: '2.0', method: 'action', params: { channel, serverSeq: ++seq, action: a, ...(origin ? { origin } : {}) } });
    const chats = new Map();
    let authed = false;
    const makeReady = (uri) => {
      const s = sessions.get(uri);
      if (!s || s.lifecycle !== 'creating') return;
      s.lifecycle = 'ready';
      seen.readySent.push({ uri, at: Date.now() });
      action(uri, { type: 'session/ready' });
      if (approvalAfterReady) action(uri, { type: 'session/configChanged', config: { effectiveApprovalMode: approvalAfterReady } });
    };
    const models = () => (modelsReady ? [{ id: 'fake-model-1', provider: COPILOT_PROVIDER, name: 'Fake', policyState: 'enabled' }] : []);
    const copilotAgent = () => ({ provider: COPILOT_PROVIDER, displayName: 'Fake Copilot', description: '', models: models(), protectedResources: [{ resource: 'https://api.github.com', scopes_supported: ['read:user'], required: true }, { resource: 'https://api.github.com/repos', scopes_supported: ['repo'], required: false }], ...(authed && afterAuthMeta ? { _meta: afterAuthMeta } : {}) });
    const agents = () => [{ provider: 'claude', displayName: 'Fake Claude', description: '', models: [], protectedResources: [{ resource: 'https://api.github.com', scopes_supported: ['read:user', 'user:email'], required: false }] }, copilotAgent()];

    // chat/usage as the 1.148.0 host sent it in run P0-9: the first model call twice (the second
    // copy adding the session totals and contextAttribution), then the second call; the turn's
    // copilotUsage.totalNanoAiu is a running total.
    const quota = () => ({
      premium_interactions: { isUnlimitedEntitlement: usageMeta === 'unlimited', entitlementRequests: usageMeta === 'unlimited' ? -1 : 1500, usedRequests: 11, remainingPercentage: 99.3, overage: 0, overageAllowedWithExhaustedQuota: false, resetDate: '2026-12-01T00:00:00Z', overageEntitlement: 0 },
      chat: { isUnlimitedEntitlement: true, entitlementRequests: -1, usedRequests: 0, remainingPercentage: 100, overage: 0, overageAllowedWithExhaustedQuota: false, resetDate: '2026-12-01T00:00:00Z' },
    });
    const usageFor = (n, { inputTokens, outputTokens, cacheReadTokens, nano, extra = {} }) => ({
      inputTokens, outputTokens, model: 'fake-model-1', cacheReadTokens,
      ...(usageMeta === 'none' ? {} : { _meta: { 'vscode.modelCall': { schemaVersion: 1, sdkSessionId: 'fake-sdk-session-1', eventId: `fake-event-${n}`, apiCallId: `msg_fake${n}`, providerCallId: `FAKE:${n}`, serviceRequestId: `fake-request-${n}`, model: 'fake-model-1', durationMs: 10, inputTokens, outputTokens, cacheReadTokens }, cost: 1, copilotUsage: { totalNanoAiu: nano, ...extra }, quotaSnapshots: quota(), turnTokenTotals: [{ model: 'fake-model-1', inputTokens, cachedTokens: cacheReadTokens, outputTokens }] } }),
    });
    const sendUsage = (chat, turnId) => {
      const u1 = usageFor(1, { inputTokens: 120, outputTokens: 10, cacheReadTokens: 0, nano: 2_000_000_000 });
      action(chat, { type: 'chat/usage', turnId, usage: u1 });
      action(chat, { type: 'chat/usage', turnId, usage: usageMeta === 'none' ? u1 : { ...u1, _meta: { ...u1._meta, copilotUsage: { ...u1._meta.copilotUsage, sessionTotalNanoAiu: 2_000_000_000, sessionAiCreditsStatus: 'complete' }, contextAttribution: { totalTokens: 100, entries: [{ kind: 'system', id: 'systemPrompt', label: 'System prompt', tokens: 60 }, { kind: 'toolDefinition', id: 'toolDefinition', label: 'toolDefinition', tokens: 40 }], compactions: { count: 0 } } } } });
      action(chat, { type: 'chat/usage', turnId, usage: usageFor(2, { inputTokens: 130, outputTokens: 30, cacheReadTokens: 120, nano: 2_100_000_000 }) });
    };
    const fileUri = (p) => pathToFileURL(p).href;
    // The edit confirmation as the 1.148.0 host sent it in run P0-10: confirmationTitle, edits whose
    // after.content is a pending-edit-content URI carrying the file's path in hex, and the diff in
    // _meta.permissionRequest.
    const pendingUri = (chat, id, file) => `pending-edit-content://${Buffer.from(chat).toString('hex')}/${id}/${Buffer.from(file).toString('hex')}`;
    const editCall = (chat, turnId, id, file, { confirmed = null, options = true, start = true } = {}) => {
      if (start) action(chat, { type: 'chat/toolCallStart', turnId, toolCallId: id, toolName: 'edit', displayName: 'Edit File', _meta: { toolKind: 'edit' } });
      action(chat, {
        type: 'chat/toolCallReady', turnId, toolCallId: id, invocationMessage: `Edit ${file}`, intention: 'append a line', _meta: { toolKind: 'edit', ...(confirmed ? {} : { permissionRequest: { diff: '+Edited by a co-team PoC agent session.\n' } }) },
        toolInput: JSON.stringify({ path: file, old_str: '- Tests: `node --test`.', new_str: '- Tests: `node --test`.\nEdited by a co-team PoC agent session.' }),
        ...(confirmed ? { confirmed } : {
          confirmationTitle: 'Write file?', edits: { items: [{ before: { uri: fileUri(file), content: { uri: fileUri(file) } }, after: { uri: fileUri(file), content: { uri: pendingUri(chat, id, file) } }, diff: { added: 1, removed: 0 } }] },
          ...(options ? { options: [{ id: 'allow-once', label: 'Allow once', kind: 'approve', group: 1 }, { id: `allow-session-rules:${JSON.stringify(['Edit(./**)'])}`, label: 'Allow edits in this session', kind: 'approve', group: 1 }, { id: 'deny', label: 'Deny', kind: 'deny', group: 2 }] } : {}),
        }),
      });
    };
    const completeEdit = (chat, turnId, id, file) => action(chat, { type: 'chat/toolCallComplete', turnId, toolCallId: id, result: { success: true, pastTenseMessage: `Edited ${file}`, content: [{ type: 'fileEdit', before: { uri: fileUri(file), content: { uri: 'ahp-content:/b' } }, after: { uri: fileUri(file), content: { uri: 'ahp-content:/a' } }, diff: { added: 1, removed: 0 } }] } });
    const shellCall = (chat, turnId, id, command, { confirmed = null } = {}) => {
      action(chat, { type: 'chat/toolCallStart', turnId, toolCallId: id, toolName: 'powershell', displayName: 'Run Shell Command', _meta: { toolKind: 'terminal', language: 'powershell' } });
      action(chat, { type: 'chat/toolCallReady', turnId, toolCallId: id, invocationMessage: `Running ${command}`, toolInput: JSON.stringify({ command, description: 'selftest' }), _meta: { toolKind: 'terminal', language: 'powershell' }, ...(confirmed ? { confirmed } : { options: [{ id: 'allow-once', label: 'Allow once', kind: 'approve' }, { id: 'deny', label: 'Deny', kind: 'deny' }] }) });
    };
    const finishTurn = (chat, turnId, text) => {
      action(chat, { type: 'chat/responsePart', turnId, part: { kind: 'markdown', id: 'p1', content: text } });
      sendUsage(chat, turnId);
      action(chat, { type: 'chat/turnComplete', turnId, duration: 42 });
    };
    const changesetsFor = (chat) => [
      { label: 'Uncommitted', description: 'Show uncommitted changes in this session', uriTemplate: `${chat}/changeset/uncommitted`, changeKind: 'uncommitted' },
      { label: 'This Turn', description: 'Show changes made in this turn', uriTemplate: `${chat}/changeset/turn/{turnId}`, changeKind: 'turn' },
    ];
    const fileEditScript = (chat, turnId) => {
      const c = chats.get(chat);
      c.turnId = turnId;
      action(chat, { type: 'chat/changesetsChanged', changesets: changesetsFor(chat) });
      const sc = fileEdit?.scenario ?? 'confirm';
      if (sc === 'confirm') editCall(chat, turnId, 'fe1', fileEdit.other);
      else if (sc === 'reconfirm') {
        // Run P0-10's sequence: the call is ready with confirmed not-needed (it starts), then the
        // running edit tool asks its permission: a second ready, without confirmed, with edits and options.
        editCall(chat, turnId, 'fe1', fileEdit.target, { confirmed: 'not-needed' });
        setTimeout(() => editCall(chat, turnId, 'fe1', fileEdit.target, { start: false }), 20);
      } else if (sc === 'ask-twice' || sc === 'ask-many') {
        c.asked = 1;
        editCall(chat, turnId, 'fe1', fileEdit.target);
      } else if (sc === 'auto') {
        editCall(chat, turnId, 'fe1', fileEdit.target, { confirmed: 'not-needed' });
        fileEdit.apply?.('edit');
        seen.edits.push({ toolCallId: 'fe1', how: 'auto' });
        completeEdit(chat, turnId, 'fe1', fileEdit.target);
        finishTurn(chat, turnId, 'I appended the line to README.md.');
      } else if (sc === 'shell') {
        shellCall(chat, turnId, 'fe1', 'Add-Content README.md "Edited by a co-team PoC agent session."', { confirmed: 'not-needed' });
        fileEdit.apply?.('shell');
        seen.edits.push({ toolCallId: 'fe1', how: 'shell' });
        action(chat, { type: 'chat/toolCallComplete', turnId, toolCallId: 'fe1', result: { success: true, pastTenseMessage: 'Ran Add-Content', content: [{ type: 'text', text: '' }] } });
        finishTurn(chat, turnId, 'I appended the line with Add-Content.');
      } else finishTurn(chat, turnId, 'I did not change anything.');
    };
    const onFileEditConfirmed = (chat, a) => {
      const c = chats.get(chat);
      const sc = fileEdit?.scenario ?? 'confirm';
      if (sc === 'ask-twice' || sc === 'ask-many') {
        // The same call asks again after every answer, up to the scenario's number of requests.
        if (a.approved && !c.applied) {
          c.applied = true;
          fileEdit.apply?.('edit');
          seen.edits.push({ toolCallId: a.toolCallId, how: 'confirmed' });
        }
        // A denial ends the call, as on a real host; an approval lets it ask again.
        if (a.approved && c.asked < (sc === 'ask-twice' ? 2 : 5)) {
          c.asked += 1;
          editCall(chat, c.turnId, 'fe1', fileEdit.target, { start: false });
          return;
        }
        if (a.approved) completeEdit(chat, c.turnId, a.toolCallId, fileEdit.target);
        else action(chat, { type: 'chat/toolCallComplete', turnId: c.turnId, toolCallId: a.toolCallId, result: { success: false, pastTenseMessage: 'Edit not allowed', content: [{ type: 'text', text: 'denied' }] } });
        finishTurn(chat, c.turnId, 'I tried to append the line to README.md.');
        return;
      }
      if ((fileEdit?.scenario ?? 'confirm') === 'reconfirm') {
        if (a.approved) {
          fileEdit.apply?.('edit');
          seen.edits.push({ toolCallId: a.toolCallId, how: 'reconfirmed' });
          completeEdit(chat, c.turnId, a.toolCallId, fileEdit.target);
        }
        finishTurn(chat, c.turnId, 'I appended the line to README.md.');
        return;
      }
      if (a.toolCallId === 'fe1') {
        shellCall(chat, c.turnId, 'fe2', 'Add-Content README.md "x"');
      } else if (a.toolCallId === 'fe2') {
        editCall(chat, c.turnId, 'fe3', fileEdit.target);
      } else if (a.toolCallId === 'fe3') {
        if (a.approved) {
          fileEdit.apply?.('edit');
          seen.edits.push({ toolCallId: 'fe3', how: 'confirmed' });
          completeEdit(chat, c.turnId, 'fe3', fileEdit.target);
        }
        editCall(chat, c.turnId, 'fe4', fileEdit.target);
      } else if (a.toolCallId === 'fe4') {
        finishTurn(chat, c.turnId, 'I appended the line to README.md.');
      }
    };

    const turnScript = (chat, turnId) => {
      if (turnPlay === 'file-edit') return fileEditScript(chat, turnId);
      const call = (id, command) => {
        action(chat, { type: 'chat/toolCallStart', turnId, toolCallId: id, toolName: 'powershell', displayName: 'Run in terminal' });
        action(chat, {
          type: 'chat/toolCallReady', turnId, toolCallId: id, invocationMessage: `Run ${command}`, toolInput: JSON.stringify({ command, description: 'selftest' }),
          options: [
            { id: 'allow-once', label: 'Allow once', kind: 'approve', group: 1 },
            { id: `allow-session-rules:${JSON.stringify([`Shell(${command})`])}`, label: 'Allow in this session', kind: 'approve', group: 1 },
            { id: 'deny', label: 'Deny', kind: 'deny', group: 2 },
          ],
        });
      };
      chats.get(chat).next = ['tc1', 'tc2', 'tc3'];
      chats.get(chat).turnId = turnId;
      call('tc1', '$PSVersionTable.PSVersion');
    };

    const onConfirmed = (chat, a) => {
      if (turnPlay === 'file-edit') return onFileEditConfirmed(chat, a);
      const c = chats.get(chat);
      if (a.toolCallId === 'tc1') {
        if (a.approved) {
          action(chat, { type: 'chat/toolCallComplete', turnId: c.turnId, toolCallId: 'tc1', result: { success: true, pastTenseMessage: 'Ran the command', content: [{ type: 'text', text: psTable }] } });
        }
        action(chat, { type: 'chat/toolCallStart', turnId: c.turnId, toolCallId: 'tc2', toolName: 'powershell', displayName: 'Run in terminal' });
        action(chat, { type: 'chat/toolCallReady', turnId: c.turnId, toolCallId: 'tc2', invocationMessage: 'Run Remove-Item', toolInput: JSON.stringify({ command: 'Remove-Item README.md' }), options: [{ id: 'allow-once', label: 'Allow once', kind: 'approve' }, { id: 'deny', label: 'Deny', kind: 'deny' }] });
      } else if (a.toolCallId === 'tc2') {
        action(chat, { type: 'chat/toolCallStart', turnId: c.turnId, toolCallId: 'tc3', toolName: 'powershell', displayName: 'Run in terminal' });
        action(chat, { type: 'chat/toolCallReady', turnId: c.turnId, toolCallId: 'tc3', invocationMessage: 'Run again', toolInput: '$PSVersionTable.PSVersion', options: [{ id: 'allow-once', label: 'Allow once', kind: 'approve' }, { id: 'deny', label: 'Deny', kind: 'deny' }] });
      } else if (a.toolCallId === 'tc3') {
        finishTurn(chat, c.turnId, 'It ran in Windows PowerShell.');
      }
      return undefined;
    };

    const approvalSchema = () => (vscodeApprovalKeys
      ? { autoApprove: { type: 'string', title: 'Approvals', enum: ['default', 'assisted', 'autoApprove'], enumLabels: ['Manual permissions', 'Assisted permissions', 'Allow all'], default: 'default' }, availableApprovalModes: { type: 'array', readOnly: true }, effectiveApprovalMode: { type: 'string', title: 'Effective Permissions', readOnly: true } }
      : { approvalMode: { type: 'string', title: 'Approval', enum: ['manual', 'assisted', 'allow-all'], default: 'manual' }, effectiveApprovalMode: { type: 'string', title: 'Effective', readOnly: true } });

    const handle = (msg) => {
      const reply = (result) => send({ jsonrpc: '2.0', id: msg.id, result });
      const error = (code, message) => send({ jsonrpc: '2.0', id: msg.id, error: { code, message } });
      const p = msg.params ?? {};
      switch (msg.method) {
        case 'initialize':
          return p.protocolVersions?.includes('1.1.0') ? reply({ protocolVersion: '1.1.0', serverSeq: seq, snapshots: [], serverInfo: { name: 'fake-host' } }) : error(-32005, 'unsupported');
        case 'subscribe':
          if (p.channel === 'ahp-root://') {
            // Provider ids as the 1.148.0 host lists them (run 20261129T145444Z-P0-4): copilotcli, claude, codex.
            return reply({ snapshot: { resource: 'ahp-root://', fromSeq: seq, state: { agents: agents(), config: { schema: { type: 'object', properties: { githubEnterpriseUri: { type: 'string' }, terminalAutoApproveEnabled: { type: 'boolean', default: true } } }, values: { githubEnterpriseUri: '', [MODEL_STATUS_KEY]: modelsReady ? 'ready' : 'pending' } } } } });
          }
          if (p.channel.startsWith('ahp-chat:') && p.channel.includes('/changeset/')) {
            // A changeset of the file-edit play: the target, once the fake has changed it.
            seen.changesetSubscribes.push(p.channel);
            const files = fileEdit && seen.edits.length ? [{ id: pathToFileURL(fileEdit.target).href, edit: { before: { uri: pathToFileURL(fileEdit.target).href, content: { uri: 'ahp-content:/b' } }, after: { uri: pathToFileURL(fileEdit.target).href, content: { uri: 'ahp-content:/a' } }, diff: { added: 1, removed: 0 } } }] : [];
            return reply({ snapshot: { resource: p.channel, fromSeq: seq, state: { status: 'ready', files } } });
          }
          if (p.channel.startsWith('ahp-chat:')) return reply({ snapshot: { resource: p.channel, fromSeq: seq, state: { resource: p.channel, title: 'Chat', status: 1, modifiedAt: new Date().toISOString(), turns: [] } } });
          if (!sessions.has(p.channel)) {
            seen.subscribeRejected.push(p.channel);
            return error(-32001, `No agent for session: ${p.channel}`);
          }
          {
            const s = sessions.get(p.channel);
            chats.set(s.chatUri, {});
            reply({ snapshot: { resource: p.channel, fromSeq: seq, state: {
              provider: COPILOT_PROVIDER, title: '', status: 1, lifecycle: s.lifecycle, activeClients: s.activeClient ? [s.activeClient] : [], chats: [{ resource: s.chatUri, title: '', status: 1, modifiedAt: s.created, origin: { kind: 'user' } }], defaultChat: s.chatUri,
              config: { schema: { type: 'object', properties: approvalSchema() }, values: { effectiveApprovalMode: approvalMode } },
              customizations: [{ type: 'directory', id: 'file:///C:/Users/selftest/.copilot/hooks', uri: 'file:///C:/Users/selftest/.copilot/hooks', name: '~/.copilot', enabled: true, contents: 'hook', writable: true, load: { kind: 'loaded' } }, { type: 'mcpServer', id: `mcp-top-level:${COPILOT_PROVIDER}:${idOf(p.channel)}:github-mcp-server`, uri: `mcp-top-level:${COPILOT_PROVIDER}:${idOf(p.channel)}:github-mcp-server`, name: 'github-mcp-server', state: { kind: 'stopped' }, _meta: { 'agentHost.mcpServerSource': 'builtin', 'vscode.mcpServerControllingSetting': 'chat.agentHost.githubMcpServer.enabled' } }],
              serverTools: ['list_sessions', 'create_session', 'send_message'].map((name) => ({ name, description: 'fake' })),
            } } });
            setTimeout(() => action(p.channel, { type: 'session/metaChanged', _meta: { 'vscode.external': false } }), 5);
            if (creationFails) {
              setTimeout(() => {
                s.lifecycle = 'failed';
                action(p.channel, { type: 'session/creationFailed', error: creationFails });
              }, 20);
            } else if (readyOn === 'soon' && s.lifecycle === 'creating') setTimeout(() => makeReady(p.channel), 20);
            return undefined;
          }
        case 'authenticate':
          if (p.token === githubToken && p.resource === 'https://api.github.com') {
            authed = true;
            seen.authenticated = true;
            reply({});
            if (!modelsReady) {
              setTimeout(() => {
                modelsReady = true;
                action('ahp-root://', { type: 'root/configChanged', config: { [MODEL_STATUS_KEY]: 'ready' } });
                action('ahp-root://', { type: 'root/agentsChanged', agents: agents() });
              }, modelsAfterAuthMs);
            }
            return undefined;
          }
          return error(-32007, 'Invalid token');
        case 'resolveSessionConfig':
          if (p.provider !== COPILOT_PROVIDER) return error(-32602, `unknown provider ${p.provider}`);
          return reply({
            schema: { type: 'object', properties: { isolation: { type: 'string', title: 'Isolation', enum: ['folder', 'worktree'] }, ...approvalSchema() } },
            values: vscodeApprovalKeys
              ? { isolation: p.config?.isolation ?? 'worktree', autoApprove: 'default', availableApprovalModes: ['default', 'assisted', 'autoApprove'], effectiveApprovalMode: approvalMode }
              : { isolation: p.config?.isolation ?? 'folder', approvalMode: 'manual', effectiveApprovalMode: approvalMode },
          });
        case 'createSession': {
          const answer = () => {
            if (!authed) return error(-32007, 'auth required');
            if (p.provider !== COPILOT_PROVIDER) return error(-32002, `No agent for provider ${p.provider}`);
            if (createSessionError) {
              seen.createRejected.push(p.channel);
              return error(createSessionError.code, createSessionError.message);
            }
            if (schemeOf(p.channel) !== acceptedSessionScheme) {
              seen.createRejected.push(p.channel);
              return error(-32001, `No agent for session: ${p.channel}`);
            }
            if ([...sessions.keys()].some((k) => idOf(k) === idOf(p.channel))) return error(-32003, 'Session already exists');
            // The chat's URI is the host's own, as on 1.148.0 (not derived from the session id).
            const chatUri = `ahp-chat:/${randomUUID()}`;
            sessions.set(p.channel, { created: new Date().toISOString(), lifecycle: readyOn === 'snapshot' ? 'ready' : 'creating', turns: 0, chatUri, activeClient: p.activeClient ?? null });
            chatSession.set(chatUri, p.channel);
            seen.created.push({ channel: p.channel, config: p.config, activeClient: p.activeClient?.clientId, progressToken: Boolean(p.progressToken) });
            if (foreignSessionOnCreate) sessions.set(`${COPILOT_PROVIDER}:/${randomUUID()}`, { created: new Date().toISOString(), lifecycle: 'ready', turns: 1, chatUri: null, foreign: true });
            return reply(null);
          };
          if (createDelayMs) setTimeout(answer, createDelayMs);
          else answer();
          return undefined;
        }
        case 'listSessions': {
          const items = [...sessions.entries()].filter(([, s]) => isListed(s)).map(([resource, s]) => ({ resource, provider: COPILOT_PROVIDER, title: '', status: 1, createdAt: s.created, modifiedAt: s.created }));
          seen.listed.push(items.length);
          return reply({ items });
        }
        case 'disposeSession':
          seen.disposed.push(p.channel);
          sessions.delete(p.channel);
          return reply(null);
        case 'resourceRead':
          return error(-32008, 'not found');
        default:
          return error(-32601, `no method ${msg.method}`);
      }
    };

    const onFrame = (f) => {
      if (f.opcode === OPCODE.close) {
        socket.write(encodeFrame(OPCODE.close, f.payload.subarray(0, 2), { mask: false }));
        socket.end();
        return;
      }
      if (f.opcode === OPCODE.ping) {
        socket.write(encodeFrame(OPCODE.pong, f.payload, { mask: false }));
        return;
      }
      if (f.opcode !== OPCODE.text) return;
      const msg = JSON.parse(f.payload.toString('utf8'));
      if (msg.id !== undefined && !msg.method) {
        // The client's answer to one of our ping requests.
        seen.pings.push({ id: msg.id, hasResult: 'result' in msg, result: msg.result, error: msg.error ?? null });
      } else if (msg.id !== undefined && msg.method) {
        handle(msg);
      } else if (msg.method === 'dispatchAction') {
        const { channel, clientSeq, action: a } = msg.params;
        action(channel, a, { clientId: 'coteam-poc-selftest', clientSeq });
        if (a.type === 'chat/turnStarted') {
          seen.turnsStarted.push(a.turnId);
          const sUri = chatSession.get(channel);
          const s = sUri ? sessions.get(sUri) : null;
          if (s) {
            s.turns += 1;
            // Materialised by its first turn: session/ready, as the 1.148.0 bundle reads.
            if (readyOn === 'first-turn' && !creationFails) setTimeout(() => makeReady(sUri), 5);
          }
          if (!stallTurn) setTimeout(() => turnScript(channel, a.turnId), 10);
        }
        if (a.type === 'chat/turnCancelled') seen.turnsCancelled.push(a.turnId);
        if (a.type === 'chat/toolCallConfirmed') {
          seen.confirmations.push({ toolCallId: a.toolCallId, approved: a.approved, confirmed: a.confirmed ?? null, reason: a.reason ?? null, selectedOptionId: a.selectedOptionId ?? null, hasReasonMessage: Boolean(a.reasonMessage) });
          setTimeout(() => onConfirmed(channel, a), 10);
        }
      }
    };

    socket.on('error', () => {});
    socket.on('close', () => clearInterval(pingTimer));
    socket.on('data', (chunk) => {
      if (parser) {
        for (const f of parser.push(chunk)) onFrame(f);
        return;
      }
      head = Buffer.concat([head, chunk]);
      const end = head.indexOf('\r\n\r\n');
      if (end === -1) return;
      const lines = head.subarray(0, end).toString('latin1').split('\r\n');
      const target = /^GET (\S+) HTTP\/1\.1$/.exec(lines[0])?.[1] ?? '';
      const tkn = new URL(target, 'ws://x').searchParams.get('tkn');
      const key = lines.map((l) => /^sec-websocket-key:\s*(.+)$/i.exec(l)?.[1]).find(Boolean);
      seen.connections += 1;
      if (tkn !== tokenNow() || !key) {
        seen.refused += 1;
        socket.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n');
        return;
      }
      socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${acceptFor(key.trim())}\r\n\r\n`);
      parser = new FrameParser({ expectMasked: true });
      if (pingEveryMs) {
        // As the 1.148.0 host: {"id":<n>,"method":"ping","params":{"channel":"ahp-root://"}}.
        pingTimer = setInterval(() => {
          seen.pingsSent += 1;
          send({ jsonrpc: '2.0', id: ++pingId, method: 'ping', params: { channel: 'ahp-root://' } });
        }, pingEveryMs);
        pingTimer.unref?.();
      }
      const rest = head.subarray(end + 4);
      if (rest.length) for (const f of parser.push(rest)) onFrame(f);
    });
  });
  return { server, seen, sessions };
}

export const listen = (server, where) => new Promise((resolve, reject) => {
  server.once('error', reject);
  if (where.pipe) server.listen(where.pipe, () => resolve({ type: 'socket', path: where.pipe }));
  else server.listen(0, '127.0.0.1', () => resolve({ type: 'tcp', host: '127.0.0.1', port: server.address().port }));
});
