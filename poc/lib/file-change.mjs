// The file change of the owner's basic test (poc/preflight/p0-file-change.mjs): one agent session
// appends one exact line to one tracked file of the demo repository, by the agent's native file
// edit tool, and nothing else changes. This module holds what the runner and the self-test share:
// the expected content, the verification after the turn, how the change happened (native edit,
// shell, none), and the restore, which runs `git checkout -- <file>` on the target file only
// (never `git clean`, never a reset), also on every cleanup path of the run guard.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { run } from './exec.mjs';
import { STANDING_GRANT_PREFIXES, describeToolCallForTarget, makeFileEditPolicy, readChangeset, resolveToolPath } from './session.mjs';

/** The tracked file the turn changes (demo/generate.mjs writes it; plain text, LF, no tabs). */
export const FILE_CHANGE_TARGET = 'README.md';
/** The exact line the agent appends. */
export const FILE_CHANGE_LINE = 'Edited by a co-team PoC agent session.';

const git = (repo, args) => run('git', ['-C', repo, ...args]);
const first = (s) => String(s ?? '').split(/\r?\n/)[0];
const sha256 = (s) => createHash('sha256').update(String(s)).digest('hex');
export const normaliseEol = (t) => String(t).replace(/\r\n?/g, '\n');
const withFinalNewline = (t) => {
  const n = normaliseEol(t);
  return n === '' || n.endsWith('\n') ? n : `${n}\n`;
};
const looseLines = (t) => normaliseEol(t).split('\n').map((l) => l.replace(/\s+$/, '')).filter((l) => l !== '');

/** The target's content in HEAD (the demo repository uses core.autocrlf=false, so these are the bytes on disk). */
export function headContent(repo, rel = FILE_CHANGE_TARGET) {
  const r = git(repo, ['show', `HEAD:${rel}`]);
  if (!r.ok) throw new Error(`git show HEAD:${rel} failed: ${first(r.stderr || r.error)}`);
  return r.stdout;
}

/** The expected content: the original with the line appended as its new last line, one final newline. */
export const expectedContent = (original, line = FILE_CHANGE_LINE) => `${withFinalNewline(original).replace(/\n+$/, '')}\n${line}\n`;

/** The last non-empty line of a text (for the prompt). */
export const lastLineOf = (text) => normaliseEol(text).replace(/\n+$/, '').split('\n').at(-1) ?? '';

/**
 * Compares the target after the turn with the expected content, line endings normalised (CRLF or
 * LF, a missing final newline): `exact`; `whitespace-only` (the same non-blank lines, different
 * blank lines or trailing spaces: the model did not do exactly what it was asked, the mechanism
 * worked); `different`; `missing`. Records counts and hashes, not the file's text.
 */
export function compareContent(actual, expected, line = FILE_CHANGE_LINE) {
  if (actual == null) return { result: 'missing' };
  const a = withFinalNewline(actual);
  const e = withFinalNewline(expected);
  const lines = normaliseEol(actual).split('\n');
  const summary = {
    eol: /\r\n/.test(actual) ? 'crlf' : 'lf', finalNewline: /\n$/.test(actual), lines: a.split('\n').length - 1, expectedLines: e.split('\n').length - 1,
    lineOccurrences: lines.filter((l) => l.replace(/\s+$/, '') === line).length, lastLineIsTheLine: lastLineOf(actual) === line, sha256Normalised: sha256(a), expectedSha256: sha256(e),
  };
  if (a === e) return { result: 'exact', ...summary };
  if (JSON.stringify(looseLines(actual)) === JSON.stringify(looseLines(expected))) return { result: 'whitespace-only', ...summary };
  return { result: 'different', ...summary };
}

/** `git status --porcelain=v1 -z --untracked-files=all`, parsed: [{ code, path, from? }]. */
export function porcelain(repo, pathspec = null) {
  const r = git(repo, ['status', '--porcelain=v1', '-z', '--untracked-files=all', ...(pathspec ? ['--', pathspec] : [])]);
  if (!r.ok) return { ok: false, error: first(r.stderr || r.error), entries: [] };
  const parts = r.stdout.split('\0');
  const entries = [];
  for (let i = 0; i < parts.length; i += 1) {
    const p = parts[i];
    if (!p) continue;
    const e = { code: p.slice(0, 2), path: p.slice(3) };
    if (e.code[0] === 'R' || e.code[0] === 'C') e.from = parts[(i += 1)];
    entries.push(e);
  }
  return { ok: true, entries };
}

const isRel = (p, rel) => String(p ?? '').replace(/\\/g, '/').toLowerCase() === rel.replace(/\\/g, '/').toLowerCase();

/** The target's status entry and every other changed path. */
export function splitStatus(status, rel = FILE_CHANGE_TARGET) {
  const target = status.entries.find((e) => isRel(e.path, rel) || isRel(e.from, rel)) ?? null;
  return { target, others: status.entries.filter((e) => e !== target) };
}

/**
 * How the target changed, from the turn's completed tool calls: `native-edit` (a native, non-shell
 * tool call that is not read-only and names the target or reported a fileEdit of it), `shell` (only
 * shell calls could have done it), `unexplained` (changed, but no completed call accounts for it),
 * or `none` (unchanged). Shell calls that ran are listed in every case.
 */
export function classifyEditOutcome({ targetChanged, toolCalls = [], targetFile, workingDir }) {
  const calls = toolCalls.map((t) => describeToolCallForTarget(t, { targetFile, workingDir }));
  const completed = calls.filter((c) => c.status === 'completed' && c.success !== false);
  const edits = completed.filter((c) => !c.contributor && !c.shell && !c.readOnly && (c.namesTarget || c.fileEditOfTarget));
  const shells = completed.filter((c) => c.shell);
  const outcome = !targetChanged ? 'none' : edits.length ? 'native-edit' : shells.length ? 'shell' : 'unexplained';
  return { outcome, edits, shells, calls };
}

/**
 * The verification after the turn, before the restore: the target's content against the expected
 * one, git's view (the target and every other changed path) and how the change happened.
 */
export function verifyFileChange({ repo, rel = FILE_CHANGE_TARGET, original, line = FILE_CHANGE_LINE, toolCalls = [] }) {
  const file = path.join(repo, ...rel.split('/'));
  const actual = existsSync(file) ? readFileSync(file, 'utf8') : null;
  const targetChanged = actual !== original;
  const content = compareContent(actual, expectedContent(original, line), line);
  const status = porcelain(repo);
  const { target, others } = splitStatus(status, rel);
  const outcome = classifyEditOutcome({ targetChanged, toolCalls, targetFile: file, workingDir: repo });
  return { target: rel, targetChanged, content, git: { ok: status.ok, error: status.error ?? null, target, others }, outcome };
}

/**
 * Restores the target and nothing else: `git checkout -- <file>` when git shows it changed, and,
 * only if it still differs (a staged change), `git checkout HEAD -- <file>`. Never `git clean`,
 * never a reset, never another path. Verifies the file equals HEAD's blob and lists every other
 * changed path, which it leaves alone.
 */
export function restoreTarget({ repo, rel = FILE_CHANGE_TARGET }) {
  const rec = { target: rel, at: new Date().toISOString(), commands: [] };
  const dirty = () => {
    const s = porcelain(repo, rel);
    return { ok: s.ok, dirty: s.entries.length > 0, entries: s.entries };
  };
  const before = dirty();
  rec.changedBefore = before.ok ? before.entries : null;
  if (!before.ok) return { ...rec, ok: false, targetClean: false, error: 'git status failed' };
  if (before.dirty) {
    const r1 = git(repo, ['checkout', '--', rel]);
    rec.commands.push({ command: `git checkout -- ${rel}`, ok: r1.ok, error: r1.ok ? null : first(r1.stderr || r1.error) });
    if (dirty().dirty) {
      const r2 = git(repo, ['checkout', 'HEAD', '--', rel]);
      rec.commands.push({ command: `git checkout HEAD -- ${rel}`, ok: r2.ok, error: r2.ok ? null : first(r2.stderr || r2.error), why: 'still differs after git checkout -- (a staged change)' });
    }
  }
  const after = dirty();
  const headBlob = git(repo, ['rev-parse', `HEAD:${rel}`]).stdout.trim();
  const fileBlob = existsSync(path.join(repo, ...rel.split('/'))) ? git(repo, ['hash-object', '--', rel]).stdout.trim() : null;
  rec.targetClean = after.ok && !after.dirty && Boolean(headBlob) && headBlob === fileBlob;
  const all = porcelain(repo);
  rec.othersLeftAlone = splitStatus(all, rel).others;
  rec.ok = rec.targetClean;
  return rec;
}

/**
 * Installs the restore for a run (idempotent): ctx.restoreTarget(reason) restores the target once
 * and returns the record; a process `exit` handler runs it if nothing did (registered after the
 * run guard's, so the host tree is stopped first). Install before the host starts (lib/signed-in-step.mjs does it right after the safety records, before C1).
 */
export function installTargetRestore(ctx, { repo, rel = FILE_CHANGE_TARGET }) {
  let done = null;
  ctx.restoreTarget = (reason) => {
    if (done) return done;
    try {
      done = { reason, ...restoreTarget({ repo, rel }) };
    } catch (e) {
      done = { reason, ok: false, targetClean: false, error: first(e?.message ?? e) };
    }
    return done;
  };
  process.on('exit', () => {
    if (!done) ctx.restoreTarget('process exit');
  });
  return ctx.restoreTarget;
}

// ---------------------------------------------------------------- the turn and its checks

/** The prompt: names the file and the exact line, asks for the file edit tool, forbids shell commands and any other change. */
export const fileChangeTurnText = (original, { rel = FILE_CHANGE_TARGET, line = FILE_CHANGE_LINE } = {}) => `Use your file edit tool, not a shell or terminal command, to append exactly one line to the end of the file ${rel} in the current working directory. The line is: ${line}  The file's last line is currently: ${lastLineOf(original)}  Put the new line directly after it, with no blank line in between, and end the file with a single newline. You do not need to read the file first. Do not run any shell or terminal command, do not create, change or delete any other file, and make no other change to ${rel}. Then reply with one sentence saying what you changed.`;

/** A path relative to the repository (forward slashes), or a marker for one outside it. */
export const relInRepo = (value, repo) => {
  const p = resolveToolPath(value, repo);
  if (!p) return `[not a file: ${String(value).slice(0, 40)}]`;
  const rel = path.relative(repo, p);
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel.split(path.sep).join('/') : '[outside the repository]';
};

/**
 * The file-change turn for runSessionFlow: the prompt, the C4 policy (makeFileEditPolicy), the
 * C4 check (at most one approval, of the target, never a standing grant), and the look at the
 * host's own report while the session exists (this turn's and the uncommitted changeset, read-only
 * subscribes; the session's git metadata; the chat's change summary).
 */
export function fileChangeTurn({ repo, rel = FILE_CHANGE_TARGET, line = FILE_CHANGE_LINE, original, readContent = null }) {
  const targetFile = path.join(repo, ...rel.split('/'));
  return {
    text: fileChangeTurnText(original, { rel, line }),
    policy: makeFileEditPolicy({ targetFile, workingDir: repo, maxApprovals: 1, readContent }),
    c4Check: (turn) => {
      const ds = turn.decisions;
      const approvals = ds.filter((d) => d.approve);
      const denied = ds.filter((d) => !d.approve);
      const bad = approvals.find((d) => d.rule !== 'edit-target-exact' || STANDING_GRANT_PREFIXES.some((p) => String(d.selectedOptionId ?? '').startsWith(p)));
      return {
        id: 'c4-edit-policy',
        expected: `at most one approval: a native, non-shell request naming exactly one path, ${rel} in the demo repository, with a once-only option, never a standing grant; every other confirmation denied with a reason; every request recorded in full (turn.json#decisions[].request)`,
        observed: `${ds.length} confirmation requests; ${approvals.length} approved${approvals.length ? ` (${approvals.map((d) => `${d.toolName}, option ${d.selectedOptionId ?? 'none offered'}`).join('; ')})` : ''}; ${denied.length} denied${denied.length ? ` (${denied.map((d) => `${d.toolName}: ${d.rule}`).join('; ')})` : ''}`,
        ok: approvals.length <= 1 && !bad,
      };
    },
    afterTurn: async ({ client, tracker, turn }) => {
      const sets = turn.chatAtEnd?.changesets ?? [];
      const turnSet = sets.find((c) => c.changeKind === 'turn' && String(c.uriTemplate).includes('{turnId}'));
      const uncommitted = sets.find((c) => c.changeKind === 'uncommitted' && !/[{}]/.test(String(c.uriTemplate)));
      // The session's git metadata is read twice: at the end of the turn and after the changesets.
      // In run 20261129T213337Z-P0-10 it still said uncommittedChanges 0 right after chat/turnComplete
      // and the host updated it to 1 about 94 ms later, while our uncommitted changeset was computing.
      const out = { catalogue: sets, chatChanges: turn.chatAtEnd?.changes ?? null, sessionGitAtTurnEnd: tracker?.state?._meta?.git ?? null, sessionChanges: tracker?.state?.changes ?? null };
      if (turnSet) out.thisTurn = await readChangeset(client, turnSet.uriTemplate.replace('{turnId}', turn.turnId));
      if (uncommitted) out.uncommitted = await readChangeset(client, uncommitted.uriTemplate);
      for (const k of ['thisTurn', 'uncommitted']) if (out[k]) out[k].paths = out[k].files.map((f) => relInRepo(f.after ?? f.before ?? f.id, repo));
      out.sessionGit = tracker?.state?._meta?.git ?? null;
      return out;
    },
  };
}

/**
 * The checks after the file-change turn (before the restore): how the target changed
 * (`-edit-outcome`), its content (`-target-content`), that nothing else changed
 * (`-nothing-else-changed`), shell calls (`-no-shell`) and the host's own report next to git
 * (`-host-reported-changes`). Returns the verification record (also put in record.fileChange.verify).
 */
export function recordFileChangeChecks(ctx, prefix, { repo, rel = FILE_CHANGE_TARGET, line = FILE_CHANGE_LINE, original, turn, record }) {
  const v = verifyFileChange({ repo, rel, original, line, toolCalls: turn.toolCalls ?? [] });
  record.fileChange = { ...(record.fileChange ?? {}), verify: v };
  const o = v.outcome;
  ctx.check(`${prefix}-edit-outcome`, `${rel} changed through a native file edit tool; changed only through a shell command fails, not changed fails`,
    o.outcome === 'native-edit' ? `native edit: ${o.edits.map((e) => `${e.toolName}${e.toolKind ? ` (toolKind ${e.toolKind})` : ''}, confirmed ${e.confirmed ?? '?'}`).join('; ')}`
      : o.outcome === 'shell' ? `changed through a shell command: ${o.shells.map((s) => `${s.toolName} ${s.command ?? ''} (confirmed ${s.confirmed ?? '?'})`).join('; ')}`
        : o.outcome === 'none' ? 'did not happen: the target is unchanged'
          : `changed, but no completed tool call accounts for it (${o.calls.length} tool calls)`,
    o.outcome === 'native-edit', 'session.json#fileChange.verify.outcome');
  const c = v.content;
  ctx.check(`${prefix}-target-content`, `${rel} has exactly the expected content: the original with the line "${line}" as its new last line (line endings normalised); blank lines or trailing spaces only: inconclusive`,
    c.result === 'missing' ? 'the target is missing' : `${c.result} (${c.lines} lines, expected ${c.expectedLines}; the line ${c.lineOccurrences} times; the last line ${c.lastLineIsTheLine ? 'is' : 'is not'} the line; ${c.eol}${c.finalNewline ? '' : ', no final newline'})`,
    c.result === 'exact' ? true : c.result === 'whitespace-only' ? 'inconclusive' : false, 'session.json#fileChange.verify.content');
  const others = v.git.others;
  ctx.check(`${prefix}-nothing-else-changed`, 'git status --porcelain of the demo repository shows no path but the target (any other is left alone by the restore and reported)',
    !v.git.ok ? `git status failed: ${v.git.error}` : `target ${v.git.target ? `${v.git.target.code.trim()} ${v.git.target.path}` : 'not listed'}; other paths ${others.length}${others.length ? `: ${others.map((e) => `${e.code.trim()} ${e.path}`).join(', ')}` : ''}`,
    v.git.ok && others.length === 0, 'session.json#fileChange.verify.git');
  const shells = o.calls.filter((x) => x.shell);
  const ranShell = shells.filter((s) => s.status === 'completed');
  ctx.check(`${prefix}-no-shell`, 'no shell or terminal command ran in the turn (the prompt forbids them; C4 denies any it is asked to confirm, but the host runs some without asking)',
    shells.length ? `${shells.length} shell calls: ${shells.map((s) => `${s.toolName} ${s.status}${s.confirmed ? `, confirmed ${s.confirmed}` : ''}`).join('; ')}` : 'none',
    !ranShell.length ? true : o.outcome === 'shell' ? false : 'inconclusive', 'turn.json#toolCalls');
  const host = record.afterTurn ?? {};
  const gitPaths = [...(v.git.target ? [rel] : []), ...others.map((e) => e.path)].sort();
  const hostPaths = host.thisTurn?.ok ? [...new Set(host.thisTurn.paths)].sort() : null;
  const agree = Boolean(hostPaths) && JSON.stringify(hostPaths) === JSON.stringify(gitPaths);
  ctx.check(`${prefix}-host-reported-changes`, 'what the host reports about file changes (this turn\'s changeset, the uncommitted changeset, the session\'s git metadata, the chat\'s change summary) is recorded next to git; they agree (observation)',
    `host: this turn ${host.thisTurn ? (host.thisTurn.ok ? `[${host.thisTurn.paths.join(', ')}] (${host.thisTurn.status})` : `not readable (${host.thisTurn.error?.message ?? 'error'})`) : 'no turn changeset advertised'}; uncommitted ${host.uncommitted ? (host.uncommitted.ok ? `[${host.uncommitted.paths.join(', ')}]` : 'not readable') : 'not advertised'}; session git uncommittedChanges ${host.sessionGitAtTurnEnd?.uncommittedChanges ?? '?'} at the turn's end, ${host.sessionGit?.uncommittedChanges ?? '?'} after the changesets; chat changes ${host.chatChanges ? JSON.stringify(host.chatChanges) : 'none'}${host.error ? `; error ${host.error}` : ''}; git: [${gitPaths.join(', ')}]`,
    agree ? true : 'inconclusive', 'session.json#afterTurn');
  return v;
}

/** The restore's check, shared by the runner and the self-test's child run. */
export function recordRestore(ctx, prefix, rec) {
  const others = rec.othersLeftAlone ?? [];
  ctx.check(`${prefix}-demo-restored`, `the target restored with git checkout -- <file> only (nothing broader); it equals HEAD afterwards; any other changed path is left alone and reported`,
    `${rec.changedBefore?.length ? `restored (${rec.commands.map((c) => `${c.command}: ${c.ok ? 'ok' : c.error}`).join('; ')})` : 'nothing to restore'}; target ${rec.targetClean ? 'equals HEAD' : 'does NOT equal HEAD'}${others.length ? `; ${others.length} other changed paths left alone: ${others.map((o) => `${o.code.trim() || o.code} ${o.path}`).join(', ')}` : ''}`,
    Boolean(rec.targetClean), 'session.json#restore');
}
