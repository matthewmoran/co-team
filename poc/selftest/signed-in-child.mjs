#!/usr/bin/env node
// A child run for the self-test's --sign-in-only cases (poc/selftest.mjs): P0 step 8's own
// definition (poc/preflight/p0-step8.mjs, imported, so its main does not run) through
// lib/signed-in-step.mjs runSignedInStep with the self-test's injected seams (a function
// parameter, never a flag or an environment variable of the runners): a temporary machine-local
// folder, evidence folder, demo repository and request file; fake gates; the stand-in host
// (selftest/standin-host.cjs: plain Node, not an agent host) and the fake AHP host in this process;
// the token sent over the one-time pipe by a fake bridge. It never starts a real host, signs in
// anywhere or connects anywhere but 127.0.0.1. Everything it writes is under COTEAM_SELFTEST_ROOT.
//
// COTEAM_SELFTEST_MODE:
//   individual   a computer set up for the personal account (machine.json, expected-login file)
//   enterprise   a computer set up for the work account (machine.json, a complete binding file,
//                private evidence in a temporary git repository that ignores evidence-private/);
//                the fake host reports an enterprise plan after sign-in
// COTEAM_SELFTEST_LOGIN and COTEAM_SELFTEST_PRIVATE_NAME: the self-test's fake login and private
// name, so that it can check afterwards that neither reached a file outside the machine-local folder.
// COTEAM_SELFTEST_BRIDGE=silent (2026-11-30, run P0-11): the fake bridge pairs and then never
// answers, as when the owner leaves the pop-up open; the run gets --bridge-timeout 3.
// Writes <root>/result.json ({ code }) and <root>/fake-seen.json.
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from '../lib/exec.mjs';
import { buildHostCommand } from '../lib/host.mjs';
import { createEmptyLedger } from '../lib/ledger.mjs';
import { runSignedInStep } from '../lib/signed-in-step.mjs';
import { step8 } from '../preflight/p0-step8.mjs';
import bridgeProtocol from '../token-bridge/protocol.js';
import { listen, startFakeHost } from './fake-ahp-host.mjs';

const ROOT = process.env.COTEAM_SELFTEST_ROOT;
const MODE = process.env.COTEAM_SELFTEST_MODE;
const LOGIN = process.env.COTEAM_SELFTEST_LOGIN;
const PRIVATE_NAME = process.env.COTEAM_SELFTEST_PRIVATE_NAME;
if (!ROOT || !['individual', 'enterprise'].includes(MODE) || !LOGIN || !PRIVATE_NAME) {
  console.error('signed-in-child.mjs: only the self-test runs this (COTEAM_SELFTEST_ROOT, _MODE, _LOGIN, _PRIVATE_NAME)');
  process.exit(2);
}
const HERE = path.dirname(fileURLToPath(import.meta.url));
const enterprise = MODE === 'enterprise';
// A fake GitHub token for this child only; it is never written anywhere.
const FAKE_GITHUB_TOKEN = `gho_${randomBytes(27).toString('base64url').replace(/[-_]/g, 'x')}`;

const git = (dir, ...args) => {
  const r = run('git', ['-C', dir, ...args]);
  if (!r.ok) throw new Error(`git ${args.join(' ')}: ${r.stderr.trim()}`);
  return r.stdout;
};
const gitRepo = (dir, files) => {
  mkdirSync(dir, { recursive: true });
  run('git', ['init', '-q', '-b', 'main', dir]);
  for (const [k, v] of [['user.name', 'co-team PoC selftest'], ['user.email', 'selftest@co-team.invalid'], ['core.autocrlf', 'false']]) git(dir, 'config', '--local', k, v);
  for (const [rel, text] of Object.entries(files)) writeFileSync(path.join(dir, rel), text);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'selftest repository');
};

// The computer: its machine-local folder.
const lad = path.join(ROOT, 'lad');
const local = path.join(lad, 'co-team', 'poc');
mkdirSync(path.join(local, 'enterprise'), { recursive: true });
writeFileSync(path.join(local, 'machine.json'), JSON.stringify({ kind: 'coteam-poc-machine', version: 1, account: MODE }));
if (enterprise) {
  writeFileSync(path.join(local, 'enterprise', 'binding.json'), JSON.stringify({ login: LOGIN, accountKind: 'github.com', employerApproval: { approved: true, date: '2026-11-29', note: 'selftest' }, creditCeiling: 5, privateNames: [PRIVATE_NAME] }));
} else {
  writeFileSync(path.join(local, 'expected-github-login.txt'), `${LOGIN}\n`);
}
// Evidence: the personal folder, or the private one inside a repository that ignores it.
const privRepo = path.join(ROOT, 'privrepo');
const evidenceDir = enterprise ? path.join(privRepo, 'evidence-private', 'enterprise') : path.join(ROOT, 'evidence');
if (enterprise) gitRepo(privRepo, { '.gitignore': 'evidence-private/\n', 'README.md': '# selftest\n' });
createEmptyLedger({ evidenceDir, binding: MODE });
// The demo repository stand-in.
const demoDir = path.join(ROOT, 'repo');
gitRepo(demoDir, { 'README.md': '# selftest\n\n- Tests: `node --test`.\n' });

const hostRoot = path.join(ROOT, 'host');
const paths = {
  account: MODE, root: hostRoot, userDataDir: path.join(hostRoot, 'user-data'), serverDataDir: path.join(hostRoot, 'server-data'), copilotHome: path.join(hostRoot, 'copilot-home'),
  cliDataDir: path.join(hostRoot, 'cli-data'), agentFolder: path.join(hostRoot, 'agent-folder'), tokenFile: path.join(hostRoot, 'connection-token'),
};
const fake = startFakeHost({
  connectionToken: () => {
    try {
      return readFileSync(paths.tokenFile, 'utf8');
    } catch {
      return null;
    }
  },
  githubToken: FAKE_GITHUB_TOKEN,
  ...(enterprise ? { afterAuthMeta: { copilot_plan: 'enterprise' } } : {}),
});
const endpoint = await listen(fake.server, {});
fake.server.unref();
const base = buildHostCommand({ tunnelExe: 'unused' }, paths);
const command = {
  ...base,
  file: process.execPath,
  args: [path.join(HERE, 'standin-host.cjs'), ...base.args],
  envSet: { ...base.envSet, FAKE_AHP_PORT: String(endpoint.port), STANDIN_PIDS: path.join(ROOT, 'pids'), STANDIN_HOST_FOLDER: hostRoot },
};
const gates = {
  ok: true, reasons: [], stagedUpdate: null, stagedLeftovers: [],
  version: { ok: true, version: '1.148.0' },
  help: { ok: true, command: 'code agent host --help (selftest: not run)', exitCode: 0, text: 'selftest: the gates are injected; no help was read' },
  flags: { required: ['--new-instance'], missingOptional: [], meaningChangedOptional: [], usageBinary: 'code-tunnel.exe' },
  view: { redirected: false, privateCopies: [] },
};

const silent = process.env.COTEAM_SELFTEST_BRIDGE === 'silent';
const code = await runSignedInStep(step8, ['--sign-in-only', '--no-open-helper', '--models-timeout', '5', ...(silent ? ['--bridge-timeout', '3'] : [])], {
  localAppData: lad,
  evidenceDir,
  privateEvidence: { repoDir: privRepo, dir: evidenceDir },
  vscode: { cli: null, installRoot: null, userData: { dir: path.join(ROOT, 'no-default-user-data') }, tunnelExe: 'unused' },
  gates,
  demoDir,
  requestFile: path.join(ROOT, 'bridge', 'request.json'),
  hostOverride: { paths, command },
  readyTimeoutMs: 20_000,
  keyFile: path.join(ROOT, 'key'),
  skipSafety: true,
  // The fake bridge: the token and the account label over the one-time pipe, as the extension sends them.
  onBridgeListening: (listener) => {
    // silent: the owner's dialog stays open (confirmSend never answers).
    const confirmSend = silent ? () => new Promise(() => {}) : async () => true;
    bridgeProtocol.sendTokenOverPipe({ pairingCode: listener.pairingCode, getSession: async (scopes) => ({ token: FAKE_GITHUB_TOKEN, scopes, accountLabel: LOGIN, provider: 'github' }), confirmSend }).catch((e) => console.error(`fake bridge: ${e.message}`));
  },
});
writeFileSync(path.join(ROOT, 'result.json'), JSON.stringify({ code, evidenceDir }));
writeFileSync(path.join(ROOT, 'fake-seen.json'), JSON.stringify({ ...fake.seen, sessionsLeft: [...fake.sessions.keys()] }));
process.exitCode = code;
setTimeout(() => process.exit(code), 200).unref();
