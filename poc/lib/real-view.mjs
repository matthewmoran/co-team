// Whether this process sees the machine's real %LOCALAPPDATA% or a packaged app's private copy.
//
// Finding of 2026-11-29: the orchestrating agent's shell runs inside the Claude desktop app, a
// packaged Windows app. Windows redirects what such a process (and the processes it starts) writes
// under %LOCALAPPDATA% into the package's private copy,
// %LOCALAPPDATA%\Packages\<package>\LocalCache\Local\... From the owner's own terminal
// %LOCALAPPDATA%\co-team did not exist, while the agent's shell saw %LOCALAPPDATA%\co-team\poc\hosts
// with 627 MB in it; %USERPROFILE% paths were the same in both views. So runs P0-1 to P0-5 kept
// their machine-local state in the private copy, and run P0-6 (started from the owner's terminal)
// was the first in the real location.
//
// The test that decides it is behavioural: write a probe file into our machine-local folder and
// look for it in every package's private copy. If it lands there, the writes are redirected. A
// package-identity check is not enough: GetCurrentPackageFullName returned "no package" (15700) in
// a PowerShell started from that same redirected shell (checked 2026-11-29), and an ancestor
// running from WindowsApps is not a sign either (a terminal may break away from its package).
//
// Real host starts refuse to run in the redirected view (liveGates in lib/c1.mjs); the self-test
// and dry runs, which start no host, are allowed there.
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { LOCALAPPDATA, LOCAL_POC_DIR } from './paths.mjs';

/**
 * Writes a probe file into `probeDir` (under `localAppData`), looks for it under every
 * `<packagesDir>\<package>\LocalCache\Local\<same relative path>`, and removes it. Returns
 * { redirected: true|false|null, packages, privateCopies, error? }. `privateCopies` lists the
 * packages whose private copy holds a `co-team` folder (information for the owner; not a refusal
 * reason, because the real view sees those folders too).
 */
export function detectRedirectedView({ localAppData = LOCALAPPDATA, probeDir = LOCAL_POC_DIR, packagesDir = path.join(localAppData, 'Packages') } = {}) {
  const rel = path.relative(localAppData, probeDir);
  const packageDirs = (() => {
    try {
      return readdirSync(packagesDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
    } catch {
      return [];
    }
  })();
  const privateCopies = packageDirs.filter((d) => existsSync(path.join(packagesDir, d, 'LocalCache', 'Local', 'co-team')));
  const name = `.view-probe-${randomBytes(6).toString('hex')}`;
  const probe = path.join(probeDir, name);
  try {
    mkdirSync(probeDir, { recursive: true });
    writeFileSync(probe, 'co-team PoC: which view of %LOCALAPPDATA% does this process see? Deleted at once.\n');
  } catch (e) {
    return { redirected: null, packages: [], privateCopies, error: `the probe could not be written (${e.code ?? 'error'})` };
  }
  try {
    const packages = rel.startsWith('..') || path.isAbsolute(rel) ? [] : packageDirs.filter((d) => existsSync(path.join(packagesDir, d, 'LocalCache', 'Local', rel, name)));
    return { redirected: packages.length > 0, packages, privateCopies };
  } finally {
    rmSync(probe, { force: true });
  }
}

/** The refusal text for a real host start in the redirected view. */
export function redirectedViewReason(view) {
  if (view.redirected === null) return `cannot tell which view of %LOCALAPPDATA% this process sees: ${view.error}`;
  return `this process sees a packaged app's private copy of %LOCALAPPDATA% (writes land in %LOCALAPPDATA%\\Packages\\${view.packages.join(', ')}\\LocalCache\\Local\\), not the real folder: a real host start is launched in the owner's own terminal, never from an agent's shell inside a packaged app (the self-test and dry runs are allowed here)`;
}
