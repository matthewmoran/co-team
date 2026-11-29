#!/usr/bin/env node
// Self-test of the PoC tooling that needs no VS Code, no agent host and no account:
//
//   1  node --check on every script under poc/ (node_modules and evidence excluded)
//   2  units: HOST_CLI flag check against the recorded 1.142 help and the staged 1.148.0 help
//      (help text only), including refusal when a flag is removed, a flag's description no longer
//      says what we rely on, or the Usage line names another binary; the staged evidence files'
//      names and first lines; command building (idle timeout, CLI data folder, staged copies
//      refused); the C1 step-4 endpoint assessment; help text made safe for evidence; prompt and
//      terms detection, the C4 policy, PowerShell detection
//   3  token bridge over a real named pipe between lib/token-bridge-listener.mjs and the bridge's
//      own client code (token-bridge/protocol.js) with a fake token: a wrong pairing code, a bad
//      proof, a pipe squatter that does not know the code, a scope outside ALLOWED_SCOPES, the
//      good path, and reuse of a used code
//   4  C1 steps 5 to 7, C2, C3 and C4 against a fake AHP host over TCP (the package's own
//      WebSocketTransport) and over a named pipe (lib/ws-pipe.mjs); wrong connection token
//      refused; invalid GitHub token reported; traffic written redacted
//   5  --dry-run and --plan of p0-step6.mjs and p0-step8.mjs, and step 6 without
//      --owner-present, each with child_process, net and WebSocket blocked in the child (with a
//      positive control showing the block works)
//   5b C1 steps 2 to 4 and the stop with a stand-in host process (plain Node reading the same
//      flags; not an agent host): terms detected and not answered, registry entry matched by
//      token, stop by PID, token file deleted
//   6  a byte scan proving the fake tokens appear in no file under poc/ (UTF-8 and UTF-16LE)
//
//   node poc/selftest.mjs
//
// Writes only poc/evidence/.raw/selftest-<stamp>/ (traffic of the fake host runs), removed at the
// end after the scan. Exit code 0 when every test passes.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { helpTextForEvidence, registerSecret, scanTree } from './lib/evidence.mjs';
import { COPILOT_PROVIDER, authenticate, connectAndInitialize, openTransport, pickProtectedResource, subscribeRoot, trafficRecorder } from './lib/client.mjs';
import {
  HOST_CLI, HOST_DIR_KEYS, assessEndpoint, buildHostCommand, checkHostFlags, detectPrompt, detectUnacceptedPrompt, filesContaining, findEndpointEntry, flagNamesOf,
  hostPaths, inspectStagedUpdate, isStagedCopy, parseHelpFlagText, prepareHostDirs, readSupervisorLog, stagedUpdate, startHost, stopHost, supervisorLogPath, termsText,
  waitForReady, writeConnectionToken,
} from './lib/host.mjs';
import { EVIDENCE_DIR, HOME, POC_DIR } from './lib/paths.mjs';
import { newestRecordedHostHelp, recordedStagedHostHelp, scrubForEvidence } from './lib/runner.mjs';
import {
  TurnBudget, chooseIsolation, createConfigFrom, createSessionAndWait, defaultChatOf, detectPowerShell, disposeSession, effectiveApprovalMode,
  extractShellCommand, makeC4Policy, pickOnceApproveOption, resolveConfig, runTurn, sessionUriFor, turnIdFor,
} from './lib/session.mjs';
import { startTokenBridgeListener } from './lib/token-bridge-listener.mjs';
import { FrameParser, OPCODE, acceptFor, encodeFrame } from './lib/ws-pipe.mjs';
import bridgeProtocol from './token-bridge/protocol.js';

const { LineChannel, PROTOCOL, makePairingCode, parsePairingCode, pipePathFor, proof, randomChallenge, sendTokenOverPipe } = bridgeProtocol;

const b62 = (n) => {
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  return [...randomBytes(n)].map((b) => abc[b % 62]).join('');
};
// Fake secrets for this run only. Neither may appear in any file under poc/ afterwards.
const FAKE_GITHUB_TOKEN = `gho_${b62(36)}`;
const FAKE_CONNECTION_TOKEN = randomBytes(32).toString('base64url');
registerSecret(FAKE_CONNECTION_TOKEN);
const STAMP = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
const RAW_DIR = path.join(EVIDENCE_DIR, '.raw', `selftest-${STAMP}`);

const results = [];
async function test(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`  pass  ${name} (${Date.now() - t0} ms)`);
  } catch (e) {
    results.push({ name, ok: false, error: String(e?.message ?? e) });
    console.log(`  FAIL  ${name}: ${String(e?.message ?? e).split('\n')[0]}`);
  }
}

// ---------------------------------------------------------------- 1 node --check

function scripts(dir) {
  const out = [];
  for (const d of readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', 'evidence', '.git'].includes(d.name)) continue;
    const full = path.join(dir, d.name);
    if (d.isDirectory()) out.push(...scripts(full));
    else if (/\.(mjs|cjs|js)$/.test(d.name)) out.push(full);
  }
  return out;
}

// ---------------------------------------------------------------- 4 fake AHP host

/** A fake agent host: WebSocket upgrade with ?tkn=, JSON-RPC, and one scripted turn. */
function startFakeHost({ connectionToken, githubToken, approvalMode = 'manual', psTable }) {
  const seen = { confirmations: [], authenticated: false, created: [], disposed: [], connections: 0, refused: 0 };
  let seq = 0;
  const server = net.createServer((socket) => {
    let head = Buffer.alloc(0);
    let parser = null;
    const send = (obj) => socket.writable && socket.write(encodeFrame(OPCODE.text, JSON.stringify(obj), { mask: false }));
    const action = (channel, a, origin) => send({ jsonrpc: '2.0', method: 'action', params: { channel, serverSeq: ++seq, action: a, origin } });
    const chats = new Map();
    let authed = false;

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
            return reply({ snapshot: { resource: 'ahp-root://', fromSeq: seq, state: { agents: [{ provider: 'claude', displayName: 'Fake Claude', description: '', models: [], protectedResources: [{ resource: 'https://api.github.com', scopes_supported: ['read:user', 'user:email'], required: false }] }, { provider: COPILOT_PROVIDER, displayName: 'Fake Copilot', description: '', models: [{ id: 'fake-model-1', provider: COPILOT_PROVIDER, name: 'Fake' }], protectedResources: [{ resource: 'https://api.github.com', scopes_supported: ['read:user'], required: true }, { resource: 'https://api.github.com/repos', scopes_supported: ['repo'], required: false }] }] } } });
          }
          if (p.channel.startsWith('ahp-session:')) {
            const chatUri = `ahp-chat:/${p.channel.slice('ahp-session:/'.length)}`;
            chats.set(chatUri, {});
            reply({ snapshot: { resource: p.channel, fromSeq: seq, state: { provider: COPILOT_PROVIDER, title: '', status: 1, lifecycle: 'creating', activeClients: [], chats: [{ resource: chatUri, title: 'Chat', status: 1, modifiedAt: new Date().toISOString() }], defaultChat: chatUri, config: { schema: { type: 'object', properties: {} }, values: { effectiveApprovalMode: approvalMode } } } } });
            setTimeout(() => action(p.channel, { type: 'session/ready' }), 20);
            return undefined;
          }
          if (p.channel.startsWith('ahp-chat:')) return reply({ snapshot: { resource: p.channel, fromSeq: seq, state: { resource: p.channel, title: 'Chat', status: 1, modifiedAt: new Date().toISOString(), turns: [] } } });
          return error(-32008, 'not found');
        case 'authenticate':
          if (p.token === githubToken && p.resource === 'https://api.github.com') {
            authed = true;
            seen.authenticated = true;
            return reply({});
          }
          return error(-32007, 'Invalid token');
        case 'resolveSessionConfig':
          if (p.provider !== COPILOT_PROVIDER) return error(-32602, `unknown provider ${p.provider}`);
          return reply({
            schema: { type: 'object', properties: { isolation: { type: 'string', title: 'Isolation', enum: ['folder', 'worktree'] }, approvalMode: { type: 'string', title: 'Approval', enum: ['manual', 'assisted', 'allow-all'], default: 'manual' }, effectiveApprovalMode: { type: 'string', title: 'Effective', readOnly: true } } },
            values: { isolation: p.config?.isolation ?? 'folder', approvalMode: 'manual', effectiveApprovalMode: approvalMode },
          });
        case 'createSession':
          if (!authed) return error(-32007, 'auth required');
          if (p.provider !== COPILOT_PROVIDER) return error(-32602, `unknown provider ${p.provider}`);
          seen.created.push({ channel: p.channel, config: p.config, activeClient: p.activeClient?.clientId, progressToken: Boolean(p.progressToken) });
          return reply(null);
        case 'disposeSession':
          seen.disposed.push(p.channel);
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
      if (tkn !== connectionToken || !key) {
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
  return { server, seen };
}

const listen = (server, where) => new Promise((resolve, reject) => {
  server.once('error', reject);
  if (where.pipe) server.listen(where.pipe, () => resolve({ type: 'socket', path: where.pipe }));
  else server.listen(0, '127.0.0.1', () => resolve({ type: 'tcp', host: '127.0.0.1', port: server.address().port }));
});

const PS51 = '\r\nMajor  Minor  Build  Revision\r\n-----  -----  -----  --------\r\n5      1      26100  7462\r\n\r\n';
const PS7 = '\nMajor  Minor  Patch  PreReleaseLabel BuildLabel\n-----  -----  -----  --------------- ----------\n7      4      6\n';

/** C1 5 to 7, C2, C3, C4 against the fake host at endpoint; returns what the checks need. */
async function fullFlow(endpoint, label) {
  const recorder = trafficRecorder(path.join(RAW_DIR, `traffic-${label}.jsonl`));
  const { client, init, transportKind } = await connectAndInitialize({ endpoint, connectionToken: FAKE_CONNECTION_TOKEN, clientId: 'coteam-poc-selftest', onFrame: recorder.onFrame });
  try {
    assert.equal(init.protocolVersion, '1.1.0');
    const { root } = await subscribeRoot(client);
    const pr = pickProtectedResource(root);
    assert.equal(pr.provider, 'copilotcli', 'the default provider is the 1.148.0 id');
    assert.equal(pr.resource, 'https://api.github.com');
    assert.deepEqual(pr.scopes, ['read:user'], 'the required resource of copilotcli, not another provider\'s');
    const bad = await authenticate(client, { resource: pr.resource, tokenProvider: async () => ({ token: 'not-a-real-token' }) });
    assert.equal(bad.ok, false);
    assert.equal(bad.error.code, -32007);
    // The token reaches authenticate through the bridge, as in p0-step8.
    const listener = await startTokenBridgeListener({ scopes: pr.scopes, timeoutMs: 10_000 });
    const sent = await sendTokenOverPipe({ pairingCode: listener.pairingCode, getToken: async () => ({ token: FAKE_GITHUB_TOKEN, scopes: pr.scopes }) });
    assert.equal(sent.sent, true);
    let delivered = await listener.token;
    const good = await authenticate(client, { resource: pr.resource, tokenProvider: async () => delivered });
    delivered = null;
    assert.equal(good.ok, true, JSON.stringify(good.error));

    const wd = pathToFileURL(path.join(POC_DIR, 'demo')).href;
    const first = await resolveConfig(client, { workingDirectory: wd });
    const iso = chooseIsolation(first.schema);
    assert.deepEqual(iso, { key: 'isolation', value: 'folder' });
    const config = createConfigFrom(first.values, first.schema, { [iso.key]: iso.value });
    assert.equal('effectiveApprovalMode' in config, false, 'read-only key dropped from createSession config');
    assert.equal('approvalMode' in config, false, 'approval mode left at the host default');
    const uri = sessionUriFor(`selftest-${label}`, 1);
    const created = await createSessionAndWait(client, { uri, workingDirectories: [wd], config, activeClient: { clientId: 'coteam-poc-selftest', displayName: 'co-team PoC', tools: [] }, progressToken: 'p1', readyTimeoutMs: 5000 });
    assert.equal(created.ok, true, JSON.stringify(created.createError ?? created.lifecycle));
    assert.equal(effectiveApprovalMode(created.tracker.state, first.values).value, 'manual');
    const chatUri = await defaultChatOf(created.tracker, { timeoutMs: 2000 });
    assert.ok(chatUri);
    const policy = makeC4Policy({ shellAllowlist: ['$PSVersionTable.PSVersion'], maxApprovalsPerCommand: 1 });
    const budget = new TurnBudget(1);
    const turn = await runTurn(client, { chatUri, turnId: turnIdFor(`selftest-${label}`, 1), text: 'run it', policy, budget, timeoutMs: 10_000 });
    assert.throws(() => budget.take(), /budget/);
    const disposed = await disposeSession(client, uri);
    assert.equal(disposed.ok, true);
    return { turn, transportKind, recorder };
  } finally {
    recorder.close();
    await client.shutdown();
  }
}

// ---------------------------------------------------------------- 5 dry runs in a sandboxed child

const NO_SPAWN = `data:text/javascript,${encodeURIComponent([
  "import cp from 'node:child_process';",
  "import net from 'node:net';",
  "import { syncBuiltinESMExports } from 'node:module';",
  "const block = (n) => () => { throw new Error('selftest: ' + n + ' attempted in a dry run'); };",
  "for (const k of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) cp[k] = block('child_process.' + k);",
  "for (const k of ['connect', 'createConnection', 'createServer']) net[k] = block('net.' + k);",
  "globalThis.WebSocket = class { constructor() { throw new Error('selftest: WebSocket attempted in a dry run'); } };",
  'syncBuiltinESMExports();',
].join('\n'))}`;

const runSandboxed = (script, args) => spawnSync(process.execPath, ['--import', NO_SPAWN, path.join(POC_DIR, 'preflight', script), ...args], {
  encoding: 'utf8', windowsHide: true, timeout: 60_000, env: { ...process.env, TERM_PROGRAM: '' },
});

const countRunDirs = () => (existsSync(path.join(EVIDENCE_DIR, 'preflight')) ? readdirSync(path.join(EVIDENCE_DIR, 'preflight')).length : 0);

// ---------------------------------------------------------------- 6 byte scan

function scanForBytes(root, needles) {
  const patterns = needles.flatMap((n) => [Buffer.from(n, 'utf8'), Buffer.from(n, 'utf16le')]);
  const hits = [];
  let files = 0;
  const walk = (dir) => {
    for (const d of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, d.name);
      if (d.isDirectory()) walk(full);
      else if (d.isFile()) {
        files += 1;
        if (statSync(full).size > 64 * 1024 * 1024) continue;
        const buf = readFileSync(full);
        if (patterns.some((p) => buf.includes(p))) hits.push(path.relative(root, full));
      }
    }
  };
  walk(root);
  return { files, hits };
}

// ---------------------------------------------------------------- run

async function main() {
  console.log(`co-team PoC self-test (${STAMP}); no VS Code, no agent host, no account\n`);
  mkdirSync(RAW_DIR, { recursive: true });

  console.log('1 node --check');
  await test('node --check on every script under poc/', () => {
    const files = scripts(POC_DIR);
    assert.ok(files.length >= 15, `only ${files.length} scripts found`);
    const failed = files.filter((f) => spawnSync(process.execPath, ['--check', f], { encoding: 'utf8', windowsHide: true }).status !== 0);
    assert.deepEqual(failed.map((f) => path.relative(POC_DIR, f)), []);
  });

  console.log('2 units');
  await test('HOST_CLI flags present in the recorded 1.142 help; refusal when a flag, its description or the Usage binary changes', () => {
    const rec = newestRecordedHostHelp({ version: '1.142.0' });
    assert.ok(rec, 'a recorded code-agent-host-help.txt of 1.142.0 exists');
    assert.ok(/# VS Code 1\.142\.0/.test(rec.text), `1.142.0 help is ${rec.runId}`);
    const ok = checkHostFlags(rec.text);
    assert.equal(ok.ok, true, JSON.stringify({ missing: ok.missingRequired, changed: ok.meaningChanged }));
    assert.deepEqual(ok.meaningChangedOptional, []);
    const noNewInstance = rec.text.split(/\r?\n/).filter((l) => !/^\s+--new-instance\b/.test(l)).join('\n');
    const missing = checkHostFlags(noNewInstance);
    assert.equal(missing.ok, false);
    assert.deepEqual(missing.missingRequired, ['--new-instance']);
    assert.equal(checkHostFlags(rec.text.replace('Usage: code-tunnel.exe', 'Usage: code.exe')).ok, false);
    // The flag still exists but now means something else: refused.
    const detaching = checkHostFlags(rec.text.replace('in the foreground instead of detaching it', 'detached, logging to a file'));
    assert.equal(detaching.ok, false);
    assert.deepEqual(detaching.meaningChanged, ['--foreground']);
    const reuse = checkHostFlags(rec.text.replace('never kills or removes any existing registry entry', 'may replace an existing registry entry'));
    assert.deepEqual(reuse.meaningChanged, ['--new-instance']);
    assert.ok(/default: 0/.test(parseHelpFlagText(rec.text)['--port']), 'multi-line descriptions are joined');
  });
  await test('staged 1.148.0 help (help text only): every HOST_CLI flag present and described as expected; Usage names the staged file, which the live gate refuses', () => {
    const staged = recordedStagedHostHelp();
    assert.ok(staged, 'evidence/preflight/staged-*-not-installed-help-only/ exists');
    assert.equal(staged.version, '1.148.0');
    const c = checkHostFlags(staged.text);
    assert.deepEqual(c.missingRequired, []);
    assert.deepEqual(c.missingOptional, []);
    assert.deepEqual(c.meaningChanged, []);
    assert.deepEqual(c.meaningChangedOptional, []);
    assert.equal(c.usageBinary, 'new_code-tunnel.exe');
    assert.equal(c.ok, false, 'a staged copy never passes the Usage check');
    assert.equal(checkHostFlags(staged.text.replace('Usage: new_code-tunnel.exe', 'Usage: code-tunnel.exe')).ok, true, 'the same text under the installed name passes');
    for (const f of HOST_CLI.never) assert.ok(c.present.includes(f), `${f} still exists (and is never passed)`);
    assert.ok(!/pipe|socket/i.test(staged.text), 'no named-pipe or socket option in agent host --help');
  });
  await test('installed 1.148 help (recorded by p0.mjs step 4): every HOST_CLI flag present and described as expected, Usage names code-tunnel.exe; same text as the staged capture apart from the Usage name', () => {
    const rec = newestRecordedHostHelp({ version: '1.148.0' });
    assert.ok(rec, 'a code-agent-host-help.txt recorded on 1.148.0 exists');
    const c = checkHostFlags(rec.text);
    assert.equal(c.ok, true, JSON.stringify({ missing: c.missingRequired, changed: c.meaningChanged, usage: c.usageBinary }));
    assert.deepEqual([c.missingOptional, c.meaningChangedOptional], [[], []]);
    assert.equal(c.usageBinary, HOST_CLI.tunnelExe);
    const body = (t) => t.split(/\r?\n/).filter((l) => l && !/^(#|\$)/.test(l)).map((l) => l.replace(/^Usage: (new_)?code-tunnel\.exe/, 'Usage: <exe>'));
    assert.deepEqual(body(rec.text), body(recordedStagedHostHelp().text), 'installed and staged help differ beyond the Usage name');
  });
  await test('staged-update detection: copies identical to the installed files are leftovers; updating_version, new_Code.exe or a copy of another build is pending', () => {
    const root = path.join(RAW_DIR, 'fake-install');
    const bin = path.join(root, 'bin');
    mkdirSync(bin, { recursive: true });
    const cmd = (folder) => `@echo off\r\n"%~dp0..\\Code.exe" "%~dp0..\\${folder}\\resources\\app\\out\\cli.js" %*\r\n`;
    writeFileSync(path.join(bin, 'code.cmd'), cmd('661626d0e7'));
    writeFileSync(path.join(bin, 'code'), 'sh launcher');
    writeFileSync(path.join(bin, 'code-tunnel.exe'), 'tunnel build A');
    assert.equal(inspectStagedUpdate(root).pending, false, 'nothing staged');
    writeFileSync(path.join(bin, 'new_code.cmd'), cmd('661626d0e7'));
    writeFileSync(path.join(bin, 'new_code'), 'sh launcher');
    writeFileSync(path.join(bin, 'new_code-tunnel.exe'), 'tunnel build A');
    const left = inspectStagedUpdate(root);
    assert.equal(left.pending, false);
    assert.deepEqual(left.leftovers.map((f) => path.basename(f)), ['new_code.cmd', 'new_code', 'new_code-tunnel.exe']);
    assert.equal(stagedUpdate(root), null);
    writeFileSync(path.join(bin, 'new_code-tunnel.exe'), 'tunnel build B');
    assert.equal(inspectStagedUpdate(root).pending, true, 'a tunnel binary of another build');
    writeFileSync(path.join(bin, 'new_code-tunnel.exe'), 'tunnel build A');
    writeFileSync(path.join(bin, 'new_code.cmd'), cmd('8a14f0cc00'));
    const other = inspectStagedUpdate(root);
    assert.equal(other.pending, true, 'new_code.cmd runs another version folder');
    assert.equal(other.stagedLauncherFolder, '8a14f0cc00');
    writeFileSync(path.join(bin, 'new_code.cmd'), cmd('661626d0e7'));
    writeFileSync(path.join(root, 'updating_version'), '661626d0e72f97806550790a98fb87116c9db825');
    assert.equal(inspectStagedUpdate(root).pending, true, 'updating_version');
    rmSync(path.join(root, 'updating_version'));
    writeFileSync(path.join(root, 'new_Code.exe'), 'x');
    assert.deepEqual(stagedUpdate(root).stagedFiles, ['new_Code.exe']);
    rmSync(root, { recursive: true, force: true });
  });
  await test('supervisor log (1.148.0 shape): path from the first output line, this run\'s lines only, the server\'s license notice detected as terms with a stable id; an accepted id passes, other terms still stop', () => {
    const dir = path.join(RAW_DIR, 'fake-agent-folder', 'cli');
    mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'agent-host-stable.log');
    const since = Date.parse('2026-11-29T14:54:44Z') + 300;
    const notice = (commit) => [
      `[2026-11-29 14:54:56] debug [${commit} stdout]: *`,
      `[2026-11-29 14:54:56] debug [${commit} stdout]: * Visual Studio Code Server`,
      `[2026-11-29 14:54:56] debug [${commit} stdout]: *`,
      `[2026-11-29 14:54:56] debug [${commit} stdout]: * By using the software, you agree to`,
      `[2026-11-29 14:54:56] debug [${commit} stdout]: * the Visual Studio Code Server License Terms (https://aka.ms/vscode-server-license) and`,
      `[2026-11-29 14:54:56] debug [${commit} stdout]: * the Microsoft Privacy Statement (https://privacy.microsoft.com/en-US/privacystatement).`,
      `[2026-11-29 14:54:56] debug [${commit} stdout]: *`,
    ];
    writeFileSync(file, [
      '[2026-11-29 14:50:01] info an earlier run, with the license terms mentioned: not this run',
      '[2026-11-29 14:54:44] info Agent host supervisor logging to somewhere',
      '[2026-11-29 14:54:45] trace Downloading server: 2104170/218700426 (1%)',
      ...notice('661626d'),
      `[2026-11-29 14:54:56] debug [661626d stdout]: Server bound to \\\\.\\pipe\\code-00000000-0000-0000-0000-000000000000`,
      '[2026-11-29 14:54:57] info [661626d]: Server ready',
    ].join('\n'));
    const aliased = [{ ms: 359, stream: 'stdout', text: '[2026-11-29 14:54:44] info Agent host supervisor logging to %USERPROFILE%\\.vscode-server\\cli\\agent-host-stable.log' }];
    assert.equal(supervisorLogPath(aliased), path.join(HOME, '.vscode-server', 'cli', 'agent-host-stable.log'), 'the redactor\'s profile alias is expanded back');
    assert.equal(supervisorLogPath([{ text: `[2026-11-29 14:54:44] info Agent host supervisor logging to ${file}` }]), file);
    const lines = readSupervisorLog(file, since);
    assert.ok(!lines.some((l) => l.text.includes('an earlier run')), 'lines from before the spawn second are skipped');
    const first = detectUnacceptedPrompt(lines);
    assert.equal(first.prompt.kind, 'terms');
    assert.equal(first.prompt.terms.text.split('\n').length, 7, 'the whole * box, prefixes removed');
    assert.ok(first.prompt.terms.text.includes('* the Visual Studio Code Server License Terms (https://aka.ms/vscode-server-license) and'));
    assert.match(first.prompt.terms.id, /^[0-9a-f]{12}$/);
    assert.equal(termsText(notice('abcdef0').map((text) => ({ text }))).id, first.prompt.terms.id, 'the id does not depend on the server commit in the prefix');
    const ok = detectUnacceptedPrompt(lines, { acceptedTermsIds: [first.prompt.terms.id] });
    assert.equal(ok.prompt, null);
    assert.deepEqual(ok.accepted.map((a) => a.id), [first.prompt.terms.id]);
    const more = [...lines, { ms: 1, stream: 'supervisor-log', text: '[2026-11-29 14:55:00] info New terms of service apply' }];
    assert.equal(detectUnacceptedPrompt(more, { acceptedTermsIds: [first.prompt.terms.id] }).prompt.kind, 'terms', 'a different terms text still stops the run');
    assert.ok(!/pipe\\/i.test(scrubForEvidence(lines.find((l) => /Server bound/.test(l.text)).text)), 'pipe path scrubbed');
    rmSync(path.join(RAW_DIR, 'fake-agent-folder'), { recursive: true, force: true });
  });
  await test('process flag names: long options kept, values (paths, pipes, a token-like value) dropped', () => {
    const tok = randomBytes(32).toString('base64url');
    const cl = `"C:\\x\\server\\node.exe" "C:\\x\\out\\server-main.js" --socket-path \\\\.\\pipe\\code-1 --agent-host-path=\\\\.\\pipe\\x --start-server --accept-server-license-terms --server-data-dir "C:\\y z" --without-connection-token --connection-token -${tok} --log trace`;
    const f = flagNamesOf(cl);
    assert.deepEqual(f, ['--socket-path', '--agent-host-path', '--start-server', '--accept-server-license-terms', '--server-data-dir', '--without-connection-token', '--connection-token', '--log']);
    assert.ok(!JSON.stringify(f).includes(tok.slice(0, 10)));
  });
  await test('evidence scan: our long check ids and the scrubbed <tkn> address do not count; a real token-like string and a bare tkn= still do', () => {
    const dir = path.join(RAW_DIR, 'fake-evidence');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'checks.json'), ['{ "id": "P0-06-c1-step4-endpoint-loopback-tcp" }', '{ "id": "P0-06-S-vscode-unchanged" }', '{ "id": "E12-03-c1-step4-foreground-in-tree" }'].join('\n'));
    writeFileSync(path.join(dir, 'host-output.txt'), `${scrubForEvidence(`Local: ws://localhost:1?tkn=${FAKE_CONNECTION_TOKEN}`)}\n`);
    const serverExe = 'cli-data/servers/Stable-661626d0e72f97806550790a98fb87116c9db825/server/node.exe';
    assert.equal(scrubForEvidence(serverExe), serverExe, 'a server folder name is kept');
    writeFileSync(path.join(dir, 'tree.json'), `{ "exe": "${serverExe}" }\n`);
    assert.equal(scanTree(dir, { skip: [] }).totalHits, 0, JSON.stringify(scanTree(dir, { skip: [] }).hits));
    writeFileSync(path.join(dir, 'leak.txt'), `x ${randomBytes(32).toString('base64url').replace(/^/, 'Ab1')} ?tkn=abc\n`);
    const s = scanTree(dir, { skip: [] });
    assert.deepEqual([s.counts['base64-like'], s.counts['tkn-parameter']], [1, 1]);
    rmSync(dir, { recursive: true, force: true });
  });
  await test('token in host files: found as UTF-8 and UTF-16LE by path only, never returned', () => {
    const root = path.join(RAW_DIR, 'fake-host-files');
    mkdirSync(path.join(root, 'user-data', 'agent-host', 'local-endpoint', 'entries'), { recursive: true });
    mkdirSync(path.join(root, 'server-data', 'logs'), { recursive: true });
    writeFileSync(path.join(root, 'user-data', 'agent-host', 'local-endpoint', 'entries', 'e.json'), JSON.stringify({ connectionToken: FAKE_CONNECTION_TOKEN }));
    writeFileSync(path.join(root, 'server-data', 'logs', 'a.log'), Buffer.from(`started ${FAKE_CONNECTION_TOKEN}`, 'utf16le'));
    writeFileSync(path.join(root, 'server-data', 'logs', 'b.log'), 'nothing here');
    const r = filesContaining(root, FAKE_CONNECTION_TOKEN);
    assert.equal(r.scanned, 3);
    assert.deepEqual(r.hits.sort(), ['server-data/logs/a.log', 'user-data/agent-host/local-endpoint/entries/e.json']);
    assert.ok(!JSON.stringify(r).includes(FAKE_CONNECTION_TOKEN));
    rmSync(root, { recursive: true, force: true });
  });
  await test('staged 1.148.0 evidence: every file name and first line say "staged 1.148.0, not installed, help text only"; nothing token-like', () => {
    const staged = recordedStagedHostHelp();
    const files = readdirSync(staged.dir);
    assert.ok(files.length >= 10, `${files.length} files`);
    for (const f of files) {
      assert.ok(f.startsWith('staged-1.148.0-not-installed-help-only.'), f);
      const first = readFileSync(path.join(staged.dir, f), 'utf8').split(/\r?\n/)[0];
      assert.ok(first.includes('staged 1.148.0, not installed, help text only'), `${f}: ${first}`);
    }
    for (const sub of ['sandbox', 'ps', 'stop', 'kill', 'logs', 'endpoints']) assert.ok(files.includes(`staged-1.148.0-not-installed-help-only.agent-${sub}-help.txt`), sub);
    const s = scanTree(staged.dir);
    assert.equal(s.totalHits, 0, JSON.stringify(s.hits.slice(0, 5)));
  });
  await test('buildHostCommand: required flags, idle timeout, CLI data folder, COPILOT_HOME, no forbidden flag, token never on the command line, staged copies refused', () => {
    const paths = hostPaths('individual');
    const cmd = buildHostCommand({ tunnelExe: 'C:\\x\\bin\\code-tunnel.exe' }, paths);
    for (const f of HOST_CLI.flags.filter((x) => x.required)) assert.ok(cmd.args.includes(f.flag), f.flag);
    for (const f of HOST_CLI.never) assert.ok(!cmd.args.includes(f), f);
    assert.equal(cmd.args[cmd.args.indexOf('--idle-timeout') + 1], String(HOST_CLI.idleTimeoutS.default));
    assert.equal(cmd.args[cmd.args.indexOf('--cli-data-dir') + 1], paths.cliDataDir);
    assert.ok(HOST_DIR_KEYS.every((k) => paths[k].startsWith(paths.root)), 'every host folder is under the host root');
    assert.equal(cmd.envSet.COPILOT_HOME, paths.copilotHome);
    assert.ok(cmd.envRemove.includes('ELECTRON_RUN_AS_NODE'));
    assert.ok(!cmd.display.includes(FAKE_CONNECTION_TOKEN));
    assert.deepEqual(cmd.args.slice(0, 2), ['agent', 'host']);
    assert.ok(!cmd.args.includes('--port'));
    const long = buildHostCommand({ tunnelExe: 'C:\\x\\bin\\code-tunnel.exe' }, paths, { idleTimeoutS: 86_400 });
    assert.equal(long.args[long.args.indexOf('--idle-timeout') + 1], '86400');
    for (const bad of [0, 30, 59, 1.5, 86_401, null, '1800']) assert.throws(() => buildHostCommand({ tunnelExe: 'C:\\x\\bin\\code-tunnel.exe' }, paths, { idleTimeoutS: bad }), /idle timeout/, String(bad));
    assert.throws(() => buildHostCommand({ tunnelExe: 'C:\\x\\bin\\new_code-tunnel.exe' }, paths), /staged update copy/);
    assert.equal(isStagedCopy('C:\\x\\bin\\new_code.cmd'), true);
    assert.equal(isStagedCopy('C:\\x\\bin\\code.cmd'), false);
  });
  await test('C1 step 4 assessment: own registry, loopback tcp and PID in our tree pass; the default registry, a pipe or a detached PID do not', () => {
    const good = assessEndpoint({ where: 'host user-data', pid: 10, pidIsSpawned: true, pidInSpawnedTree: true, endpointType: 'tcp', tcpHost: '127.0.0.1', tcpPort: 5000 });
    assert.deepEqual([good.registryIsolated[0], good.transport[0], good.foreground[0]], [true, true, true]);
    const child = assessEndpoint({ where: 'host user-data', pid: 11, pidIsSpawned: false, pidInSpawnedTree: false, endpointType: 'tcp', tcpHost: 'localhost', tcpPort: 5000 }, { treePids: [10, 11] });
    assert.equal(child.foreground[0], true);
    const bad = assessEndpoint({ where: 'default user-data', pid: 99, pidIsSpawned: false, pidInSpawnedTree: false, endpointType: 'socket' }, { treePids: [10] });
    assert.deepEqual([bad.registryIsolated[0], bad.transport[0], bad.foreground[0]], [false, 'inconclusive', 'inconclusive']);
    assert.equal(assessEndpoint({ where: 'host user-data', pid: 10, pidIsSpawned: true, endpointType: 'tcp', tcpHost: '0.0.0.0', tcpPort: 1 }).transport[0], false);
  });
  await test('help text for evidence: the placeholder token parameter in example addresses is rewritten so the scan stays meaningful', () => {
    const out = helpTextForEvidence('--address <ADDRESS>  WebSocket address (e.g. ws://127.0.0.1:1234?tkn=secret)');
    assert.ok(!/[?&]tkn=/i.test(out), out);
    assert.ok(out.includes('?<tkn>=secret'));
  });
  await test('prompt and terms detection; benign lines pass', () => {
    const L = (texts) => texts.map((text, i) => ({ ms: i, stream: 'stdout', text }));
    assert.equal(detectPrompt(L(['Starting agent host', 'accepting connections on 127.0.0.1'])), null);
    assert.equal(detectPrompt(L(['By continuing you accept the License Terms at https://example.invalid'])).kind, 'terms');
    assert.equal(detectPrompt(L(['Download the runtime now? [Y/n]'])).kind, 'prompt');
    assert.equal(detectPrompt(L(['Which account?']), { stalledMs: 30_000, stallLimitMs: 20_000 }).kind, 'stalled-on-question');
    assert.equal(detectPrompt(L(['Which account?']), { stalledMs: 1000, stallLimitMs: 20_000 }), null);
    const scrubbed = scrubForEvidence(`ws://localhost:1/?tkn=${FAKE_CONNECTION_TOKEN} \\\\.\\pipe\\vscode-agent-host-abcdef0123 connectionToken`);
    assert.ok(!scrubbed.includes(FAKE_CONNECTION_TOKEN) && !/pipe\\/i.test(scrubbed) && !/connectiontoken/i.test(scrubbed), scrubbed);
  });
  await test('C4 policy: exact command approved once with a once-only option; anything else denied', async () => {
    const opts = [{ id: 'allow-once', label: 'Allow once', kind: 'approve' }, { id: 'allow-session-rules:[]', label: 'Allow in this session', kind: 'approve' }, { id: 'deny', label: 'Deny', kind: 'deny' }];
    const p = makeC4Policy({ shellAllowlist: ['$PSVersionTable.PSVersion'] });
    const a = await p.decide({ toolCallId: 'a', toolName: 'powershell', toolInput: JSON.stringify({ command: '$PSVersionTable.PSVersion' }), options: opts });
    assert.equal(a.approve, true);
    assert.equal(a.selectedOptionId, 'allow-once');
    const again = await p.decide({ toolCallId: 'b', toolName: 'powershell', toolInput: '$PSVersionTable.PSVersion', options: opts });
    assert.equal(again.approve, false);
    assert.equal(again.rule, 'already-approved');
    assert.equal((await p.decide({ toolCallId: 'c', toolInput: JSON.stringify({ command: '$PSVersionTable.PSVersion; whoami' }), options: opts })).approve, false);
    assert.equal((await makeC4Policy({ shellAllowlist: ['x'] }).decide({ toolCallId: 'd', toolInput: 'x', options: [{ id: 'allow-session-rules:[]', label: 'Allow in session', kind: 'approve' }] })).approve, false, 'only a standing grant offered');
    assert.equal((await makeC4Policy({ shellAllowlist: ['x'] }).decide({ toolCallId: 'e', toolInput: 'x', edits: { items: [{ after: { uri: 'file:///C:/x' } }] } })).approve, false, 'edits denied');
    assert.equal((await makeC4Policy({ shellAllowlist: ['x'] }).decide({ toolCallId: 'f', toolInput: 'x', contributor: { kind: 'client', clientId: 'z' } })).approve, false, 'client tool denied');
    assert.equal(pickOnceApproveOption([{ id: 'allow-always-rules:[]', label: 'Always', kind: 'approve' }]).ok, false);
    assert.equal(extractShellCommand(JSON.stringify({ cmd: 'ls' })).command, 'ls');
    assert.equal(p.decideResult({ toolCallId: 'a' }).approve, true);
    assert.equal(p.decideResult({ toolCallId: 'c' }).approve, false);
  });
  await test('PowerShell detection from $PSVersionTable.PSVersion output (5.1 and 7)', () => {
    const d5 = detectPowerShell({ toolCalls: [{ status: 'completed', toolName: 'powershell', output: PS51 }] });
    assert.equal(d5.edition, 'Desktop (Windows PowerShell)');
    assert.equal(d5.version, '5.1.26100.7462');
    const d7 = detectPowerShell({ toolCalls: [{ status: 'completed', toolName: 'powershell', output: PS7 }] });
    assert.equal(d7.edition, 'Core (PowerShell 7+)');
    assert.equal(d7.version, '7.4.6');
  });

  console.log('3 token bridge over a named pipe (fake token)');
  await test('pairing code format; wrong nonce: the bridge refuses because the runner cannot prove it', async () => {
    const l = await startTokenBridgeListener({ scopes: ['read:user'], timeoutMs: 10_000 });
    const { pipeId } = parsePairingCode(l.pairingCode);
    const wrong = makePairingCode(pipeId, randomBytes(32).toString('base64url'));
    let asked = false;
    const r = await sendTokenOverPipe({ pairingCode: wrong, getToken: async () => {
      asked = true;
      return { token: FAKE_GITHUB_TOKEN };
    } });
    assert.equal(r.sent, false);
    assert.equal(asked, false, 'getToken never called');
    assert.ok(!l.events.some((e) => e.kind === 'paired'));
    l.close();
    await assert.rejects(l.token, /closed by the runner/);
  });
  await test('bad proof rejected by the listener; three bad proofs close it', async () => {
    const l = await startTokenBridgeListener({ scopes: ['read:user'], timeoutMs: 10_000, maxBadProofs: 3 });
    const { pipeId } = parsePairingCode(l.pairingCode);
    for (let i = 0; i < 3; i += 1) {
      const sock = net.connect(pipePathFor(pipeId));
      await new Promise((r) => sock.once('connect', r));
      const ch = new LineChannel(sock);
      const cc = randomChallenge();
      ch.send({ type: 'hello', protocol: PROTOCOL, clientChallenge: cc });
      const challenge = await ch.next(5000);
      assert.equal(challenge.type, 'challenge');
      ch.send({ type: 'proof', clientProof: proof(randomBytes(32).toString('base64url'), 'client', challenge.serverChallenge, cc) });
      const answer = await ch.next(5000);
      assert.deepEqual(answer, { type: 'rejected', reason: 'bad-proof' });
      sock.destroy();
    }
    await assert.rejects(l.token, /3 wrong pairing proofs/);
    assert.equal(l.events.filter((e) => e.kind === 'bad-proof').length, 3);
  });
  await test('a pipe squatter without the code gets no token', async () => {
    const pipeId = randomBytes(16).toString('hex');
    const nonce = randomBytes(32).toString('base64url');
    let got = null;
    const rogue = net.createServer((s) => {
      const ch = new LineChannel(s);
      (async () => {
        await ch.next(5000);
        ch.send({ type: 'challenge', serverChallenge: randomChallenge(), serverProof: 'forged' });
        got = await ch.next(2000).catch(() => null);
      })().catch(() => {});
    });
    await new Promise((r) => rogue.listen(pipePathFor(pipeId), r));
    let asked = false;
    const r = await sendTokenOverPipe({ pairingCode: makePairingCode(pipeId, nonce), getToken: async () => {
      asked = true;
      return { token: FAKE_GITHUB_TOKEN };
    } });
    await new Promise((res) => setTimeout(res, 200));
    rogue.close();
    assert.equal(r.sent, false);
    assert.equal(asked, false);
    assert.equal(got, null);
  });
  await test('scopes outside ALLOWED_SCOPES: the bridge declines, the listener reports it', async () => {
    const l = await startTokenBridgeListener({ scopes: ['delete_repo'], timeoutMs: 10_000 });
    const r = await sendTokenOverPipe({ pairingCode: l.pairingCode, allowedScopes: ['read:user'], getToken: async () => ({ token: FAKE_GITHUB_TOKEN }) });
    assert.equal(r.sent, false);
    await assert.rejects(l.token, /declined \(scope-not-allowed\)/);
  });
  await test('good path delivers the fake token in memory; the used code cannot be reused', async () => {
    const l = await startTokenBridgeListener({ scopes: ['read:user'], timeoutMs: 10_000 });
    let shown = null;
    const r = await sendTokenOverPipe({ pairingCode: l.pairingCode, confirmScopes: async (s) => {
      shown = s;
      return true;
    }, getToken: async () => ({ token: FAKE_GITHUB_TOKEN, scopes: ['read:user'] }) });
    assert.equal(r.sent, true);
    assert.deepEqual(shown, ['read:user']);
    const got = await l.token;
    assert.equal(got.token === FAKE_GITHUB_TOKEN, true);
    assert.deepEqual(got.scopes, ['read:user']);
    await assert.rejects(sendTokenOverPipe({ pairingCode: l.pairingCode, getToken: async () => ({ token: FAKE_GITHUB_TOKEN }), timeoutMs: 3000 }), /cannot reach the runner/);
  });

  console.log('4 C1 5-7, C2, C3, C4 against a fake host');
  const tcpHost = startFakeHost({ connectionToken: FAKE_CONNECTION_TOKEN, githubToken: FAKE_GITHUB_TOKEN, psTable: PS51 });
  const tcpEndpoint = await listen(tcpHost.server, {});
  await test('TCP endpoint via the package WebSocketTransport: initialize, root, authenticate, session, one turn', async () => {
    const { turn, transportKind } = await fullFlow(tcpEndpoint, 'tcp');
    assert.equal(transportKind, 'tcp');
    assert.equal(turn.end.type, 'chat/turnComplete');
    assert.deepEqual(tcpHost.seen.confirmations.map((c) => [c.toolCallId, c.approved]), [['tc1', true], ['tc2', false], ['tc3', false]]);
    const approved = tcpHost.seen.confirmations[0];
    assert.equal(approved.selectedOptionId, 'allow-once');
    assert.equal(approved.confirmed, 'user-action');
    assert.ok(tcpHost.seen.confirmations.slice(1).every((c) => c.reason === 'denied' && c.hasReasonMessage && !String(c.selectedOptionId ?? '').startsWith('allow')));
    assert.equal(turn.usage.at(-1).model, 'fake-model-1');
    assert.equal(detectPowerShell(turn).version, '5.1.26100.7462');
    assert.equal(tcpHost.seen.created[0].config.isolation, 'folder');
    assert.equal(tcpHost.seen.created[0].progressToken, true);
    assert.equal(tcpHost.seen.disposed.length, 1);
  });
  await test('wrong connection token refused (HTTP 403)', async () => {
    await assert.rejects(openTransport(tcpEndpoint, 'wrong-token', { attempts: 1 }), /could not open/);
    assert.ok(tcpHost.seen.refused >= 1);
  });
  await test('non-loopback endpoint refused before connecting', async () => {
    await assert.rejects(openTransport({ type: 'tcp', host: '192.0.2.10', port: 1 }, FAKE_CONNECTION_TOKEN, { attempts: 1 }), /non-loopback/);
  });
  tcpHost.server.close();

  const pipeHost = startFakeHost({ connectionToken: FAKE_CONNECTION_TOKEN, githubToken: FAKE_GITHUB_TOKEN, approvalMode: 'manual', psTable: PS7 });
  const pipeEndpoint = await listen(pipeHost.server, { pipe: `\\\\.\\pipe\\coteam-poc-selftest-${randomBytes(8).toString('hex')}` });
  await test('named-pipe endpoint via lib/ws-pipe.mjs: the same flow', async () => {
    const { turn, transportKind } = await fullFlow(pipeEndpoint, 'pipe');
    assert.equal(transportKind, 'socket');
    assert.equal(turn.end.type, 'chat/turnComplete');
    assert.equal(detectPowerShell(turn).edition, 'Core (PowerShell 7+)');
    assert.equal(pipeHost.seen.confirmations.filter((c) => c.approved).length, 1);
  });
  await test('wrong connection token refused on the pipe too', async () => {
    await assert.rejects(openTransport(pipeEndpoint, 'wrong-token', { attempts: 1 }), /could not open/);
  });
  pipeHost.server.close();

  const autoHost = startFakeHost({ connectionToken: FAKE_CONNECTION_TOKEN, githubToken: FAKE_GITHUB_TOKEN, approvalMode: 'allow-all', psTable: PS51 });
  const autoEndpoint = await listen(autoHost.server, {});
  await test('a session whose effectiveApprovalMode is not manual is detected', async () => {
    const { client } = await connectAndInitialize({ endpoint: autoEndpoint, connectionToken: FAKE_CONNECTION_TOKEN, clientId: 'coteam-poc-selftest' });
    try {
      await authenticate(client, { resource: 'https://api.github.com', tokenProvider: async () => ({ token: FAKE_GITHUB_TOKEN }) });
      const uri = sessionUriFor('selftest-auto', 1);
      const created = await createSessionAndWait(client, { uri, workingDirectories: ['file:///C:/x'], config: {}, activeClient: { clientId: 'coteam-poc-selftest', tools: [] }, readyTimeoutMs: 5000 });
      assert.equal(effectiveApprovalMode(created.tracker.state, {}).value, 'allow-all');
    } finally {
      await client.shutdown();
    }
  });
  autoHost.server.close();

  await test('traffic recorded redacted: no connection or GitHub token, authenticate token replaced', () => {
    const tcp = readFileSync(path.join(RAW_DIR, 'traffic-tcp.jsonl'), 'utf8');
    assert.ok(tcp.includes('"method":"authenticate"'));
    assert.ok(tcp.includes('"token":"[REDACTED]"'));
    assert.ok(!tcp.includes(FAKE_GITHUB_TOKEN) && !tcp.includes(FAKE_CONNECTION_TOKEN));
    assert.ok(readFileSync(path.join(RAW_DIR, 'traffic-pipe.jsonl'), 'utf8').includes('chat/toolCallConfirmed'));
  });

  console.log('5 dry runs (child_process, net and WebSocket blocked in the child)');
  const before = countRunDirs();
  await test('p0-step6.mjs --dry-run prints the exact command and spawns nothing', () => {
    const r = runSandboxed('p0-step6.mjs', ['--dry-run']);
    assert.equal(r.status, 0, r.stderr);
    const spawnLine = r.stdout.split(/\r?\n/).find((l) => /code-tunnel\.exe"? agent host --new-instance/.test(l));
    assert.ok(spawnLine, 'spawn line printed');
    for (const f of ['--foreground', '--connection-token-file', '--user-data-dir', '--server-data-dir', '--cli-data-dir', '--idle-timeout 1800']) assert.ok(spawnLine.includes(f), f);
    assert.ok(/staged, not installed 1\.148\.0 \(help text only\): required flags all present, each described as expected; Usage new_code-tunnel\.exe/.test(r.stdout), 'offline comparison with the staged help printed');
    for (const f of HOST_CLI.never) assert.ok(!new RegExp(`\\s${f}(\\s|$)`).test(spawnLine), f);
    assert.ok(r.stdout.includes('COPILOT_HOME='));
    assert.ok(r.stdout.includes('[REDACTED]'));
    assert.ok(!/attempted in a dry run/.test(r.stdout + r.stderr));
  });
  await test('p0-step8.mjs --dry-run prints C1 to C4 with the token redacted and spawns nothing', () => {
    const r = runSandboxed('p0-step8.mjs', ['--dry-run']);
    assert.equal(r.status, 0, r.stderr);
    assert.ok(r.stdout.includes("token: [REDACTED]"));
    assert.ok(r.stdout.includes('$PSVersionTable.PSVersion'));
    assert.ok(r.stdout.includes('effectiveApprovalMode must be one of [manual]'));
    assert.ok(!/attempted in a dry run/.test(r.stdout + r.stderr));
  });
  await test('--plan of both scripts spawns nothing', () => {
    for (const s of ['p0-step6.mjs', 'p0-step8.mjs']) {
      const r = runSandboxed(s, ['--plan']);
      assert.equal(r.status, 0, `${s}: ${r.stderr}`);
      assert.ok(/Turn budget/.test(r.stdout));
    }
  });
  await test('p0-step6.mjs without --owner-present refuses (exit 2) before running anything', () => {
    const r = runSandboxed('p0-step6.mjs', []);
    assert.equal(r.status, 2, r.stdout + r.stderr);
    assert.ok(/--owner-present is required/.test(r.stderr));
    assert.ok(!/attempted in a dry run/.test(r.stdout + r.stderr));
  });
  await test('positive control: the sandbox really blocks spawning (step 8 without --dry-run fails at its first code --version)', () => {
    const r = runSandboxed('p0-step8.mjs', []);
    assert.notEqual(r.status, 0);
    assert.ok(/child_process\.spawnSync attempted in a dry run/.test(r.stderr), r.stderr);
  });
  await test('no run folder was created by the dry runs or the refusal', () => {
    assert.equal(countRunDirs(), before);
  });

  console.log('5b a stand-in host process (plain Node, not an agent host): spawn, readiness, terms, stop by PID');
  const fakeScript = path.join(RAW_DIR, 'fake-host.cjs');
  writeFileSync(fakeScript, [
    "const fs = require('fs'); const path = require('path');",
    'const args = process.argv.slice(2);',
    'const get = (f) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : null; };',
    "process.stdin.on('data', () => console.log('STDIN-RECEIVED'));",
    "if (process.env.FAKE_HOST_MODE === 'terms') { console.log('Starting fake host'); console.log('Do you accept the license terms of the fake host? [y/N]'); }",
    "if (process.env.FAKE_HOST_MODE === 'ready') {",
    "  const token = fs.readFileSync(get('--connection-token-file'), 'utf8');",
    "  const dir = path.join(get('--user-data-dir'), 'agent-host', 'local-endpoint', 'entries');",
    '  fs.mkdirSync(dir, { recursive: true });',
    "  fs.writeFileSync(path.join(dir, 'fake.json'), JSON.stringify({ schemaVersion: 2, type: 'standalone', pid: process.pid, instanceId: 'fake-instance', protocolVersion: '1.1.0', connectionToken: token, endpoint: { type: 'tcp', host: '127.0.0.1', port: 1 } }));",
    "  console.log('fake host listening');",
    '}',
    'setInterval(() => {}, 1000);',
  ].join('\n'));
  const fakePaths = (name) => {
    const root = path.join(RAW_DIR, name);
    return { account: 'selftest', root, userDataDir: path.join(root, 'user-data'), serverDataDir: path.join(root, 'server-data'), copilotHome: path.join(root, 'copilot-home'), cliDataDir: path.join(root, 'cli-data'), agentFolder: path.join(root, 'agent-folder'), tokenFile: path.join(root, 'connection-token') };
  };
  const fakeCmd = (paths, mode) => {
    const cmd = buildHostCommand({ tunnelExe: 'unused' }, paths);
    return { ...cmd, file: process.execPath, args: [fakeScript, ...cmd.args], envSet: { ...cmd.envSet, FAKE_HOST_MODE: mode } };
  };
  const extraTokens = [];
  await test('terms shown: readiness reports them, nothing is written to stdin, the host is stopped by PID, token file deleted', async () => {
    const paths = fakePaths('terms');
    prepareHostDirs(paths);
    const { token } = writeConnectionToken(paths);
    extraTokens.push(token);
    const host = startHost(fakeCmd(paths, 'terms'));
    const ready = await waitForReady(host, { paths, defaultUserDataDir: path.join(RAW_DIR, 'no-default'), token, timeoutMs: 15_000 });
    assert.equal(ready.status, 'prompt');
    assert.equal(ready.prompt.kind, 'terms');
    const stop = await stopHost(host, { paths });
    assert.ok(stop.treeBefore.some((p) => p.pid === host.pid), 'tree recorded before the kill');
    assert.equal(stop.stillAlive.length, 0);
    assert.equal(stop.tokenFileDeleted, true);
    assert.ok(host.exitInfo, 'process exited');
    assert.ok(!host.lines.some((l) => l.text.includes('STDIN-RECEIVED')), 'nothing was written to stdin');
  });
  await test('registry entry: matched by the token from the token file, PID is the spawned process; stopped by PID', async () => {
    const paths = fakePaths('ready');
    prepareHostDirs(paths);
    const { token } = writeConnectionToken(paths);
    extraTokens.push(token);
    const host = startHost(fakeCmd(paths, 'ready'));
    const ready = await waitForReady(host, { paths, defaultUserDataDir: path.join(RAW_DIR, 'no-default'), token, timeoutMs: 15_000 });
    assert.equal(ready.status, 'ready', JSON.stringify(ready.searched ?? ready.prompt ?? ready.exitInfo));
    assert.equal(ready.entry.public.where, 'host user-data');
    assert.equal(ready.entry.public.pidIsSpawned, true);
    assert.equal(ready.entry.public.tokenMatched, true);
    assert.equal(JSON.stringify(ready.entry.public).includes(token), false, 'public entry fields hold no token');
    const assessed = assessEndpoint(ready.entry.public, { treePids: [host.pid] });
    assert.deepEqual([assessed.registryIsolated[0], assessed.transport[0], assessed.foreground[0]], [true, true, true]);
    const wrong = findEndpointEntry({ paths, defaultUserDataDir: path.join(RAW_DIR, 'no-default'), token: 'another-token', pids: [host.pid] });
    assert.equal(wrong.endpoint, null, 'an entry with another token is not ours');
    const stop = await stopHost(host, { paths, entryPid: ready.entry.public.pid });
    assert.equal(stop.stillAlive.length, 0);
    assert.equal(stop.tokenFileDeleted, true);
    rmSync(path.join(paths.userDataDir, 'agent-host'), { recursive: true, force: true });
  });

  console.log('6 fake tokens on disk');
  await test('neither fake token appears in any file under poc/ (UTF-8 or UTF-16LE)', () => {
    const r = scanForBytes(POC_DIR, [FAKE_GITHUB_TOKEN, FAKE_CONNECTION_TOKEN, ...extraTokens]);
    assert.ok(r.files > 50, `only ${r.files} files scanned`);
    assert.deepEqual(r.hits, []);
    console.log(`        ${r.files} files scanned`);
  });
  await test('evidence token scan (lib/evidence.mjs scanTree) still finds 0 hits', () => {
    const s = scanTree(EVIDENCE_DIR);
    assert.equal(s.totalHits, 0, JSON.stringify(s.hits.slice(0, 5)));
  });

  rmSync(RAW_DIR, { recursive: true, force: true });
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length} of ${results.length} tests passed${failed.length ? `; failed: ${failed.map((f) => f.name).join('; ')}` : ''}`);
  console.log(`fake token fingerprints (sha256, first 12): ${createHash('sha256').update(FAKE_GITHUB_TOKEN).digest('hex').slice(0, 12)}, ${createHash('sha256').update(FAKE_CONNECTION_TOKEN).digest('hex').slice(0, 12)}`);
  return failed.length ? 1 : 0;
}

main().then(
  (code) => {
    process.exitCode = code;
    setTimeout(() => process.exit(code), 200).unref();
  },
  (e) => {
    console.error(`selftest.mjs: ${e?.stack ?? e}`);
    rmSync(RAW_DIR, { recursive: true, force: true });
    process.exitCode = 1;
  },
);
