// A stand-in for `code-tunnel.exe agent host` in the self-test: plain Node, NOT an agent host.
// It reads the same flags, starts a "server" child that starts a "runtime" grandchild (the shape
// of the 1.148.0 tree: supervisor -> cmd.exe -> node.exe -> ... -> copilot-runtime.exe), writes a
// registry entry under --user-data-dir with the token from --connection-token-file and the fake
// AHP host's port, and stays alive. Each process writes an empty file named <role>-<pid> into
// STANDIN_PIDS so the self-test can check afterwards, independently of the runner's evidence, that
// none survived.
//
// The children are spawned detached, as the real supervisor's children behave: when the runner
// died in run 20261129T171145Z-P0-6, the supervisor ended with it and its children kept running.
// (Inferred, not verified: Node puts the processes it spawns in a job object that kills them when
// Node exits, and lets their own children break away from it.) With STANDIN_EXIT_AFTER_READY_MS the
// supervisor exits that long after readiness while its children live.
'use strict';

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const args = process.argv.slice(2);
const get = (f) => {
  const i = args.indexOf(f);
  return i >= 0 ? args[i + 1] : null;
};
const role = process.env.STANDIN_ROLE || 'supervisor';
const pidsDir = process.env.STANDIN_PIDS;
const hostFolder = process.env.STANDIN_HOST_FOLDER;
if (pidsDir) {
  fs.mkdirSync(pidsDir, { recursive: true });
  fs.writeFileSync(path.join(pidsDir, `${role}-${process.pid}`), '');
}
const keepAlive = () => setInterval(() => {}, 1000);
const child = (nextRole) => spawn(process.execPath, [__filename, '--host-folder', hostFolder], {
  env: { ...process.env, STANDIN_ROLE: nextRole },
  stdio: 'ignore',
  detached: true,
  windowsHide: true,
}).unref();

if (role === 'server') {
  child('runtime');
  keepAlive();
} else if (role === 'runtime') {
  keepAlive();
} else {
  process.stdin.on('data', () => console.log('STDIN-RECEIVED'));
  child('server');
  const deadline = Date.now() + 15_000;
  const waitForRuntime = () => {
    const up = pidsDir && fs.readdirSync(pidsDir).some((f) => f.startsWith('runtime-'));
    if (!up && Date.now() < deadline) return setTimeout(waitForRuntime, 100);
    const token = fs.readFileSync(get('--connection-token-file'), 'utf8');
    const dir = path.join(get('--user-data-dir'), 'agent-host', 'local-endpoint', 'entries');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'standin.json'), JSON.stringify({ schemaVersion: 2, type: 'standalone', pid: process.pid, instanceId: 'standin-instance', protocolVersion: '1.1.0', connectionToken: token, endpoint: { type: 'tcp', host: '127.0.0.1', port: Number(process.env.FAKE_AHP_PORT || 1) } }));
    console.log('stand-in host listening');
    const exitAfter = Number(process.env.STANDIN_EXIT_AFTER_READY_MS || 0);
    if (exitAfter) setTimeout(() => process.exit(0), exitAfter);
    return undefined;
  };
  waitForRuntime();
  keepAlive();
}
