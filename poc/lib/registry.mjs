// Read-only listing of VS Code's agent host endpoint registry,
// <userDataPath>\agent-host\local-endpoint\entries\*.json (schema version 2; Documented in
// source only, see docs/02-technical-research.md). Each file is parsed in memory and only
// non-secret fields are returned. The connection token, endpoint path, instance id and
// tunnel name go to onSecret (for redaction and the token scan) and nowhere else.
// Nothing here connects to a host.
//
// Each entry also carries `file`: an id for the entry file (the first 16 hex digits of SHA-256 of
// its name; the name itself is a hash over the type, PID and instance id per VS Code's source, and
// is not written), its size, the first 16 hex digits of SHA-256 of its bytes, and its modification
// time. The safety check compares these, not liveness (compareRegistryEntries): in run
// 20261129T193715Z-P0-8 another host's PID went from dead to alive while a VS Code window was
// reloaded, which the old comparison counted as a change of that entry.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const str = (v) => (typeof v === 'string' ? v : null);
const short = (data) => createHash('sha256').update(data).digest('hex').slice(0, 16);

/** True when a process with this PID exists. Signal 0 only checks; it sends nothing. */
export function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return null;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
}

export function listEndpointEntries(userDataDir, onSecret = () => {}) {
  const base = path.join(userDataDir, 'agent-host', 'local-endpoint');
  const dir = path.join(base, 'entries');
  const result = {
    entriesDir: dir,
    entriesDirExists: existsSync(dir),
    legacyMetadataFilePresent: existsSync(path.join(base, 'metadata.json')), // presence only; never read
    nonJsonFiles: 0,
    entries: [],
  };
  if (!result.entriesDirExists) return result;

  for (const name of readdirSync(dir)) {
    if (!name.toLowerCase().endsWith('.json')) {
      result.nonJsonFiles += 1;
      continue;
    }
    const full = path.join(dir, name);
    let raw;
    const file = { id: short(name), bytes: null, sha256: null, modifiedAt: null };
    try {
      raw = readFileSync(full);
      file.bytes = raw.length;
      file.sha256 = short(raw);
      file.modifiedAt = statSync(full).mtime.toISOString();
    } catch {
      result.entries.push({ readable: false, file });
      continue;
    }
    let entry;
    try {
      entry = JSON.parse(raw.toString('utf8'));
    } catch {
      // The parser's message can quote the file's text, so only the fact is kept.
      result.entries.push({ readable: false, file });
      continue;
    } finally {
      raw = undefined;
    }
    for (const secret of [entry?.connectionToken, entry?.endpoint?.path, entry?.instanceId, entry?.tunnelName]) {
      if (typeof secret === 'string') onSecret(secret);
    }
    const pid = Number.isInteger(entry?.pid) ? entry.pid : null;
    result.entries.push({
      schemaVersion: typeof entry?.schemaVersion === 'number' ? entry.schemaVersion : null,
      type: str(entry?.type),
      pid,
      pidAlive: pidAlive(pid),
      protocolVersion: str(entry?.protocolVersion),
      endpointType: str(entry?.endpoint?.type),
      file,
    });
    entry = undefined;
  }
  result.entries.sort((a, b) => (a.pid ?? 0) - (b.pid ?? 0));
  return result;
}

/**
 * Compares two listings of a registry by entry file: an entry file of another host that was
 * added, removed or changed (size or content hash) is a change; a change of only its PID's
 * liveness is not (a VS Code window reloaded, or the PID reused by another process) and is
 * returned in `liveness` for the check's detail text. Entries in `after` whose PID is one of
 * ourPids and that were not listed before are ours and left out. Listings without the `file`
 * block (evidence older than 2026-11-29 evening) are compared by their fields instead.
 * Returns { unchanged, added, removed, changed, liveness, ours, comparedBy, filesBefore, filesAfter }.
 */
export function compareRegistryEntries(beforeEntries = [], afterEntries = [], { ourPids = [] } = {}) {
  const fields = (e) => JSON.stringify([e.schemaVersion ?? null, e.type ?? null, e.pid ?? null, e.protocolVersion ?? null, e.endpointType ?? null, e.readable ?? true]);
  const key = (e) => (e.file?.id ? `file:${e.file.id}` : `fields:${fields(e)}`);
  const before = new Map(beforeEntries.map((e) => [key(e), e]));
  const ours = afterEntries.filter((e) => e.pid != null && ourPids.includes(e.pid) && !before.has(key(e)));
  const after = new Map(afterEntries.filter((e) => !ours.includes(e)).map((e) => [key(e), e]));
  const brief = (e) => ({ type: e.type ?? null, pid: e.pid ?? null, bytes: e.file?.bytes ?? null });
  const same = (x, y) => (x.file && y.file ? x.file.bytes === y.file.bytes && x.file.sha256 === y.file.sha256 : fields(x) === fields(y));
  const added = [...after.keys()].filter((k) => !before.has(k)).map((k) => brief(after.get(k)));
  const removed = [...before.keys()].filter((k) => !after.has(k)).map((k) => brief(before.get(k)));
  const changed = [...before.keys()].filter((k) => after.has(k) && !same(before.get(k), after.get(k))).map((k) => ({ ...brief(before.get(k)), bytesAfter: after.get(k).file?.bytes ?? null }));
  const liveness = [...before.keys()].filter((k) => after.has(k) && before.get(k).pidAlive !== after.get(k).pidAlive).map((k) => ({ type: before.get(k).type ?? null, pid: before.get(k).pid ?? null, before: before.get(k).pidAlive, after: after.get(k).pidAlive }));
  return {
    unchanged: !added.length && !removed.length && !changed.length,
    added, removed, changed, liveness,
    ours: ours.map(brief),
    comparedBy: [...before.values(), ...after.values()].every((e) => e.file) ? 'entry files (name id, size, content hash)' : 'entry fields (a listing without file ids)',
    filesBefore: before.size,
    filesAfter: after.size,
  };
}

/** One line for a check's observed text (registry comparison). */
export function describeRegistryComparison(c) {
  const live = c.liveness.length ? `; observation: ${c.liveness.map((l) => `PID ${l.pid} (${l.type}) ${l.before ? 'alive' : 'not alive'} -> ${l.after ? 'alive' : 'not alive'}`).join(', ')} (another host's process; liveness is not a change of its entry file)` : '';
  const ours = c.ours.length ? `; ours left out: ${c.ours.length}` : '';
  return c.unchanged
    ? `entry files of other hosts unchanged (${c.filesBefore} compared by ${c.comparedBy})${live}${ours}`
    : `another entry file changed: added ${c.added.length}, removed ${c.removed.length}, changed ${c.changed.length} (see hosts-before/after.json)${live}${ours}`;
}

/** Counts by type and liveness, e.g. { editor: { alive: 1, dead: 2 } }. */
export function countEntries(entries) {
  const byType = {};
  for (const e of entries) {
    const t = (byType[e.type ?? 'unknown'] ??= { alive: 0, dead: 0 });
    if (e.pidAlive) t.alive += 1;
    else t.dead += 1;
  }
  return { total: entries.length, byType };
}
