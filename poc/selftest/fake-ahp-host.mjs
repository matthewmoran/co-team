// A fake AHP host for the self-test (poc/selftest.mjs) and its child runs
// (poc/selftest/cleanup-child.mjs): WebSocket upgrade with ?tkn=, JSON-RPC, and one scripted turn.
// Not an agent host; it speaks just enough of AHP 1.1.0 for C1 steps 5 to 7, C2, C3 and C4.
//
// Session addresses, modelled on what the 1.148.0 host did (run 20261129T171145Z-P0-6): a
// `subscribe` to a session that does not exist is rejected with -32001 "No agent for session:
// <uri>". Whether the real host's createSession rejects a wrong address form the same way is not
// known (that run's createSession got no answer); the fake assumes it does, and accepts only the
// scheme `acceptedSessionScheme` (default: the provider id, `copilotcli`).
import net from 'node:net';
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
 * root/configChanged; null lists models from the start).
 */
export function startFakeHost({ connectionToken, githubToken, approvalMode = 'manual', psTable = '', afterAuthMeta = null, acceptedSessionScheme = COPILOT_PROVIDER, createSessionError = null, createDelayMs = 0, vscodeApprovalKeys = false, modelsAfterAuthMs = null }) {
  const seen = { confirmations: [], authenticated: false, created: [], createRejected: [], subscribeRejected: [], disposed: [], connections: 0, refused: 0 };
  const sessions = new Map();
  let seq = 0;
  let modelsReady = modelsAfterAuthMs == null;
  const tokenNow = () => (typeof connectionToken === 'function' ? connectionToken() : connectionToken);
  const server = net.createServer((socket) => {
    let head = Buffer.alloc(0);
    let parser = null;
    const send = (obj) => socket.writable && socket.write(encodeFrame(OPCODE.text, JSON.stringify(obj), { mask: false }));
    const action = (channel, a, origin) => send({ jsonrpc: '2.0', method: 'action', params: { channel, serverSeq: ++seq, action: a, origin } });
    const chats = new Map();
    let authed = false;
    const models = () => (modelsReady ? [{ id: 'fake-model-1', provider: COPILOT_PROVIDER, name: 'Fake', policyState: 'enabled' }] : []);
    const copilotAgent = () => ({ provider: COPILOT_PROVIDER, displayName: 'Fake Copilot', description: '', models: models(), protectedResources: [{ resource: 'https://api.github.com', scopes_supported: ['read:user'], required: true }, { resource: 'https://api.github.com/repos', scopes_supported: ['repo'], required: false }], ...(authed && afterAuthMeta ? { _meta: afterAuthMeta } : {}) });
    const agents = () => [{ provider: 'claude', displayName: 'Fake Claude', description: '', models: [], protectedResources: [{ resource: 'https://api.github.com', scopes_supported: ['read:user', 'user:email'], required: false }] }, copilotAgent()];

    const turnScript = (chat, turnId) => {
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
        action(chat, { type: 'chat/responsePart', turnId: c.turnId, part: { kind: 'markdown', id: 'p1', content: 'It ran in Windows PowerShell.' } });
        action(chat, { type: 'chat/usage', turnId: c.turnId, usage: { inputTokens: 120, outputTokens: 30, model: 'fake-model-1', cacheReadTokens: 0 } });
        action(chat, { type: 'chat/turnComplete', turnId: c.turnId, duration: 42 });
      }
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
          if (p.channel.startsWith('ahp-chat:')) return reply({ snapshot: { resource: p.channel, fromSeq: seq, state: { resource: p.channel, title: 'Chat', status: 1, modifiedAt: new Date().toISOString(), turns: [] } } });
          if (!sessions.has(p.channel)) {
            seen.subscribeRejected.push(p.channel);
            return error(-32001, `No agent for session: ${p.channel}`);
          }
          {
            const chatUri = `ahp-chat:/${idOf(p.channel)}`;
            chats.set(chatUri, {});
            reply({ snapshot: { resource: p.channel, fromSeq: seq, state: { provider: COPILOT_PROVIDER, title: '', status: 1, lifecycle: 'creating', activeClients: [], chats: [{ resource: chatUri, title: 'Chat', status: 1, modifiedAt: new Date().toISOString() }], defaultChat: chatUri, config: { schema: { type: 'object', properties: approvalSchema() }, values: { effectiveApprovalMode: approvalMode } } } } });
            setTimeout(() => action(p.channel, { type: 'session/ready' }), 20);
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
            sessions.set(p.channel, { created: new Date().toISOString() });
            seen.created.push({ channel: p.channel, config: p.config, activeClient: p.activeClient?.clientId, progressToken: Boolean(p.progressToken) });
            return reply(null);
          };
          if (createDelayMs) setTimeout(answer, createDelayMs);
          else answer();
          return undefined;
        }
        case 'listSessions':
          return reply({ items: [...sessions.entries()].map(([resource, s]) => ({ resource, provider: COPILOT_PROVIDER, title: '', status: 1, createdAt: s.created, modifiedAt: s.created })) });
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
      if (msg.id !== undefined && msg.method) {
        handle(msg);
      } else if (msg.method === 'dispatchAction') {
        const { channel, clientSeq, action: a } = msg.params;
        action(channel, a, { clientId: 'coteam-poc-selftest', clientSeq });
        if (a.type === 'chat/turnStarted') setTimeout(() => turnScript(channel, a.turnId), 10);
        if (a.type === 'chat/toolCallConfirmed') {
          seen.confirmations.push({ toolCallId: a.toolCallId, approved: a.approved, confirmed: a.confirmed ?? null, reason: a.reason ?? null, selectedOptionId: a.selectedOptionId ?? null, hasReasonMessage: Boolean(a.reasonMessage) });
          setTimeout(() => onConfirmed(channel, a), 10);
        }
      }
    };

    socket.on('error', () => {});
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
