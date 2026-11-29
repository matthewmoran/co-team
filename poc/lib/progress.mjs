// Progress lines for long waits. The owner watches the runner's terminal; in run
// 20261129T193715Z-P0-8 the runner waited more than three minutes for `session/ready` and printed
// nothing, so nobody could tell whether it was stuck. Rule since then: whenever the runner waits
// more than 10 s for anything (the host's readiness, the token bridge, the model list, an answer
// from the host, a turn), it prints one short line about every 15 s saying what it waits for, for
// how long so far and, when known, for how long at most.
//
// Nothing here changes what the runner waits for or how long; it only reports.

/** First line after this long, then one line per interval. */
export const PROGRESS_AFTER_MS = 10_000;
export const PROGRESS_EVERY_MS = 15_000;

const seconds = (ms) => Math.round(ms / 1000);

/**
 * Starts reporting a wait. `what` is a short phrase ("the host's answer to createSession"), or a
 * function returning one, so a line can say what has changed meanwhile. `maxMs` is the wait's
 * bound, when it has one. Returns { stop(), lines } (lines: how many were printed).
 */
export function reportWait(what, { maxMs = null, afterMs = PROGRESS_AFTER_MS, everyMs = PROGRESS_EVERY_MS, print = (l) => console.log(l), now = Date.now } = {}) {
  const started = now();
  const state = { lines: 0, stopped: false };
  let interval = null;
  const line = () => {
    if (state.stopped) return;
    let text;
    try {
      text = typeof what === 'function' ? what() : what;
    } catch {
      text = 'the current step';
    }
    state.lines += 1;
    print(`  ... waiting for ${text}: ${seconds(now() - started)} s so far${maxMs ? ` (at most ${seconds(maxMs)} s)` : ''}`);
  };
  const first = setTimeout(() => {
    line();
    interval = setInterval(line, everyMs);
    interval.unref?.();
  }, afterMs);
  first.unref?.();
  return {
    stop() {
      state.stopped = true;
      clearTimeout(first);
      clearInterval(interval);
      return state.lines;
    },
    get lines() {
      return state.lines;
    },
  };
}

/** Awaits `promise` while reporting the wait (see reportWait). Rejections pass through. */
export async function withProgress(what, promise, options = {}) {
  const r = reportWait(what, options);
  try {
    return await promise;
  } finally {
    r.stop();
  }
}

/**
 * Wraps the instance's `request` so that every request the host takes more than 10 s to answer is
 * reported (initialize, subscribe, authenticate, createSession, listSessions, disposeSession and
 * the rest go through it; AhpClient's own helpers call `this.request`). `describe(method, params)`
 * may name the channel. Returns the client.
 */
export function reportSlowRequests(client, { maxMs = null, print, afterMs, everyMs, describe = (method, params) => `the host's answer to ${method}${params?.channel && params.channel !== 'ahp-root://' ? ` (${params.channel})` : ''}` } = {}) {
  if (client.__coteamProgress) return client;
  const original = client.request.bind(client);
  const timing = { ...(afterMs != null ? { afterMs } : {}), ...(everyMs != null ? { everyMs } : {}), ...(print ? { print } : {}) };
  client.request = (method, params) => withProgress(describe(method, params), original(method, params), { maxMs, ...timing });
  Object.defineProperty(client, '__coteamProgress', { value: true });
  return client;
}
