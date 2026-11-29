#!/usr/bin/env node
// A child run for the self-test's cleanup cases (poc/selftest.mjs, section 5c). It is a runner
// built from the same libraries as the step scripts, with the same run guard (lib/cleanup.mjs),
// against the stand-in host (selftest/standin-host.cjs: plain Node, not an agent host) and the fake
// AHP host (selftest/fake-ahp-host.mjs) in this process. It never starts a real host, signs in or
// connects anywhere but 127.0.0.1. Everything it writes is under COTEAM_SELFTEST_ROOT.
//
// COTEAM_SELFTEST_MODE:
//   create-error       createSession rejected for every address form: a failed check, the normal
//                      cleanup, exit 1
//   throw-after-auth   an exception thrown after sign-in, caught by nothing: the guard's cleanup
//   reject-after-auth  a rejection after sign-in that nothing handles: the guard's cleanup
//   supervisor-exits   the supervisor exits after readiness while its children live; then a
//                      failure: the children must be ended by their recorded PIDs
//   bridge-crash       the token bridge's request file written, then an uncaught exception: the
//                      guard's cleanup must remove the file
//   creation-failed    the session flow (lib/session-flow.mjs) against a fake whose session gets
//                      session/creationFailed: a failed check, no turn, the session disposed
//   never-ready        the session flow against a fake whose provisional session never becomes
//                      ready and whose turn never ends: the turn is cancelled at its timeout, the
//                      ready check fails, the session is disposed
//   file-change-crash  a temporary git repository (never the real demo) under the root; the
//                      session flow with the file-edit play, whose edit of README.md the host
//                      confirms by itself; then another tracked file is changed and an uncaught
//                      exception ends the run: the run guard's cleanup must restore README.md
//                      with git checkout -- README.md only and leave the other change alone
// The self-test checks afterwards: a non-zero exit, no stand-in process alive (by the PID files),
// the token file and the request file gone, and checks.json, run.json (and cleanup.json) written;
// what the fake host saw is in <root>/fake-seen.json.
import { randomBytes } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkBridgeAccount, confirmAccount, readExpectedLogin } from '../lib/account-guard.mjs';
import { runC1 } from '../lib/c1.mjs';
import { installRunGuard } from '../lib/cleanup.mjs';
import { COPILOT_PROVIDER } from '../lib/client.mjs';
import { run } from '../lib/exec.mjs';
import { FILE_CHANGE_LINE, installTargetRestore, recordRestore } from '../lib/file-change.mjs';
import { buildHostCommand } from '../lib/host.mjs';
import { finishRun, firstLine, startRun } from '../lib/runner.mjs';
import { TurnBudget, createSessionWithCandidates, disposeSession, makeC4Policy, makeFileEditPolicy } from '../lib/session.mjs';
import { runSessionFlow } from '../lib/session-flow.mjs';
import { startTokenBridgeListener } from '../lib/token-bridge-listener.mjs';
import { listen, startFakeHost } from './fake-ahp-host.mjs';

const ROOT = process.env.COTEAM_SELFTEST_ROOT;
const MODE = process.env.COTEAM_SELFTEST_MODE;
if (!ROOT || !MODE) {
  console.error('cleanup-child.mjs: only the self-test runs this (COTEAM_SELFTEST_ROOT and COTEAM_SELFTEST_MODE)');
  process.exit(2);
}
const PREFIX = 'P0-ST';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const hostRoot = path.join(ROOT, 'host');
const paths = {
  account: 'selftest', root: hostRoot, userDataDir: path.join(hostRoot, 'user-data'), serverDataDir: path.join(hostRoot, 'server-data'), copilotHome: path.join(hostRoot, 'copilot-home'),
  cliDataDir: path.join(hostRoot, 'cli-data'), agentFolder: path.join(hostRoot, 'agent-folder'), tokenFile: path.join(hostRoot, 'connection-token'),
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// A fake GitHub token for this child only; it is never written anywhere.
const FAKE_GITHUB_TOKEN = `gho_${randomBytes(27).toString('base64url').replace(/[-_]/g, 'x')}`;
const FAKE_LOGIN = `octo-${randomBytes(4).toString('hex')}`;

// file-change-crash: a throwaway repository standing in for the demo repository.
const REPO = path.join(ROOT, 'repo');
const git = (...args) => {
  const r = run('git', ['-C', REPO, ...args]);
  if (!r.ok) throw new Error(`git ${args.join(' ')}: ${r.stderr.trim()}`);
  return r.stdout;
};
if (MODE === 'file-change-crash') {
  mkdirSync(path.join(REPO, 'src'), { recursive: true });
  run('git', ['init', '-q', '-b', 'main', REPO]);
  for (const [k, v] of [['user.name', 'co-team PoC selftest'], ['user.email', 'selftest@co-team.invalid'], ['core.autocrlf', 'false']]) git('config', '--local', k, v);
  writeFileSync(path.join(REPO, 'README.md'), '# selftest\n\n- Tests: `node --test`.\n');
  writeFileSync(path.join(REPO, 'src', 'a.js'), "'use strict';\n");
  git('add', '-A');
  git('commit', '-q', '-m', 'selftest repository');
}

const fake = startFakeHost({
  connectionToken: () => {
    try {
      return readFileSync(paths.tokenFile, 'utf8');
    } catch {
      return null;
    }
  },
  githubToken: FAKE_GITHUB_TOKEN,
  createSessionError: MODE === 'create-error' ? { code: -32001, message: 'No agent for session (selftest: every form rejected)' } : null,
  creationFails: MODE === 'creation-failed' ? { errorType: 'selftest', message: 'selftest: session creation failed' } : null,
  readyOn: MODE === 'never-ready' ? 'never' : 'first-turn',
  stallTurn: MODE === 'never-ready',
  ...(MODE === 'file-change-crash' ? { turnPlay: 'file-edit', fileEdit: { workingDir: REPO, target: path.join(REPO, 'README.md'), other: path.join(REPO, 'src', 'a.js'), scenario: 'auto', apply: () => appendFileSync(path.join(REPO, 'README.md'), `${FILE_CHANGE_LINE}\n`) } } : {}),
});
const endpoint = await listen(fake.server, {});
fake.server.unref();

const ctx = startRun({ experiment: 'P0', group: 'preflight', steps: ['selftest-cleanup'], account: 'selftest', route: 'stand-in', evidenceDir: path.join(ROOT, 'evidence') });
// As p0-file-change: the restore is installed right after the run folder exists, and the finish
// (the normal end and the run guard's cleanup alike) restores the target before anything else.
installRunGuard(ctx, {
  script: 'cleanup-child.mjs',
  prefix: PREFIX,
  finish: async () => {
    if (ctx.restoreTarget) {
      const rec = ctx.restoreTarget('cleanup');
      recordRestore(ctx, PREFIX, rec);
      writeFileSync(path.join(ROOT, 'restore.json'), JSON.stringify(rec));
      writeFileSync(path.join(ROOT, 'fake-seen.json'), JSON.stringify({ ...fake.seen, sessionsLeft: [...fake.sessions.keys()] }));
    }
    return finishRun(ctx, {});
  },
});
if (MODE === 'file-change-crash') installTargetRestore(ctx, { repo: REPO, rel: 'README.md' });
// As p0-step8: the session URI goes to the cleanup as soon as createSession is accepted.
let sessionUri = null;
const record = {};
ctx.preStop = async () => {
  if (!sessionUri || !c1?.client || record.dispose) return record.dispose ?? null;
  record.dispose = await disposeSession(c1.client, sessionUri);
  return record.dispose;
};

const base = buildHostCommand({ tunnelExe: 'unused' }, paths);
const command = {
  ...base,
  file: process.execPath,
  args: [path.join(HERE, 'standin-host.cjs'), ...base.args],
  envSet: { ...base.envSet, FAKE_AHP_PORT: String(endpoint.port), STANDIN_PIDS: path.join(ROOT, 'pids'), STANDIN_HOST_FOLDER: hostRoot, ...(MODE === 'supervisor-exits' ? { STANDIN_EXIT_AFTER_READY_MS: '1500' } : {}) },
};

let c1 = null;
try {
  c1 = await runC1(ctx, { prefix: PREFIX, account: 'selftest', clientId: 'coteam-poc-selftest', vscode: { userData: { dir: path.join(ROOT, 'no-default-user-data') }, tunnelExe: 'unused' }, readyTimeoutMs: 20_000, hostOverride: { paths, command } });
  if (c1.status !== 'ready') throw new Error(`C1 ended with ${c1.status}`);
  const expected = readExpectedLogin({ cliLogin: FAKE_LOGIN, file: path.join(ROOT, 'none.txt') });
  const account = confirmAccount({ expected, check: checkBridgeAccount({ expected, delivered: { provider: 'github', accountLabel: FAKE_LOGIN } }), keyFile: path.join(ROOT, 'key') });
  ctx.secretDroppers.push(() => {});
  c1.refreshTree('before sign-in');
  const auth = await c1.authenticate({ resource: 'https://api.github.com', account, tokenProvider: async () => ({ token: FAKE_GITHUB_TOKEN }) });
  if (!auth.ok) throw new Error('authenticate failed');

  if (MODE === 'throw-after-auth') {
    setTimeout(() => {
      throw new Error('selftest: thrown after sign-in');
    }, 50);
    await sleep(60_000);
  } else if (MODE === 'reject-after-auth') {
    Promise.reject(new Error('selftest: rejected after sign-in, unhandled'));
    await sleep(60_000);
  } else if (MODE === 'supervisor-exits') {
    const exited = await Promise.race([c1.host.exited, sleep(10_000).then(() => null)]);
    console.log(`stand-in supervisor ${exited ? 'exited' : 'did not exit'}`);
    throw new Error('selftest: failure after the supervisor exited');
  } else if (MODE === 'bridge-crash') {
    const bridge = await startTokenBridgeListener({ scopes: ['read:user'], timeoutMs: 60_000, rendezvous: { file: path.join(ROOT, 'bridge', 'request.json'), runId: ctx.runId } });
    ctx.secretDroppers.push(() => bridge.close());
    setTimeout(() => {
      throw new Error('selftest: thrown while the bridge request file exists');
    }, 50);
    await sleep(60_000);
  } else if (MODE === 'create-error') {
    const made = await createSessionWithCandidates(c1.client, { sessionId: '00000000-0000-5000-8000-000000000001', provider: COPILOT_PROVIDER, workingDirectories: ['file:///C:/x'], config: {}, activeClient: { clientId: 'coteam-poc-selftest', tools: [] }, readyGraceMs: 500, account });
    ctx.check(`${PREFIX}-c2-session-address`, 'createSession accepts one of the address forms', made.accepted ? `accepted ${made.accepted}` : `none accepted (${made.attempts.map((a) => `${a.form}: ${a.createError?.code}`).join('; ')})`, Boolean(made.accepted));
    if (!made.accepted) throw new Error('no session address form was accepted');
  } else if (MODE === 'creation-failed' || MODE === 'never-ready') {
    await runSessionFlow(ctx, {
      client: c1.client, prefix: PREFIX, record, sessionId: '00000000-0000-5000-8000-000000000002', provider: COPILOT_PROVIDER, workingDirectory: 'file:///C:/x', config: {},
      activeClient: { clientId: 'coteam-poc-selftest', displayName: 'co-team PoC', tools: [] }, account, budget: new TurnBudget(1), readyGraceMs: 300,
      onSessionUri: (uri) => {
        sessionUri = uri;
      },
      turn: { turnId: '00000000-0000-5000-8000-0000000000a1', text: 'run it', policy: makeC4Policy({ shellAllowlist: ['$PSVersionTable.PSVersion'] }), allowlist: ['$PSVersionTable.PSVersion'], timeoutMs: 1500 },
    });
  } else if (MODE === 'file-change-crash') {
    await runSessionFlow(ctx, {
      client: c1.client, prefix: PREFIX, record, sessionId: '00000000-0000-5000-8000-000000000003', provider: COPILOT_PROVIDER, workingDirectory: pathToFileURL(REPO).href, config: {},
      activeClient: { clientId: 'coteam-poc-selftest', displayName: 'co-team PoC', tools: [] }, account, budget: new TurnBudget(1), readyGraceMs: 300,
      onSessionUri: (uri) => {
        sessionUri = uri;
      },
      turn: { turnId: '00000000-0000-5000-8000-0000000000a2', text: 'append the line', policy: makeFileEditPolicy({ targetFile: path.join(REPO, 'README.md'), workingDir: REPO }), timeoutMs: 5000 },
    });
    // Something else changes too, then the run dies: the cleanup restores README.md only.
    appendFileSync(path.join(REPO, 'src', 'a.js'), '// changed by the selftest, not by the agent\n');
    setTimeout(() => {
      throw new Error('selftest: thrown after the file change');
    }, 50);
    await sleep(60_000);
  }
} catch (e) {
  ctx.errors.push({ step: 'selftest', error: firstLine(e) });
  ctx.check(`${PREFIX}-step`, 'the stand-in run completes', `stopped: ${firstLine(e)}`, false);
} finally {
  await ctx.preStop?.().catch(() => {});
  await ctx.emergencyStop?.('end of the stand-in run');
  ctx.dropSecrets();
}
ctx.out.writeJson('session.json', record);
process.exitCode = finishRun(ctx, {});
try {
  writeFileSync(path.join(ROOT, 'fake-seen.json'), JSON.stringify({ ...fake.seen, sessionsLeft: [...fake.sessions.keys()] }));
} catch {
  // the self-test reports a missing file
}
setTimeout(() => process.exit(process.exitCode), 200).unref();
