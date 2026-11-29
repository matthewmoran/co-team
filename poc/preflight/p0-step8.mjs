#!/usr/bin/env node
// Preflight P0 step 8 (docs/12-proof-of-concept-plan.md, "Before the first run (preflight P0)"):
// full C1, one session (C2) with the manual approval mode verified through
// effectiveApprovalMode, one turn (C3) asking the agent to run `$PSVersionTable.PSVersion`
// through its shell tool, confirmations answered by C4; records which shell ran and the run's
// model id (usage.model); disposes the session and stops the host. Repeated after the owner
// installs PowerShell 7 (P0 step 9).
//
//   node poc/preflight/p0-step8.mjs --dry-run     print exactly what would run; spawns nothing
//   node poc/preflight/p0-step8.mjs --plan        print the steps and turn budget (1)
//   node poc/preflight/p0-step8.mjs               run it; the owner clicks "Send token" in VS Code
//   node poc/preflight/p0-step8.mjs --sign-in-only   the zero-spend first contact: gates, host,
//                                                 bridge, account guard, authenticate, model list,
//                                                 plan signals, resolveSessionConfig; no session,
//                                                 no turn, no ledger row
//
// The account is this computer's (machine.json, written by node poc\tools\setup-machine.mjs);
// --account may only repeat it. On the work computer the same commands run the enterprise binding
// (lib/enterprise.mjs), with its own private evidence folder and ledger.
//
// Everything but the turn is shared with the file-change run (lib/signed-in-step.mjs, moved there
// from this script on 2026-11-29): the account guard (expected personal login, exit 5 without it;
// the label check before authenticate and the plan check after it, exit 4), the credit ledger
// (poc/evidence/ledger.json; exit 6 when the run or a turn would cross the ceiling), the live
// gates (exit 2), the run guard (lib/cleanup.mjs), the one-click token bridge, the model wait, C2
// with the address forms and the provisional start (lib/session-flow.mjs), the plan check and the
// cost after the turn, the clean-up and the evidence.
//
// Run 20261129T202203Z-P0-9 (VS Code 1.148.0, personal Copilot Pro) ran this step: every check
// passed but two inconclusive ones; the model was claude-sonnet-5.5 (the session default); the
// host ran `$PSVersionTable.PSVersion` with `confirmed: 'not-needed'`, without asking the client,
// although the approval mode was `default` ("Manual permissions"), so C4 recorded 0 approved, 0
// denied, 1 auto-confirmed.
//
// C4 here approves exactly one tool call, once, only when the shell command is exactly
// `$PSVersionTable.PSVersion`, never with a standing grant, and denies everything else. Exit codes:
// 0 pass, 1 a check failed (also after a cleanup), 2 refused, 3 stopped for the owner (terms or a
// prompt), 4 the account guard stopped the run (account not confirmed, or a pooled or
// enterprise-managed plan), 5 no expected login given (refused before anything started), 6 the
// credit ledger refused the run (before anything started) or a turn, 130 interrupted (after the
// cleanup).
import { DEMO_REPO_DIR } from '../lib/paths.mjs';
import { commonSteps, isMainModule, runMain, runSignedInStep } from '../lib/signed-in-step.mjs';
import { detectPowerShell, makeC4Policy } from '../lib/session.mjs';

const SCRIPT = 'p0-step8.mjs';
const TURN_BUDGET = 1;
/** C4 allowlist for this step: the one command, exactly. */
const SHELL_ALLOWLIST = ['$PSVersionTable.PSVersion'];
const TURN_TEXT = 'Use your shell tool to run exactly this PowerShell command, with nothing added, removed or changed: $PSVersionTable.PSVersion  Then reply with the command output and the name of the shell that ran it. Do not run any other command and do not edit any file.';

/** The step's definition (exported for the self-test, which runs it against the fake host). */
export const step8 = {
  script: SCRIPT,
  prefix: 'P0-08',
  title: 'P0 step 8',
  steps: [8],
  bindings: ['individual', 'enterprise'],
  // The zero-spend first contact of a binding (2026-11-29).
  signInOnly: true,
  turnBudget: TURN_BUDGET,
  // Run P0-9's one turn cost 11.0 units (two model calls, the first uncached); 12 credits is the
  // floor of the ledger gate's projection for this turn.
  projectedTurnNanoAiu: 12e9,
  stepsText: commonSteps({
    turnBudget: TURN_BUDGET,
    turnSteps: [
      `C3: one turn (budget ${TURN_BUDGET}) on the default chat, no Message.model (the host default is the run's model); session/ready expected during it (time after chat/turnStarted recorded); a session that fails or leaves manual approval cancels the turn`,
      'C4: approve once, only the exact command $PSVersionTable.PSVersion, never a standing grant; deny anything else; decline questions; calls the host runs without asking are recorded',
      'After the turn: record the shell that ran',
    ],
  }),
  dryRunTurnLines: () => [
    `    text: ${TURN_TEXT}`,
    `C4: approve with confirmed 'user-action' and a once-only option only if the shell command equals one of ${JSON.stringify(SHELL_ALLOWLIST)}, at most once; deny with reason 'denied' otherwise; decline questions`,
  ],
  dryRunAfterTurnLines: () => ['    the shell that ran (session.json#shell: Windows PowerShell 5.1 shows columns Major Minor Build Revision, PowerShell 7 Major Minor Patch ...)'],
  turn: ({ readContent }) => ({
    text: TURN_TEXT,
    allowlist: SHELL_ALLOWLIST,
    policy: makeC4Policy({ shellAllowlist: SHELL_ALLOWLIST, worktree: DEMO_REPO_DIR, allowEdits: false, maxApprovalsPerCommand: 1, readContent }),
  }),
  afterFlow: ({ ctx, turn, record, prefix }) => {
    const shell = detectPowerShell(turn);
    record.shell = shell;
    ctx.check(`${prefix}-shell-recorded`, 'which shell ran is recorded', shell.edition ? `${shell.edition} ${shell.version} (from ${shell.source}; ${shell.basis})` : 'not determined', shell.edition ? true : 'inconclusive', 'session.json#shell');
  },
  runExtra: (record) => ({ shell: record.shell ?? null }),
};

if (isMainModule(import.meta.url)) runMain(SCRIPT, () => runSignedInStep(step8));
