// The run guard: one cleanup for every way a run that starts a host can end.
//
// Run 20261129T171145Z-P0-6 ended on an unhandled rejection (a `subscribe` rejected while its
// `createSession` was still pending); Node exited at once, the supervisor ended with it, and its
// children (cmd.exe, two node.exe, copilot-runtime.exe) kept running, signed in with the owner's
// GitHub token, with the connection-token file left on disk. Since then every script that starts
// a host installs this guard right after its run folder exists:
//
// - `uncaughtException`, `unhandledRejection`, SIGINT, SIGTERM and SIGBREAK run ctx.cleanup() once
//   and then exit non-zero (1, or 130 for a signal; a second signal ends at once after the
//   synchronous stop);
// - ctx.cleanup() drops the GitHub token and the account label (ctx.secretDroppers), stops the host
//   through C1's stop (ctx.emergencyStop: the supervisor by PID, then every recorded process of the
//   tree by PID, verified, token file deleted), runs the synchronous stop as a second net, writes
//   `cleanup.json` (reason, the error's first line, what was stopped) and then the script's own
//   finish (session record, safety after, run.json, checks.json, token scans);
// - a watchdog ends a cleanup that hangs, after the synchronous stop;
// - on `exit`, if the host was not stopped, the synchronous stop runs (ends the recorded tree by
//   PID, deletes the token file) and the secrets are dropped.
//
// What no handler can cover (the runner killed hard, for example by Task Manager): the next start
// finds processes left in our own host folder and ends them by PID (endLeftoverHosts in
// lib/host.mjs, check -c1-leftover-host), and the host's --idle-timeout backstop ends a host that
// no client reaches.
import { redact } from './evidence.mjs';
import { firstLine } from './runner.mjs';

export const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGBREAK'];

/**
 * Installs the guard for ctx. `finish(rec)` writes the script's own records and returns its exit
 * code; the guard exits with that code if it is non-zero, otherwise with 1 (130 for a signal).
 * Returns { uninstall }.
 */
export function installRunGuard(ctx, { script, prefix, finish = async () => 1, watchdogMs = 180_000, exit = (code) => process.exit(code) } = {}) {
  ctx.secretDroppers ??= [];
  ctx.dropSecrets = () => {
    let n = 0;
    for (const drop of ctx.secretDroppers.splice(0)) {
      try {
        drop();
        n += 1;
      } catch {
        // dropping must never fail the cleanup
      }
    }
    return n;
  };
  let running = null;

  const stopSync = () => {
    try {
      ctx.dropSecrets();
    } catch {
      // ignore
    }
    try {
      return ctx.hostGuard?.stopSync?.() ?? null;
    } catch (e) {
      return { error: firstLine(e) };
    }
  };

  ctx.cleanup = (reason, error = null, { signal = null } = {}) => {
    if (running) return running;
    running = (async () => {
      const rec = { reason, startedAt: new Date().toISOString(), error: error ? redact(firstLine(error)) : null, signal };
      console.error(`\n${script}: ${reason}${rec.error ? `: ${rec.error}` : ''}. Cleaning up: secrets dropped, host tree ended by PID, token file deleted.`);
      const watchdog = setTimeout(() => {
        console.error(`${script}: the cleanup did not finish within ${Math.round(watchdogMs / 1000)} s; ending the recorded host tree synchronously and exiting.`);
        stopSync();
        exit(1);
      }, watchdogMs);
      watchdog.unref();
      ctx.errors?.push({ step: 'runner', error: `${reason}${rec.error ? `: ${rec.error}` : ''}` });
      ctx.check?.(`${prefix}-S-runner-end`, 'the run ends through its own steps, not through an uncaught error, an unhandled rejection or a signal', `${reason}${rec.error ? `: ${rec.error}` : ''}; cleanup ran (cleanup.json)`, false, 'cleanup.json');
      rec.secretsDropped = ctx.dropSecrets();
      // disposeSession on our session first, if one exists and the host still answers (bounded).
      if (ctx.preStop) {
        rec.preStop = await Promise.race([
          ctx.preStop().then((r) => r ?? 'done', (e) => `failed: ${redact(firstLine(e))}`),
          new Promise((r) => setTimeout(() => r('timed out after 10 s'), 10_000).unref()),
        ]);
      }
      try {
        const stop = await ctx.emergencyStop?.(reason);
        rec.stop = stop ? { supervisorAlreadyExited: stop.alreadyExited, taskkillExitCode: stop.taskkillExitCode ?? null, recorded: (stop.treeBefore ?? []).map(({ pid, name, via }) => ({ pid, name, via })), endedByPid: stop.killedByPid ?? [], stillAlive: stop.stillAlive ?? [], leftInFolder: stop.leftInFolder ?? [], tokenFileDeleted: stop.tokenFileDeleted ?? null } : 'no host was started';
      } catch (e) {
        rec.stopError = redact(firstLine(e));
      }
      // Second net: the recorded tree, synchronously (a no-op when the stop above verified it).
      rec.syncStop = stopSync();
      rec.finishedAt = new Date().toISOString();
      try {
        ctx.out?.writeJson('cleanup.json', rec);
      } catch {
        // evidence is best effort here
      }
      let code = 1;
      try {
        code = (await finish(rec)) || 1;
      } catch (e) {
        console.error(`${script}: writing the run records failed: ${firstLine(e)}`);
      }
      clearTimeout(watchdog);
      return signal ? 130 : code;
    })();
    return running;
  };

  const onFatal = (kind) => (err) => {
    ctx.cleanup(kind, err ?? new Error(kind)).then((code) => exit(code), () => exit(1));
  };
  const onUncaught = onFatal('uncaught exception');
  const onRejection = onFatal('unhandled rejection');
  const onSignal = (sig) => {
    if (running) {
      console.error(`${script}: ${sig} again; ending the host tree now.`);
      stopSync();
      exit(130);
      return;
    }
    ctx.cleanup(`signal ${sig}`, null, { signal: sig }).then(() => exit(130), () => exit(130));
  };
  const onExit = () => {
    if (ctx.hostGuard && !ctx.hostGuard.stopped) stopSync();
    else ctx.dropSecrets?.();
  };
  process.on('uncaughtException', onUncaught);
  process.on('unhandledRejection', onRejection);
  for (const s of SIGNALS) process.on(s, onSignal);
  process.on('exit', onExit);
  return {
    uninstall() {
      process.off('uncaughtException', onUncaught);
      process.off('unhandledRejection', onRejection);
      for (const s of SIGNALS) process.off(s, onSignal);
      process.off('exit', onExit);
    },
  };
}
