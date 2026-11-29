// Account bindings of the proof of concept and the machine-local enterprise binding file
// (2026-11-29, owner approval: support for the job's Enterprise seat, locked until the owner fills
// in the machine-local details). Shared by the bridge extension (extension.js, rendezvous.js), the
// runner (poc/lib/enterprise.mjs, poc/lib/account-guard.mjs) and the machine setup
// (poc/tools/setup-machine.mjs); CommonJS and free of the `vscode` module.
//
// Bindings (one per computer: see "one machine, one account" below):
//   individual  the owner's personal GitHub account on Copilot Pro; its expected login is one line
//               in %LOCALAPPDATA%\co-team\poc\expected-github-login.txt (unchanged since 2026-11-29)
//   enterprise  the owner's work GitHub account on the job's Enterprise seat, on the work computer;
//               everything about it comes from %LOCALAPPDATA%\co-team\poc\enterprise\binding.json,
//               which the owner writes with the machine setup there. Without a complete file the
//               binding is locked.
//
// The binding file holds: `login` (the work GitHub login), `accountKind` (`github.com` for an
// ordinary login, `managed-user` for an Enterprise Managed User on github.com; `ghe.com` and
// `enterprise-server` are recognised and refused as not built yet), `employerApproval`
// ({ approved: true, date, note }: the employer approved running this tool, its VS Code Server
// component included, against the work Copilot seat), `creditCeiling` (a positive number of
// credits, no default), `privateNames` (organization, enterprise and internal host names to keep
// out of evidence; may be empty) and, once the operator has reviewed a first real snapshot,
// `expectedQuota` ({ entitlementRequests, isUnlimitedEntitlement, overageAllowedWithExhaustedQuota? }
// of `premium_interactions`). Messages name fields, never their values.
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const BINDINGS = Object.freeze(['individual', 'enterprise']);
/** Account kinds of the enterprise binding: built, or recognised and refused. */
const ACCOUNT_KINDS = Object.freeze({ 'github.com': 'built', 'managed-user': 'built', 'ghe.com': 'not built yet', 'enterprise-server': 'not built yet' });
/** A github.com login: letters, digits and single hyphens, at most 39 characters (Unverified: not researched). */
const LOGIN_SHAPE = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
/**
 * An Enterprise Managed User login on github.com: a handle, an underscore and the enterprise's short
 * code (the shape GitHub's documentation describes for managed users; Unverified: not researched in
 * this project's notes; a wrong assumption fails safe, the guard then refuses).
 */
const MANAGED_USER_SHAPE = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}_[A-Za-z0-9]{1,39}$/;
const REQUIRED_FIELDS = Object.freeze(['login', 'accountKind', 'employerApproval', 'creditCeiling', 'privateNames']);
const ALL_FIELDS = Object.freeze([...REQUIRED_FIELDS, 'expectedQuota']);

const machineLocalDir = (localAppData) => path.join(String(localAppData ?? ''), 'co-team', 'poc');
const enterpriseDir = (localAppData) => path.join(machineLocalDir(localAppData), 'enterprise');
const bindingFilePath = (localAppData) => path.join(enterpriseDir(localAppData), 'binding.json');
const machineFilePath = (localAppData) => path.join(machineLocalDir(localAppData), 'machine.json');
const expectedLoginFilePath = (localAppData) => path.join(machineLocalDir(localAppData), 'expected-github-login.txt');

/** The one command that sets a computer up (prerequisites, demo repository, the account and its files). */
const SETUP_MACHINE_COMMAND = 'node poc\\tools\\setup-machine.mjs';
const MACHINE_KIND = 'coteam-poc-machine';
const MACHINE_VERSION = 1;
/** How the scripts name each binding to the owner. */
const ACCOUNT_LABEL = Object.freeze({ individual: 'personal (individual)', enterprise: 'work (enterprise)' });

// ---------------------------------------------------------------- one machine, one account
//
// The owner ruled on 2026-11-29 that the personal and the work account are never mixed on one
// computer: the tool is built with one and then used with the other. So a computer is set up for
// exactly one account: %LOCALAPPDATA%\co-team\poc\machine.json, written by
// the machine setup, says which. It is the default for --account, and a computer set up for one
// account refuses the other, flag or no flag (the runners and the bridge). A computer without the
// file counts as the personal machine it was before the file existed only when the personal
// expected-login file is there; otherwise it is not set up and nothing runs.

/**
 * Which account this computer is set up for. Returns { ok, account, source, file, notSetUp,
 * reason }: account `individual` or `enterprise`; reason (when not ok) is one sentence naming the
 * fix, never a value.
 */
function readMachineAccount(localAppData) {
  const file = machineFilePath(localAppData);
  let text;
  try {
    text = fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
  } catch (e) {
    if (!(e && e.code === 'ENOENT')) return { ok: false, account: null, source: 'machine.json', file, notSetUp: false, reason: `this computer's setting (${file}) could not be read (${(e && e.code) || 'error'}): run ${SETUP_MACHINE_COMMAND} again` };
    if (fs.existsSync(expectedLoginFilePath(localAppData))) return { ok: true, account: 'individual', source: 'no machine.json, but the personal expected-login file is there: a personal computer set up before machine.json existed', file, notSetUp: false, reason: null };
    return { ok: false, account: null, source: null, file, notSetUp: true, reason: `this computer is not set up: run ${SETUP_MACHINE_COMMAND}` };
  }
  let obj;
  try {
    obj = JSON.parse(text);
  } catch {
    return { ok: false, account: null, source: 'machine.json', file, notSetUp: false, reason: `this computer's setting (${file}) is not JSON: run ${SETUP_MACHINE_COMMAND} again` };
  }
  if (!obj || obj.kind !== MACHINE_KIND || !BINDINGS.includes(obj.account)) return { ok: false, account: null, source: 'machine.json', file, notSetUp: false, reason: `this computer's setting (${file}) does not name an account (individual or enterprise): run ${SETUP_MACHINE_COMMAND} again` };
  return { ok: true, account: obj.account, source: 'machine.json', file, notSetUp: false, reason: null };
}

/** The machine setting's content (no values of the account in it). */
const machineRecord = (account, now = new Date()) => ({ kind: MACHINE_KIND, version: MACHINE_VERSION, account, setAt: now.toISOString(), setBy: 'poc/tools/setup-machine.mjs' });

/**
 * The account a run uses: without a flag the computer's; with --account it must be the computer's.
 * Returns { ok, account, reason, machine }; the reason names the fix in one sentence.
 */
function resolveAccount(requested, machine) {
  if (!machine.ok) return { ok: false, account: null, reason: machine.reason, machine };
  if (requested && requested !== machine.account) {
    return { ok: false, account: null, machine, reason: `this computer is set up for the ${ACCOUNT_LABEL[machine.account]} account, so --account ${requested} is refused here: the ${ACCOUNT_LABEL[requested] ?? requested} account runs only on a computer set up for it (${SETUP_MACHINE_COMMAND} on that computer)` };
  }
  return { ok: true, account: machine.account, reason: null, machine };
}

/** The login shape for a binding and account kind. */
function loginShapeFor(binding, accountKind) {
  return binding === 'enterprise' && accountKind === 'managed-user' ? MANAGED_USER_SHAPE : LOGIN_SHAPE;
}

const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) && Number.isFinite(Date.parse(v));

/**
 * Validates a parsed binding object. Returns { ok, missing: [field], invalid: [{ field, why }],
 * notBuilt: kind | null, binding }. `why` never contains a value.
 */
function validateBinding(obj) {
  const missing = [];
  const invalid = [];
  let notBuilt = null;
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { ok: false, missing: [...REQUIRED_FIELDS], invalid: [], notBuilt, binding: null };
  for (const f of REQUIRED_FIELDS) if (obj[f] === undefined || obj[f] === null || obj[f] === '') missing.push(f);
  if (obj.accountKind !== undefined && obj.accountKind !== null && obj.accountKind !== '') {
    if (!Object.prototype.hasOwnProperty.call(ACCOUNT_KINDS, obj.accountKind)) invalid.push({ field: 'accountKind', why: `not one of ${Object.keys(ACCOUNT_KINDS).join(', ')}` });
    else if (ACCOUNT_KINDS[obj.accountKind] !== 'built') notBuilt = obj.accountKind;
  }
  if (typeof obj.login === 'string' && obj.login) {
    const kind = Object.prototype.hasOwnProperty.call(ACCOUNT_KINDS, obj.accountKind) ? obj.accountKind : 'github.com';
    if (!loginShapeFor('enterprise', kind).test(obj.login)) invalid.push({ field: 'login', why: kind === 'managed-user' ? 'not an Enterprise Managed User login (handle, underscore, short code)' : 'not a github.com login (letters, digits and single hyphens, at most 39 characters)' });
  } else if (obj.login !== undefined && obj.login !== null && obj.login !== '') invalid.push({ field: 'login', why: 'not a string' });
  const ea = obj.employerApproval;
  if (ea !== undefined && ea !== null && ea !== '') {
    if (typeof ea !== 'object' || Array.isArray(ea)) invalid.push({ field: 'employerApproval', why: 'not an object { approved, date, note }' });
    else {
      if (ea.approved !== true) invalid.push({ field: 'employerApproval.approved', why: 'not true' });
      if (!isDate(ea.date)) invalid.push({ field: 'employerApproval.date', why: 'not a date (YYYY-MM-DD)' });
      if (ea.note !== undefined && typeof ea.note !== 'string') invalid.push({ field: 'employerApproval.note', why: 'not a string' });
    }
  }
  if (obj.creditCeiling !== undefined && obj.creditCeiling !== null && obj.creditCeiling !== '' && !(typeof obj.creditCeiling === 'number' && Number.isFinite(obj.creditCeiling) && obj.creditCeiling > 0)) {
    invalid.push({ field: 'creditCeiling', why: 'not a positive number' });
  }
  if (obj.privateNames !== undefined && obj.privateNames !== null && obj.privateNames !== '') {
    if (!Array.isArray(obj.privateNames)) invalid.push({ field: 'privateNames', why: 'not a list' });
    else if (!obj.privateNames.every((n) => typeof n === 'string' && n.trim().length >= 2 && n.length <= 200 && !/[\r\n]/.test(n))) invalid.push({ field: 'privateNames', why: 'every entry must be a name of 2 to 200 characters on one line' });
  }
  if (obj.expectedQuota !== undefined) {
    const q = obj.expectedQuota;
    if (!q || typeof q !== 'object' || Array.isArray(q)) invalid.push({ field: 'expectedQuota', why: 'not an object' });
    else {
      if (!(typeof q.entitlementRequests === 'number' && Number.isFinite(q.entitlementRequests))) invalid.push({ field: 'expectedQuota.entitlementRequests', why: 'not a number' });
      if (typeof q.isUnlimitedEntitlement !== 'boolean') invalid.push({ field: 'expectedQuota.isUnlimitedEntitlement', why: 'not true or false' });
      if (q.overageAllowedWithExhaustedQuota !== undefined && typeof q.overageAllowedWithExhaustedQuota !== 'boolean') invalid.push({ field: 'expectedQuota.overageAllowedWithExhaustedQuota', why: 'not true or false' });
    }
  }
  const ok = missing.length === 0 && invalid.length === 0 && !notBuilt;
  return {
    ok, missing, invalid, notBuilt,
    binding: ok ? { login: obj.login, accountKind: obj.accountKind, employerApproval: { approved: true, date: obj.employerApproval.date, note: obj.employerApproval.note ?? '' }, creditCeiling: obj.creditCeiling, privateNames: obj.privateNames.map((n) => n.trim()), expectedQuota: obj.expectedQuota ?? null } : null,
  };
}

/** One sentence naming what is wrong (fields only, never values). */
function describeProblems(v, file) {
  const parts = [];
  if (v.exists === false) parts.push(`no binding file (${file}); every field is missing: ${REQUIRED_FIELDS.join(', ')}`);
  if (v.unreadable) parts.push(`the binding file could not be read or is not JSON (${v.unreadable})`);
  if (v.missing?.length && v.exists !== false) parts.push(`missing: ${v.missing.join(', ')}`);
  if (v.invalid?.length) parts.push(`invalid: ${v.invalid.map((i) => `${i.field} (${i.why})`).join(', ')}`);
  if (v.notBuilt) parts.push(`accountKind ${v.notBuilt}: not built yet (only github.com and managed-user are supported; the company's own GitHub address needs VS Code's github-enterprise provider, which the bridge refuses)`);
  return parts;
}

/** Reads and validates the binding file. Returns validateBinding's result plus { file, exists, unreadable, reasons }. */
function readBindingFile(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
  } catch (e) {
    const exists = !(e && e.code === 'ENOENT');
    const v = { ok: false, file, exists, unreadable: exists ? (e && e.code) || 'error' : null, missing: exists ? [] : [...REQUIRED_FIELDS], invalid: [], notBuilt: null, binding: null };
    return { ...v, reasons: describeProblems(v, file) };
  }
  let obj;
  try {
    obj = JSON.parse(text);
  } catch {
    const v = { ok: false, file, exists: true, unreadable: 'not JSON', missing: [], invalid: [], notBuilt: null, binding: null };
    return { ...v, reasons: describeProblems(v, file) };
  }
  const v = { ...validateBinding(obj), file, exists: true, unreadable: null };
  return { ...v, reasons: v.ok ? [] : describeProblems(v, file) };
}

/** Which fields a file sets (names and set or not set; for the setup helper's --show). */
function fieldsSet(obj) {
  return ALL_FIELDS.map((f) => ({ field: f, set: obj && obj[f] !== undefined && obj[f] !== null && obj[f] !== '' }));
}

module.exports = {
  BINDINGS,
  ACCOUNT_KINDS,
  LOGIN_SHAPE,
  MANAGED_USER_SHAPE,
  REQUIRED_FIELDS,
  ALL_FIELDS,
  machineLocalDir,
  enterpriseDir,
  bindingFilePath,
  machineFilePath,
  expectedLoginFilePath,
  SETUP_MACHINE_COMMAND,
  MACHINE_KIND,
  ACCOUNT_LABEL,
  readMachineAccount,
  machineRecord,
  resolveAccount,
  loginShapeFor,
  validateBinding,
  describeProblems,
  readBindingFile,
  fieldsSet,
};
