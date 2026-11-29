// Running local commands and finding programs on PATH, with no extra dependencies.
import { spawnSync } from 'node:child_process';
import { statSync } from 'node:fs';
import path from 'node:path';

const TIMEOUT_MS = 120_000;

function toResult(r) {
  return {
    ok: !r.error && r.status === 0,
    status: r.status,
    stdout: String(r.stdout ?? ''),
    stderr: String(r.stderr ?? ''),
    error: r.error ? (r.error.code ?? r.error.message) : null,
  };
}

/** Runs an executable directly, without a shell. */
export function run(file, args = [], options = {}) {
  return toResult(spawnSync(file, args, { encoding: 'utf8', windowsHide: true, timeout: TIMEOUT_MS, ...options }));
}

/**
 * Runs a Windows .cmd launcher such as code.cmd or npm.cmd. Node refuses to spawn these
 * without a shell, so the fixed command line goes through cmd.exe. Arguments are not
 * quoted, so only plain words are accepted.
 */
export function runLauncher(file, args = [], options = {}) {
  if (!/\.(cmd|bat)$/i.test(file)) return run(file, args, options);
  for (const arg of args) {
    if (!/^[\w.:=/-]+$/.test(arg)) throw new Error(`refusing launcher argument with special characters: ${arg}`);
  }
  const line = `"${file}" ${args.join(' ')}`;
  return toResult(spawnSync(line, { shell: true, encoding: 'utf8', windowsHide: true, timeout: TIMEOUT_MS, ...options }));
}

/** Every match for a command name on PATH, in PATH order, trying PATHEXT and then .ps1. */
export function findOnPath(name) {
  const exts = (process.env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean);
  if (!exts.some((e) => e.toLowerCase() === '.ps1')) exts.push('.PS1');
  const dirs = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean);
  const matches = [];
  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = path.join(dir.replace(/^"|"$/g, ''), name + ext);
      try {
        if (statSync(candidate).isFile() && !matches.some((m) => m.toLowerCase() === candidate.toLowerCase())) {
          matches.push(candidate);
        }
      } catch {
        // not here
      }
    }
  }
  return matches;
}
