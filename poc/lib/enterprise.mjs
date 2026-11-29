// The enterprise account binding on the runner side (2026-11-29, owner approval: support for the
// job's Enterprise seat, locked until the owner fills in the machine-local details). It runs on the
// work computer only: a computer is set up for one account (lib/machine.mjs), and the owner's
// personal computer never runs this binding.
//
// - The lock: the binding runs only when %LOCALAPPDATA%\co-team\poc\enterprise\binding.json exists
//   and is complete (token-bridge/binding.js validateBinding). No environment variable or flag of
//   ours relocates the file, and a real run also refuses when %LOCALAPPDATA% is not the profile's
//   own folder (so the lock cannot be satisfied by pointing LOCALAPPDATA at another folder). The
//   self-test reaches the logic by calling functions with an injected directory.
// - Identifiers: the work login and every `privateNames` entry are registered with the redactor
//   (lib/evidence.mjs registerIdentifier) as soon as the file is read, whether or not it is
//   complete; the redactor also catches their hex and base64 forms.
// - Evidence: enterprise runs write under poc\evidence-private\enterprise\ (same layout as
//   poc\evidence\), which poc\.gitignore ignores; the runner checks that with `git check-ignore`
//   before writing anything and refuses otherwise. The ledger there has its own total and the
//   ceiling from `creditCeiling`; the personal ledger never counts enterprise runs and vice versa.
import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import bindingLib from '../token-bridge/binding.js';
import { registerIdentifier, registerPrivateName } from './evidence.mjs';
import { run } from './exec.mjs';
import { LOCALAPPDATA, POC_DIR } from './paths.mjs';

export const ENTERPRISE_BINDING_FILE = bindingLib.bindingFilePath(LOCALAPPDATA);
export const EVIDENCE_PRIVATE_ROOT = path.join(POC_DIR, 'evidence-private');
export const EVIDENCE_PRIVATE_DIR = path.join(EVIDENCE_PRIVATE_ROOT, 'enterprise');
/** The machine setup writes the binding file (it asks the work account's questions on a computer set up for it). */
export const SETUP_COMMAND = bindingLib.SETUP_MACHINE_COMMAND;

/** Registers every login and private name a binding file holds, valid or not (they must never reach evidence). */
function registerFromFile(file) {
  try {
    const obj = JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, ''));
    if (typeof obj?.login === 'string') registerIdentifier(obj.login);
    if (Array.isArray(obj?.privateNames)) for (const n of obj.privateNames) if (typeof n === 'string') registerPrivateName(n.trim());
  } catch {
    // nothing readable to register
  }
}

/**
 * Reads the enterprise binding file under `localAppData` (the real %LOCALAPPDATA% unless a test
 * injects another). Returns bindingLib.readBindingFile's result: { ok, binding, missing, invalid,
 * notBuilt, reasons, file, exists }. Reasons name fields, never values.
 */
export function readEnterpriseBinding({ localAppData = LOCALAPPDATA } = {}) {
  const file = bindingLib.bindingFilePath(localAppData);
  if (existsSync(file)) registerFromFile(file);
  return bindingLib.readBindingFile(file);
}

/** True when %LOCALAPPDATA% is the profile's own `AppData\Local` (a real run reads the binding only from there). */
export function localAppDataIsTheProfiles(localAppData = process.env.LOCALAPPDATA, home = os.homedir()) {
  if (!localAppData) return false;
  return path.resolve(localAppData).toLowerCase() === path.resolve(home, 'AppData', 'Local').toLowerCase();
}

/** The account guard's expectation from a complete binding (the expected-login file is the personal binding's). */
export function expectationFromBinding(b) {
  if (!b.ok) return { ok: false, login: null, source: 'enterprise binding file', file: b.file, fileExists: b.exists, reasons: b.reasons, binding: 'enterprise', accountKind: null };
  return { ok: true, login: b.binding.login, source: 'enterprise binding file', file: b.file, fileExists: true, reasons: [], binding: 'enterprise', accountKind: b.binding.accountKind };
}

/** A login as the enterprise binding's terminal shows it (lib/account-guard.mjs). */
export { maskLogin } from './account-guard.mjs';

/**
 * Whether git ignores the private evidence folder: `git check-ignore` on a probe path inside it,
 * and nothing under it tracked. Read-only. Returns { ok, reason }. Anything git cannot say refuses.
 */
export function checkPrivateEvidenceIgnored({ repoDir = POC_DIR, dir = EVIDENCE_PRIVATE_DIR } = {}) {
  const rel = path.relative(repoDir, path.join(dir, '.coteam-ignore-probe')).split(path.sep).join('/');
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return { ok: false, reason: 'the private evidence folder is not inside the clone; run the scripts from a git clone of the repository' };
  const ci = run('git', ['-C', repoDir, 'check-ignore', '-q', '--', rel]);
  if (ci.error) return { ok: false, reason: `git cannot say whether the private evidence folder is ignored (${ci.error}); install git so that git --version works, and run from a git clone of the repository` };
  if (ci.status === 1) return { ok: false, reason: 'git does not ignore the private evidence folder; poc/.gitignore must list evidence-private/ (restore it with git checkout -- poc/.gitignore)' };
  if (ci.status !== 0) return { ok: false, reason: `git cannot say whether the private evidence folder is ignored (git check-ignore exit ${ci.status}); run from a git clone of the repository, not from a copied folder` };
  const dirRel = path.relative(repoDir, dir).split(path.sep).join('/');
  const tracked = run('git', ['-C', repoDir, 'ls-files', '--', dirRel]);
  if (!tracked.ok) return { ok: false, reason: `git cannot say whether files under the private evidence folder are tracked (git ls-files exit ${tracked.status}); run from a git clone of the repository` };
  if (tracked.stdout.trim()) return { ok: false, reason: 'files under the private evidence folder are tracked by git; take them out of the index with git rm -r --cached poc/evidence-private and never commit them' };
  return { ok: true, reason: 'ignored by git, nothing under it tracked' };
}

/** What a dry run may say about the binding: fields and their state, never values. */
export function describeBinding(b) {
  if (!b.ok) return [`enterprise binding: LOCKED: ${b.reasons.join('; ')}`, `  fix: run ${SETUP_COMMAND} in your own terminal on this computer (it asks one question at a time and prints only which fields were set)`];
  const x = b.binding;
  return [
    'enterprise binding: complete (values not shown)',
    `  login set (${x.accountKind === 'managed-user' ? 'an Enterprise Managed User login on github.com' : 'an ordinary github.com login'}); employerApproval approved (date and note recorded); creditCeiling set; privateNames: ${x.privateNames.length} ${x.privateNames.length === 1 ? 'name' : 'names'}; expectedQuota ${x.expectedQuota ? 'set: compared with the first snapshot of every run' : 'not set: discovery mode after the first turn (recorded, inconclusive, no further turn)'}`,
  ];
}
