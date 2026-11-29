// Read-only folder snapshot: relative path, size, modification time and SHA-256 of every
// file. Contents are hashed, never kept. Links and junctions are recorded, not followed.
// Used for %USERPROFILE%\.copilot in P0 and after each experiment (safety rule 5).
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, lstatSync, readdirSync } from 'node:fs';
import path from 'node:path';

function sha256File(file) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    createReadStream(file, { flags: 'r' })
      .on('data', (chunk) => hash.update(chunk))
      .on('end', () => resolve(hash.digest('hex')))
      .on('error', reject);
  });
}

export async function snapshotDir(root) {
  const taken = new Date().toISOString();
  if (!existsSync(root)) return { root, takenAt: taken, exists: false, fileCount: 0, totalBytes: 0, files: [] };
  const files = [];
  const links = [];
  const errors = [];
  const rel = (p) => path.relative(root, p).split(path.sep).join('/');

  const walk = async (dir) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch (e) {
      errors.push({ path: rel(dir) || '.', error: e.code ?? 'error' });
      return;
    }
    for (const d of entries) {
      const full = path.join(dir, d.name);
      if (d.isSymbolicLink()) links.push({ path: rel(full) });
      else if (d.isDirectory()) await walk(full);
      else if (d.isFile()) {
        try {
          const st = lstatSync(full);
          files.push({ path: rel(full), size: st.size, mtime: st.mtime.toISOString(), sha256: await sha256File(full) });
        } catch (e) {
          errors.push({ path: rel(full), error: e.code ?? 'error' });
        }
      }
    }
  };
  await walk(root);
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return {
    root,
    takenAt: taken,
    exists: true,
    fileCount: files.length,
    totalBytes: files.reduce((n, f) => n + f.size, 0),
    links,
    errors,
    files,
  };
}

/** Paths added, removed or changed (size, mtime or hash) between two snapshots. */
export function compareSnapshots(before, after) {
  const index = (s) => new Map((s.files ?? []).map((f) => [f.path, f]));
  const a = index(before);
  const b = index(after);
  const added = [...b.keys()].filter((p) => !a.has(p));
  const removed = [...a.keys()].filter((p) => !b.has(p));
  const changed = [...a.keys()].filter((p) => {
    const x = a.get(p);
    const y = b.get(p);
    return y && (x.size !== y.size || x.mtime !== y.mtime || x.sha256 !== y.sha256);
  });
  const existence = before.exists === after.exists;
  return { unchanged: existence && !added.length && !removed.length && !changed.length, added, removed, changed };
}
