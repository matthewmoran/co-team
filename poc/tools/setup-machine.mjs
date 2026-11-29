#!/usr/bin/env node
// Sets this computer up for the proof of concept, for exactly one account (2026-11-29; the owner's
// ruling: the personal and the work account are never mixed on one computer, and the tool is built
// with one and then used with the other).
//
//   node poc\tools\setup-machine.mjs          check the prerequisites, create the demo repository
//                                             if it is missing, ask which account this computer is
//                                             for and that account's questions, write the files
//   node poc\tools\setup-machine.mjs --show   which files and fields are set (never their values)
//
// It never installs anything and never uses the network. It asks one plain question at a time,
// never prints an answer back (logins and names are masked while typed in a terminal; piped
// answers are not echoed), and ends by printing the next command to run.
//
// What it writes, all under %LOCALAPPDATA%\co-team\poc\ (outside the repository):
//   machine.json                     which account this computer is for (individual | enterprise)
//   expected-github-login.txt        personal: the personal GitHub login (one line)
//   enterprise\binding.json          work: login, accountKind, employerApproval, creditCeiling,
//                                    privateNames (and expectedQuota once a run has recorded it)
// and, for the work account, the empty private ledger poc\evidence-private\enterprise\ledger.json
// (inside the clone, ignored by git; checked with git check-ignore before anything is written).
//
// A computer already set up for one account is never switched by this script: it says which
// files the owner would have to delete by hand. Exit codes: 0 saved (or --show); 2 stopped,
// nothing written (a prerequisite missing, an answer refused, the other account); 1 an error;
// 130 cancelled.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import bindingLib from '../token-bridge/binding.js';
import { generateDemoRepo } from '../demo/generate.mjs';
import { liveGates } from '../lib/c1.mjs';
import { EVIDENCE_PRIVATE_DIR, checkPrivateEvidenceIgnored, localAppDataIsTheProfiles } from '../lib/enterprise.mjs';
import { run } from '../lib/exec.mjs';
import { resolveVscode } from '../lib/host.mjs';
import { createEmptyLedger, ledgerFile } from '../lib/ledger.mjs';
import { DEMO_REPO_DIR, LOCALAPPDATA, POC_DIR } from '../lib/paths.mjs';
import { detectRedirectedView, redirectedViewReason } from '../lib/real-view.mjs';

const SCRIPT = 'setup-machine.mjs';
const { ACCOUNT_LABEL, LOGIN_SHAPE } = bindingLib;
const LOCAL = '%LOCALAPPDATA%\\co-team\\poc';
const NEXT_COMMANDS = ['node poc\\preflight\\p0-step8.mjs --sign-in-only --dry-run', 'node poc\\preflight\\p0-step8.mjs --sign-in-only'];
const MIN_NODE = [22, 12];
const TRIES = 3;

/** A stop with an exit code; its message is shown as it is (no values in it). */
class SetupStop extends Error {
  constructor(message, code = 2) {
    super(message);
    this.code = code;
  }
}

// ---------------------------------------------------------------- questions

/** One line from a terminal in raw mode; masked characters are echoed as '*'. */
function askRaw(question, { input, output, mask }) {
  return new Promise((resolve, reject) => {
    output.write(question);
    let buf = '';
    const wasRaw = Boolean(input.isRaw);
    input.setRawMode(true);
    input.setEncoding('utf8');
    input.resume();
    const cleanup = () => {
      input.removeListener('data', onData);
      input.setRawMode(wasRaw);
      input.pause();
    };
    function onData(chunk) {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') {
          cleanup();
          output.write('\n');
          resolve(buf);
          return;
        }
        if (ch === '\u0003') {
          cleanup();
          output.write('\n');
          reject(new SetupStop('cancelled (Ctrl+C); nothing was written', 130));
          return;
        }
        if (ch === '\u007f' || ch === '\b') {
          if (buf.length) {
            buf = buf.slice(0, -1);
            output.write('\b \b');
          }
          continue;
        }
        if (ch < ' ') continue;
        buf += ch;
        output.write(mask ? '*' : ch);
      }
    }
    input.on('data', onData);
  });
}

/**
 * Asks one question at a time: in a terminal with raw input (masked when asked), otherwise from
 * piped lines (never echoed). The answer is trimmed.
 */
export function makePrompter({ input = process.stdin, output = process.stdout } = {}) {
  if (input.isTTY && typeof input.setRawMode === 'function') {
    return { tty: true, ask: async (q, { mask = false } = {}) => (await askRaw(q, { input, output, mask })).trim(), close() {} };
  }
  const rl = readline.createInterface({ input, terminal: false, crlfDelay: Infinity });
  const lines = [];
  const waiters = [];
  let ended = false;
  let first = true;
  rl.on('line', (l) => {
    let line = l.replace(/\r$/, '');
    if (first) line = line.replace(/^﻿/, '');
    first = false;
    const w = waiters.shift();
    if (w) w.resolve(line);
    else lines.push(line);
  });
  rl.on('close', () => {
    ended = true;
    for (const w of waiters.splice(0)) w.reject(new SetupStop('the answers ended before every question was answered; nothing was written'));
  });
  return {
    tty: false,
    ask(q) {
      output.write(q);
      const answered = (l) => {
        output.write('\n');
        return l.trim();
      };
      if (lines.length) return Promise.resolve(answered(lines.shift()));
      if (ended) return Promise.reject(new SetupStop('the answers ended before every question was answered; nothing was written'));
      return new Promise((resolve, reject) => waiters.push({ resolve: (l) => resolve(answered(l)), reject }));
    },
    close() {
      rl.close();
    },
  };
}

/** Asks until `check(answer)` returns { ok, value } or TRIES answers were refused. */
async function askValid(p, out, question, check, { mask = false } = {}) {
  for (let i = 1; i <= TRIES; i += 1) {
    const r = check(await p.ask(question, { mask }));
    if (r.ok) return r.value;
    out(`  ${r.why}${i < TRIES ? ' Please try again.' : ''}`);
  }
  throw new SetupStop(`no usable answer after ${TRIES} tries; nothing was written`);
}

// ---------------------------------------------------------------- prerequisites

const nodeOk = (version = process.versions.node) => {
  const [maj, min] = version.split('.').map(Number);
  return maj > MIN_NODE[0] || (maj === MIN_NODE[0] && min >= MIN_NODE[1]);
};

/** The fix for a VS Code gate reason (lib/c1.mjs liveGates), in one sentence. */
function vscodeFix(reason) {
  if (/not on PATH/.test(reason)) return 'install VS Code 1.148.0 or later from https://code.visualstudio.com with "Add to PATH" ticked, then open a new terminal so that code --version works';
  if (/outside VS Code/.test(reason)) return 'run the setup and the runners in a terminal outside VS Code (Windows Terminal or PowerShell)';
  if (/1\.148\.0 or later/.test(reason)) return 'update VS Code (Help > Check for Updates, or reinstall from https://code.visualstudio.com), then open a new terminal';
  if (/staged update copy/.test(reason)) return 'finish the pending VS Code update (restart VS Code once), then run the setup again';
  if (/packaged app/.test(reason)) return 'run it from your own terminal (Windows Terminal or PowerShell), not from an agent\'s shell inside an app';
  return 'see the message; the runners refuse until it is fixed';
}

/** The default prerequisite checks. Returns [{ what, ok, fix }]; reads and runs `--version`-style commands only. */
export function checkPrerequisites({ repoDir = path.dirname(POC_DIR), pocDir = POC_DIR } = {}) {
  const out = [];
  out.push({ what: `Node.js ${MIN_NODE.join('.')} or later`, ok: nodeOk(), fix: 'install Node.js 22 LTS from https://nodejs.org (or: winget install OpenJS.NodeJS.LTS), then open a new terminal' });
  const git = run('git', ['--version']);
  out.push({ what: 'git on PATH', ok: git.ok, fix: 'install Git for Windows from https://git-scm.com (or: winget install Git.Git), then open a new terminal' });
  if (git.ok) {
    const clone = run('git', ['-C', repoDir, 'rev-parse', '--show-toplevel']);
    out.push({ what: 'the repository is a git clone', ok: clone.ok, fix: 'get the repository with git clone, not as a copied or downloaded folder, and run the setup from the clone' });
  }
  let installed = null;
  let wanted = null;
  try {
    wanted = JSON.parse(readFileSync(path.join(pocDir, 'package.json'), 'utf8')).dependencies?.['@microsoft/agent-host-protocol'] ?? null;
    installed = JSON.parse(readFileSync(path.join(pocDir, 'node_modules', '@microsoft', 'agent-host-protocol', 'package.json'), 'utf8')).version;
  } catch {
    // not installed
  }
  out.push({ what: 'npm ci --ignore-scripts done in poc\\', ok: Boolean(installed) && installed === wanted, fix: 'in the poc folder run: npm ci --ignore-scripts' });
  const gates = liveGates(resolveVscode());
  if (gates.reasons.length) for (const r of gates.reasons) out.push({ what: `VS Code: ${r}`, ok: false, fix: vscodeFix(r) });
  else out.push({ what: `VS Code ${gates.version?.version ?? ''} on PATH as code; code agent host --help shows the flags the runners need`, ok: true, fix: null });
  return out;
}

// ---------------------------------------------------------------- files

const writeAtomic = (file, text) => {
  mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, text, 'utf8');
  renameSync(tmp, file);
};

const readJson = (file) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, ''));
  } catch {
    return null;
  }
};

/** The quota shape the newest discovery run on this computer recorded (session.json#planAfterTurn), or null. */
export function latestDiscoveredQuota(evidenceDir = EVIDENCE_PRIVATE_DIR) {
  try {
    const dir = path.join(evidenceDir, 'preflight');
    for (const runId of readdirSync(dir).sort().reverse()) {
      const p = readJson(path.join(dir, runId, 'session.json'))?.planAfterTurn;
      if (p?.mode === 'discovery' && p.shape && typeof p.shape.entitlementRequests === 'number' && typeof p.shape.isUnlimitedEntitlement === 'boolean') {
        return { runId, quota: { entitlementRequests: p.shape.entitlementRequests, isUnlimitedEntitlement: p.shape.isUnlimitedEntitlement, ...(typeof p.shape.overageAllowedWithExhaustedQuota === 'boolean' ? { overageAllowedWithExhaustedQuota: p.shape.overageAllowedWithExhaustedQuota } : {}) } };
      }
    }
  } catch {
    // no runs yet
  }
  return null;
}

/** Field names and whether they are set, for --show and the end of a setup. Never values. */
function showLines(localAppData, privateDir) {
  const machine = bindingLib.readMachineAccount(localAppData);
  const lines = [];
  lines.push(`This computer: ${machine.ok ? `set up for the ${ACCOUNT_LABEL[machine.account]} account (${machine.source})` : machine.reason}`);
  lines.push(`  ${LOCAL}\\machine.json: ${existsSync(bindingLib.machineFilePath(localAppData)) ? 'set' : 'not set'}`);
  lines.push(`  ${LOCAL}\\expected-github-login.txt (personal login): ${existsSync(bindingLib.expectedLoginFilePath(localAppData)) ? 'set' : 'not set'}`);
  const bfile = bindingLib.bindingFilePath(localAppData);
  if (existsSync(bfile) || machine.account === 'enterprise') {
    const raw = readJson(bfile);
    const v = bindingLib.readBindingFile(bfile);
    lines.push(`  ${LOCAL}\\enterprise\\binding.json (work account): ${bindingLib.fieldsSet(raw).map((f) => `${f.field} ${f.set ? 'set' : 'not set'}`).join(', ')}; ${v.ok ? 'complete' : `LOCKED: ${v.reasons.join('; ')}`}`);
    lines.push(`  poc\\evidence-private\\enterprise\\ledger.json (work account's ledger): ${existsSync(ledgerFile(privateDir)) ? 'present' : 'missing'}`);
  }
  return lines;
}

// ---------------------------------------------------------------- the account's questions

const LOGIN_CHECK = (shape, kindText) => (a) => {
  if (!a) return { ok: false, why: 'An answer is needed.' };
  if (/\s/.test(a) || a.length > 80) return { ok: false, why: 'A GitHub login is one word without spaces.' };
  if (shape && !shape.test(a)) return { ok: false, why: `That is not ${kindText}.` };
  return { ok: true, value: a };
};

async function personalQuestions(p, out, { localAppData }) {
  const file = bindingLib.expectedLoginFilePath(localAppData);
  const has = existsSync(file);
  out('');
  out('Question 1 of 1: the personal account.');
  const login = await askValid(p, out, `Your PERSONAL GitHub login, the account with Copilot Pro (never your work account)${has ? '; it is already set: press Enter to keep it' : ''}: `, (a) => (has && a === '' ? { ok: true, value: null } : LOGIN_CHECK(LOGIN_SHAPE, 'a github.com login (letters, digits and single hyphens, at most 39 characters)')(a)), { mask: true });
  return { login, file, kept: login === null };
}

async function workQuestions(p, out, { localAppData, privateDir }) {
  const bfile = bindingLib.bindingFilePath(localAppData);
  const old = readJson(bfile) ?? {};
  const oldValid = bindingLib.validateBinding(old);
  const keep = (field) => old[field] !== undefined && old[field] !== null && old[field] !== '' && !oldValid.invalid.some((i) => i.field === field || i.field.startsWith(`${field}.`));
  out('');
  out('Five questions about the work account. Nothing you type is shown back; it stays in %LOCALAPPDATA%\\co-team\\poc\\enterprise\\binding.json on this computer.');

  // 1 the login (its shape is checked against the kind below)
  const loginQ = `Question 1 of 5: your WORK GitHub login, as GitHub shows it${keep('login') ? '; it is already set: press Enter to keep it' : ''}: `;
  let login = await askValid(p, out, loginQ, (a) => (keep('login') && a === '' ? { ok: true, value: old.login } : LOGIN_CHECK(null)(a)), { mask: true });

  // 2 the kind
  out('');
  out('Question 2 of 5: what kind of work account is it?');
  out('  1  an ordinary github.com account that your employer\'s organization added');
  out('  2  a company-managed account (an Enterprise Managed User: the login ends with _ and a short company code)');
  out('  3  an account on your company\'s own GitHub address (not github.com)');
  const kinds = { 1: 'github.com', 2: 'managed-user', 3: 'ghe.com' };
  const kind = await askValid(p, out, `Answer 1, 2 or 3${keep('accountKind') ? ' (already set: press Enter to keep it)' : ''}: `, (a) => {
    if (keep('accountKind') && a === '') return { ok: true, value: old.accountKind };
    return kinds[a] ? { ok: true, value: kinds[a] } : { ok: false, why: 'Answer 1, 2 or 3.' };
  });
  if (bindingLib.ACCOUNT_KINDS[kind] !== 'built') throw new SetupStop('An account on the company\'s own GitHub address is not built yet: the tool supports only work accounts on github.com so far (VS Code\'s github-enterprise sign-in is refused by the token bridge). Nothing was written.');
  const shape = bindingLib.loginShapeFor('enterprise', kind);
  const kindText = kind === 'managed-user' ? 'an Enterprise Managed User login (a handle, an underscore and the company\'s short code)' : 'a github.com login (letters, digits and single hyphens, at most 39 characters)';
  if (!shape.test(login)) {
    out(`  The login you gave is not ${kindText}.`);
    login = await askValid(p, out, 'Your WORK GitHub login again: ', LOGIN_CHECK(shape, kindText), { mask: true });
  }

  // 3 the employer's approval
  out('');
  out('Question 3 of 5: your employer\'s approval.');
  out('  Has your employer approved running this tool with your work Copilot seat on this computer,');
  out('  including the VS Code Server component it starts (code agent host, which runs under the VS Code Server licence)?');
  const approvedBefore = old.employerApproval?.approved === true && /^\d{4}-\d{2}-\d{2}/.test(String(old.employerApproval?.date ?? ''));
  const approval = await askValid(p, out, `Answer yes or no${approvedBefore ? ' (already recorded: press Enter to keep it)' : ''}: `, (a) => {
    const x = a.toLowerCase();
    if (approvedBefore && x === '') return { ok: true, value: 'kept' };
    if (x === 'yes' || x === 'y') return { ok: true, value: 'yes' };
    if (x === 'no' || x === 'n') return { ok: true, value: 'no' };
    return { ok: false, why: 'Answer yes or no.' };
  });
  if (approval === 'no') throw new SetupStop('The work account needs your employer\'s approval first, including the VS Code Server component. Nothing was written.');
  let employerApproval = old.employerApproval;
  if (approval === 'yes') {
    const note = await p.ask('A short note for yourself on where that approval is recorded (optional; it stays on this computer and never goes into evidence; Enter to skip): ', { mask: true });
    employerApproval = { approved: true, date: new Date().toISOString().slice(0, 10), note: note.slice(0, 500) };
  }

  // 4 the credit limit
  out('');
  const creditCeiling = await askValid(p, out, `Question 4 of 5: the most credits this tool may spend on the work seat in total, over all runs (a positive number; there is no default)${keep('creditCeiling') ? '; already set: press Enter to keep it' : ''}: `, (a) => {
    if (keep('creditCeiling') && a === '') return { ok: true, value: old.creditCeiling };
    const n = Number(a.replace(',', '.'));
    return a !== '' && Number.isFinite(n) && n > 0 && n < 1e9 ? { ok: true, value: n } : { ok: false, why: 'Give a positive number, for example 50.' };
  });

  // 5 the private names
  out('');
  out('Question 5 of 5: names that must never appear in evidence or reports: your employer\'s GitHub');
  out('  organization and enterprise names, internal host names, project code names.');
  const privateNames = await askValid(p, out, `Comma separated; press Enter for none${keep('privateNames') ? ' (already set: Enter keeps them; typing replaces the whole list)' : ''}: `, (a) => {
    if (a === '') return { ok: true, value: keep('privateNames') ? old.privateNames : [] };
    const names = a.split(',').map((n) => n.trim()).filter(Boolean);
    const bad = names.find((n) => n.length < 2 || n.length > 200);
    return bad === undefined ? { ok: true, value: [...new Set(names)] } : { ok: false, why: 'Each name must be 2 to 200 characters long.' };
  }, { mask: true });

  // expectedQuota: kept, or offered from the newest discovery run on this computer.
  let expectedQuota = keep('expectedQuota') ? old.expectedQuota : undefined;
  if (!expectedQuota) {
    const found = latestDiscoveredQuota(privateDir);
    if (found) {
      const q = found.quota;
      out('');
      out(`A run on this computer (${found.runId}) recorded the work seat's quota shape: premium entitlement ${q.entitlementRequests}, unlimited ${q.isUnlimitedEntitlement}${q.overageAllowedWithExhaustedQuota === undefined ? '' : `, overage allowed when exhausted ${q.overageAllowedWithExhaustedQuota}`}.`);
      const use = await askValid(p, out, 'Use it as the expected quota, so every later run compares against it? Answer yes or no (Enter: no): ', (a) => {
        const x = a.toLowerCase();
        if (x === '' || x === 'no' || x === 'n') return { ok: true, value: false };
        if (x === 'yes' || x === 'y') return { ok: true, value: true };
        return { ok: false, why: 'Answer yes or no.' };
      });
      if (use) expectedQuota = q;
    }
  }
  const binding = { login, accountKind: kind, employerApproval, creditCeiling, privateNames, ...(expectedQuota ? { expectedQuota } : {}), writtenBy: 'poc/tools/setup-machine.mjs', writtenAt: new Date().toISOString() };
  const v = bindingLib.validateBinding(binding);
  if (!v.ok) throw new SetupStop(`the answers do not make a complete binding (${bindingLib.describeProblems(v, bfile).join('; ')}); nothing was written`);
  return { binding, file: bfile };
}

// ---------------------------------------------------------------- the setup

/**
 * Runs the setup. Everything but argv is for the self-test: localAppData (a test folder; a real
 * run uses %LOCALAPPDATA% and refuses when it is not the profile's own), input and output
 * streams, prerequisites (a function returning checkPrerequisites' list), demoDir, privateEvidence
 * { repoDir, dir }, realView (() => view). Returns the exit code.
 */
export async function runSetup({ argv = process.argv.slice(2), localAppData = null, input = process.stdin, output = process.stdout, prerequisites = null, demoDir = DEMO_REPO_DIR, privateEvidence = null, realView = null } = {}) {
  const out = (l = '') => output.write(`${l}\n`);
  const injected = localAppData !== null;
  const lad = localAppData ?? LOCALAPPDATA;
  const privateDir = privateEvidence?.dir ?? EVIDENCE_PRIVATE_DIR;
  const show = argv.includes('--show');
  const bad = argv.find((a) => !['--show', '--help', '-h'].includes(a));
  if (bad) {
    out(`${SCRIPT}: unknown argument ${bad}. Run it without arguments, or with --show.`);
    return 2;
  }
  if (argv.includes('--help') || argv.includes('-h')) {
    out('Usage: node poc\\tools\\setup-machine.mjs [--show]');
    out('  Without arguments: check the prerequisites, create the demo repository if missing, ask which account this computer is for and that account\'s questions, write the machine-local files.');
    out('  --show: which files and fields are set, never their values.');
    return 0;
  }
  if (show) {
    for (const l of showLines(lad, privateDir)) out(l);
    return 0;
  }
  const p = makePrompter({ input, output });
  try {
    out('co-team proof of concept: set up this computer for ONE account.');
    out('Nothing is installed and nothing goes over the network. Your answers stay on this computer and are never printed back.');
    out('');
    // The real %LOCALAPPDATA% of the profile, as the runners read it (no relocation).
    if (!injected) {
      if (!localAppDataIsTheProfiles(lad)) throw new SetupStop('%LOCALAPPDATA% is not your profile\'s own AppData\\Local folder: run the setup from a normal terminal of your own Windows profile, with LOCALAPPDATA unchanged. Nothing was written.');
      const view = (realView ?? detectRedirectedView)();
      if (view.redirected !== false) throw new SetupStop(`${redirectedViewReason(view)}. Nothing was written.`);
    }

    // 1 prerequisites: every missing one with its fix, then stop.
    out('Checking what this computer needs:');
    const pre = (prerequisites ?? checkPrerequisites)();
    for (const c of pre) out(`  ${c.ok ? 'ok     ' : 'MISSING'}  ${c.what}${c.ok ? '' : `\n           fix: ${c.fix}`}`);
    out('  later  a GitHub account signed in to VS Code: checked by the token bridge on the first run');
    if (pre.some((c) => !c.ok)) throw new SetupStop('Fix what is MISSING above, then run this setup again. Nothing was written.');

    // 2 the demo repository (the existing generator: creates it, or verifies it).
    let demo;
    try {
      demo = generateDemoRepo({ target: demoDir });
    } catch (e) {
      throw new SetupStop(`the demo repository could not be created: ${String(e.message).split('\n')[0]}. Move that folder away (or fix it) and run the setup again. Nothing was written.`);
    }
    if (!demo.clean) throw new SetupStop('the demo repository at %USERPROFILE%\\.ct\\poc\\demo has changes; to start it fresh run node poc\\demo\\generate.mjs --force, then run the setup again. Nothing was written.');
    out(`  ok       the demo repository at %USERPROFILE%\\.ct\\poc\\demo (${demo.action === 'created' ? 'created now' : 'present and clean'})`);

    // 3 which account; a computer already set up is never switched here.
    const current = bindingLib.readMachineAccount(lad);
    if (!current.ok && !current.notSetUp) throw new SetupStop(`${current.reason.replace(/: run .*$/, '')}: delete that file yourself and run the setup again. Nothing was written.`);
    out('');
    out('Which account is this computer for? A computer is set up for one account only.');
    out('  1  personal: your own GitHub account with Copilot Pro');
    out('  2  work: your work GitHub account on your employer\'s Copilot Enterprise seat');
    const keepText = current.ok ? ` (already set up for ${current.account === 'individual' ? '1' : '2'}: press Enter to keep it)` : '';
    const account = await askValid(p, out, `Answer 1 or 2${keepText}: `, (a) => {
      if (current.ok && a === '') return { ok: true, value: current.account };
      if (a === '1') return { ok: true, value: 'individual' };
      if (a === '2') return { ok: true, value: 'enterprise' };
      return { ok: false, why: 'Answer 1 or 2.' };
    });
    if (current.ok && current.account !== account) {
      const files = current.account === 'individual'
        ? [`${LOCAL}\\machine.json (if it exists)`, `${LOCAL}\\expected-github-login.txt`]
        : [`${LOCAL}\\machine.json`, `${LOCAL}\\enterprise\\ (the work account's binding)`];
      throw new SetupStop(`This computer is already set up for the ${ACCOUNT_LABEL[current.account]} account. A computer is bound to one account and is never switched silently, so nothing was changed. Only if this computer really changes to the ${ACCOUNT_LABEL[account]} account: delete ${files.join(' and ')} yourself, then run the setup again.`);
    }

    // 4 that account's questions, then the files.
    const machineFile = bindingLib.machineFilePath(lad);
    const machineText = `${JSON.stringify(bindingLib.machineRecord(account), null, 2)}\n`;
    if (account === 'individual') {
      const a = await personalQuestions(p, out, { localAppData: lad });
      if (!a.kept) writeAtomic(a.file, `${a.login}\n`);
      writeAtomic(machineFile, machineText);
      out('');
      out(`saved: ${LOCAL}\\machine.json (this computer: ${ACCOUNT_LABEL.individual} account)`);
      out(`${a.kept ? 'kept' : 'saved'}: ${LOCAL}\\expected-github-login.txt (the personal login is set)`);
    } else {
      // The work account's evidence must stay out of git: checked before any question is answered.
      const ignored = checkPrivateEvidenceIgnored(privateEvidence ?? {});
      if (!ignored.ok) throw new SetupStop(`the private evidence folder is not safe to use: ${ignored.reason}. Nothing was written.`);
      const w = await workQuestions(p, out, { localAppData: lad, privateDir });
      writeAtomic(w.file, `${JSON.stringify(w.binding, null, 2)}\n`);
      writeAtomic(machineFile, machineText);
      const ledger = createEmptyLedger({ evidenceDir: privateDir, binding: 'enterprise' });
      out('');
      out(`saved: ${LOCAL}\\machine.json (this computer: ${ACCOUNT_LABEL.enterprise} account)`);
      out(`saved: ${LOCAL}\\enterprise\\binding.json: ${bindingLib.fieldsSet(w.binding).map((f) => `${f.field} ${f.set ? 'set' : 'not set'}`).join(', ')}`);
      if (!w.binding.expectedQuota) out('  expectedQuota is not set yet: the first run with a turn records the seat\'s quota shape; run this setup again afterwards to accept it');
      out(`${ledger.created ? 'created' : 'kept'}: poc\\evidence-private\\enterprise\\ledger.json (the work account's own ledger; ignored by git, never pushed)`);
    }
    out('');
    out('Next, in this terminal (outside VS Code):');
    out(`  ${NEXT_COMMANDS[0]}     (reads only: shows what the first contact will do)`);
    out(`  ${NEXT_COMMANDS[1]}                (the first contact: starts the agent host, asks you in VS Code to send a token, signs in; no prompt, no spend)`);
    out('Then: node poc\\tools\\report.mjs prints a redacted summary of that run, safe to paste.');
    return 0;
  } catch (e) {
    if (e instanceof SetupStop) {
      out('');
      out(`${SCRIPT}: stopped: ${e.message}`);
      return e.code;
    }
    out(`${SCRIPT}: error: ${String(e?.message ?? e).split('\n')[0]}`);
    return 1;
  } finally {
    p.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) {
  runSetup().then((code) => {
    process.exitCode = code;
  });
}
