#!/usr/bin/env node
// The second half of the owner's basic test on the personal Copilot Pro account (2026-11-29):
// one agent session changes one file in the demo repository, and everything shuts down cleanly
// (the first half, one session running a command, is P0 step 8, run 20261129T202203Z-P0-9).
//
// Not E1 (docs/12): E1 also needs a worktree with a generated agent and rules file, the built-in
// host's configuration, a duplicate createSession, three turns with Message.agent and canaries,
// data-folder attribution, outbound connections and a second host start with --port. This is the
// smallest runner that satisfies the owner's sentence; which E1 steps it covers is in
// poc/README.md and docs/12 (E1).
//
//   node poc/preflight/p0-file-change.mjs --dry-run     print exactly what would run; spawns nothing
//   node poc/preflight/p0-file-change.mjs --plan        the steps and the turn budget (1)
//   node poc/preflight/p0-file-change.mjs --owner-accepted-terms 2db6be3a4be5   run it (owner's terminal only)
//
// Same command line, gates, guards and clean-up as P0 step 8 (lib/signed-in-step.mjs), for this
// computer's account (machine.json; on the work computer the enterprise binding): the account
// guard (exit 5 without an expected login, exit 4 on another account or a pooled plan), the credit
// ledger (exit 6), the live gates (exit 2), the run guard, the one-click token bridge, C1, C2 with
// the provisional start, the plan check and the cost after the turn. The turn asks the agent to
// append one exact line to README.md with its file edit tool, with no shell command and no other
// change.
//
// C4 for this turn (lib/session.mjs makeFileEditPolicy): how the 1.148.0 host presents an edit for
// confirmation, and whether it asks at all for an edit inside the working directory, is not known.
// A confirmation is approved only when the call is native, not a shell command, and its input and
// `edits` name exactly one path, README.md in the demo repository; at most once; never a standing
// grant. Everything else is denied with a reason. Every confirmation request is recorded in full
// (redacted) in turn.json#decisions[].request. Calls the host runs without asking are recorded.
//
// After the turn: the target's content (line endings normalised), git status (the target and
// nothing else), how the change happened (native edit tool: pass; shell command: fail; not at
// all: fail), what the host reported (its changesets, the session's git metadata) next to git.
// Then the target is restored with `git checkout -- README.md` and nothing broader (no
// `git clean`, no reset); any other changed path is left alone and reported. The restore also
// runs in the run guard's clean-up and at process exit when the run dies midway.
//
// Exit codes: 0 pass, 1 a check failed (also after a cleanup), 2 refused, 3 stopped for the owner
// (terms or a prompt), 4 the account guard stopped the run, 5 no expected login given, 6 the
// credit ledger refused the run or the turn, 130 interrupted (after the cleanup).
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { run } from '../lib/exec.mjs';
import {
  FILE_CHANGE_LINE, FILE_CHANGE_TARGET, fileChangeTurn, fileChangeTurnText, headContent, installTargetRestore, recordFileChangeChecks, recordRestore,
} from '../lib/file-change.mjs';
import { DEMO_REPO_DIR } from '../lib/paths.mjs';
import { STANDING_GRANT_PREFIXES } from '../lib/session.mjs';
import { commonSteps, isMainModule, recordedRunModel, runMain, runSignedInStep } from '../lib/signed-in-step.mjs';

const SCRIPT = 'p0-file-change.mjs';
const TURN_BUDGET = 1;
const TARGET = FILE_CHANGE_TARGET;
const LINE = FILE_CHANGE_LINE;
const TARGET_FILE = path.join(DEMO_REPO_DIR, TARGET);

let original = null;
const runModel = recordedRunModel();

/** The run's definition (exported for the self-test). */
export const fileChange = {
  script: SCRIPT,
  prefix: 'P0-FC',
  title: 'P0 file change',
  steps: ['file-change'],
  // Both accounts, each on its own computer (the enterprise binding under the same lock as step 8).
  bindings: ['individual', 'enterprise'],
  turnBudget: TURN_BUDGET,
  // A fresh session's first model call costs about 10.5 credits uncached (run P0-9); an edit turn
  // makes a few more calls (read, edit, reply) at about 0.6 each when cached: 15 is the floor of
  // the ledger gate's projection for this turn.
  projectedTurnNanoAiu: 15e9,
  expectedModel: runModel?.model ?? null,
  stepsText: commonSteps({
    turnBudget: TURN_BUDGET,
    turnSteps: [
      `Restore installed before the host starts: on every path (normal end, run guard, process exit) git checkout -- ${TARGET} only; never git clean, never a reset`,
      `C3: one turn (budget ${TURN_BUDGET}), no Message.model: append the exact line "${LINE}" to ${TARGET} with the file edit tool; no shell command, no other change`,
      `C4: approve once a native, non-shell confirmation whose input and edits name exactly one path, ${TARGET} in the demo repository, with a once-only option, never a standing grant; deny everything else with a reason; record every request in full`,
      'After the turn: the host\'s changesets read (this turn, uncommitted) while the session exists; then the target\'s content, git status (the target, nothing else), how it changed (native edit tool pass, shell fail, none fail), what the host reported next to git',
    ],
  }),
  gates: () => {
    const ls = run('git', ['-C', DEMO_REPO_DIR, 'ls-files', '--error-unmatch', '--', TARGET]);
    return ls.ok ? [] : [`${TARGET} is not a tracked file of the demo repository (run node poc\demo\generate.mjs)`];
  },
  prepare: ({ ctx, record }) => {
    original = headContent(DEMO_REPO_DIR, TARGET);
    record.fileChange = { target: TARGET, line: LINE, originalLines: original.split('\n').length - 1, restore: `git checkout -- ${TARGET} only, on every path` };
    installTargetRestore(ctx, { repo: DEMO_REPO_DIR, rel: TARGET });
  },
  turn: ({ readContent }) => fileChangeTurn({ repo: DEMO_REPO_DIR, rel: TARGET, line: LINE, original, readContent }),
  afterFlow: ({ ctx, turn, record, prefix }) => {
    recordFileChangeChecks(ctx, prefix, { repo: DEMO_REPO_DIR, rel: TARGET, line: LINE, original, turn, record });
  },
  finishFirst: ({ ctx, record, prefix }) => {
    if (!ctx.restoreTarget) return;
    const rec = ctx.restoreTarget('end of the run');
    record.restore = rec;
    recordRestore(ctx, prefix, rec);
  },
  runExtra: (record) => ({ fileChange: { target: TARGET, outcome: record.fileChange?.verify?.outcome?.outcome ?? null, content: record.fileChange?.verify?.content?.result ?? null, otherPathsChanged: record.fileChange?.verify?.git?.others?.length ?? null, restored: record.restore?.targetClean ?? null } }),
  dryRunGateLines: () => [`  ${TARGET} is a tracked file of the demo repository (git ls-files --error-unmatch); the demo repository is clean (git status --porcelain empty)`],
  dryRunGuardLines: () => [`Restore (installed before the host starts; on the normal end, in the run guard's cleanup and at process exit, after the host is stopped): git -C <demo> checkout -- ${TARGET} when git shows it changed, and only if it still differs (a staged change) git checkout HEAD -- ${TARGET}; never git clean, never a reset, never another path; verified against HEAD's blob; other changed paths left alone and reported (check -demo-restored)`],
  dryRunTurnLines: () => {
    let text = null;
    try {
      const f = path.join(DEMO_REPO_DIR, TARGET);
      if (existsSync(f)) text = fileChangeTurnText(readFileSync(f, 'utf8'), { rel: TARGET, line: LINE });
    } catch {
      // shown with a placeholder below
    }
    return [
      `    text: ${text ?? fileChangeTurnText('<the last line of README.md in HEAD>', { rel: TARGET, line: LINE })}`,
      `C4 (makeFileEditPolicy): approve with confirmed 'user-action' and a once-only option only when the call has no contributor, is not a shell command (toolKind terminal, a shell tool name, or a command line in its input), and its input (path keys, absolute paths, *** Begin Patch headers) and edits name exactly one path: ${TARGET_FILE}; at most once; never ${STANDING_GRANT_PREFIXES.join(' or ')}; everything else denied with a reason message; questions declined`,
      '    every confirmation request recorded in full, redacted (tool name, kind, intention, messages, toolInput or its content reference, edits, risk assessment, options) in turn.json#decisions[].request, so an unrecognised shape can be read afterwards; a request in a shape the policy cannot read is denied ("no-path"), never approved',
    ];
  },
  dryRunAfterTurnLines: (opts) => [
    "    while the session exists: subscribe (read-only) this turn's changeset and the uncommitted changeset from the chat's changeset catalogue; record the session's git metadata and the chat's change summary",
    `    then: ${TARGET} against the expected content (line endings normalised; check -target-content); git status --porcelain (check -nothing-else-changed); how it changed (check -edit-outcome: native edit tool pass, shell command fail, not at all fail); shell calls (check -no-shell); host report next to git (check -host-reported-changes)`,
    opts?.account === 'enterprise' ? "    usage.model against the run's model recorded by this computer's last P0 step 8 (in the private evidence folder)" : `    usage.model against the run's model recorded by P0 step 8${runModel ? ` (${runModel.model}, run ${runModel.runId})` : ''}`,
  ],
  dryRunFinishLine: `restore ${TARGET} (git checkout -- ${TARGET}, nothing broader; check -demo-restored); git status --porcelain of the demo repository must be empty`,
};

if (isMainModule(import.meta.url)) runMain(SCRIPT, () => runSignedInStep(fileChange));
