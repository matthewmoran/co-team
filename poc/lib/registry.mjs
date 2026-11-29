// Read-only listing of VS Code's agent host endpoint registry,
// <userDataPath>\agent-host\local-endpoint\entries\*.json (schema version 2; Documented in
// source only, see docs/02-technical-research.md). Each file is parsed in memory and only
// non-secret fields are returned. The connection token, endpoint path, instance id and
// tunnel name go to onSecret (for redaction and the token scan) and nowhere else.
// Nothing here connects to a host.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const str = (v) => (typeof v === 'string' ? v : null);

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
    let entry;
    try {
      entry = JSON.parse(readFileSync(path.join(dir, name), 'utf8'));
    } catch {
      // The parser's message can quote the file's text, so only the fact is kept.
      result.entries.push({ readable: false });
      continue;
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
    });
    entry = undefined;
  }
  result.entries.sort((a, b) => (a.pid ?? 0) - (b.pid ?? 0));
  return result;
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
