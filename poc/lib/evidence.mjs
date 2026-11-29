// Evidence writer, redaction and token scan (docs/12-proof-of-concept-plan.md,
// "Expected evidence"). Everything written outside evidence/.raw/ goes through redact().
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { APPDATA, HOME, LOCALAPPDATA } from './paths.mjs';

const GITHUB_TOKEN = /(?:gh[opusr]_|github_pat_)[A-Za-z0-9_]{8,}/g;

// Secret values seen during the run (registry tokens, endpoint paths). Held in memory only.
const secrets = new Set();

/** Remembers a secret value so that redact() removes it and scanTree() looks for it. */
export function registerSecret(value) {
  if (typeof value === 'string' && value.length >= 8) secrets.add(value);
}

const jsonEscaped = (s) => JSON.stringify(s).slice(1, -1);

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Profile paths are shown as environment variables, in raw, JSON-escaped, forward-slash and
// file-URI form (`c%3A/Users/...`, as the 1.148.0 server logs its extensions folder).
const PATH_ALIASES = [
  [LOCALAPPDATA, '%LOCALAPPDATA%'],
  [APPDATA, '%APPDATA%'],
  [HOME, '%USERPROFILE%'],
].flatMap(([p, alias]) =>
  [jsonEscaped(p), p, p.replace(/\\/g, '/'), p.replace(/\\/g, '/').replace(':', '%3A')].map((variant) => [new RegExp(escapeRegExp(variant), 'gi'), alias]),
);

export function redact(text) {
  let out = String(text);
  for (const s of secrets) out = out.split(s).join('[REDACTED]').split(jsonEscaped(s)).join('[REDACTED]');
  out = out.replace(GITHUB_TOKEN, '[REDACTED]');
  for (const [re, alias] of PATH_ALIASES) out = out.replace(re, alias);
  return out;
}

/**
 * CLI help text made safe for evidence. The help of `code agent ps`, `stop` and `logs` (staged
 * 1.148.0) shows an example address with a placeholder token in its query; the parameter name is
 * written `<tkn>` so the scan's tkn-parameter rule keeps meaning "a real address leaked".
 */
export const helpTextForEvidence = (text) => redact(String(text)).replace(/([?&])tkn=/gi, '$1<tkn>=');

/** `<UTC timestamp>-<experiment>-<n>`, where n counts this experiment's run folders in parentDir. */
export function newRunId(experiment, parentDir) {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const suffix = new RegExp(`-${experiment}-(\\d+)$`);
  const earlier = existsSync(parentDir) ? readdirSync(parentDir).map((d) => Number(suffix.exec(d)?.[1] ?? 0)) : [];
  return `${stamp}-${experiment}-${Math.max(0, ...earlier) + 1}`;
}

/** Writes redacted files into one run folder. */
export class EvidenceWriter {
  constructor(dir) {
    this.dir = dir;
    this.files = [];
  }

  writeText(name, text) {
    const file = path.join(this.dir, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, redact(text));
    if (!this.files.includes(name)) this.files.push(name);
    return file;
  }

  writeJson(name, value) {
    return this.writeText(name, `${JSON.stringify(value, null, 2)}\n`);
  }
}

// Our own run ids (20261128T225320Z-P0-1) appear in artefact paths and look base64-like, and so do
// our longer check ids (P0-06-c1-step4-endpoint-loopback-tcp: digits, both cases, 32 or more
// characters; the first real host run's scan flagged three of them, 2026-11-29). Both are blanked
// before the base64-like rule; check ids are the experiment prefix, an optional step number or S,
// then lowercase words only, which a random token practically never is.
const RUN_ID = /\d{8}T\d{6}Z-[A-Za-z0-9]+-\d+/g;
const CHECK_ID = /\b(?:P0|E(?:1[0-2]|[1-9]))(?:-(?:\d{2}|S))*(?:-[a-z0-9]+)+\b/g;
/** The CLI's server folder names, `Stable-<40-hex commit>` (cli-data\servers\, 1.148.0): base64-like, not secret. */
export const VSCODE_SERVER_FOLDER = /\b(?:Stable|Insiders|Exploration)-[0-9a-f]{40}\b/g;

// Token-like patterns. A hit is reported by file, line and length only, never by value.
const SCAN_RULES = [
  { id: 'token-field-name', re: /connectiontoken/gi },
  { id: 'github-token-prefix', re: GITHUB_TOKEN },
  { id: 'pipe-path', re: /[\\/]{2,4}[.?][\\/]{1,2}pipe[\\/]/gi },
  { id: 'agent-host-pipe-name', re: /vscode-agent-host-[0-9a-f]{8,}/gi },
  { id: 'tkn-parameter', re: /[?&]tkn=/gi },
  // Long base64-like runs with digits and both letter cases. Hex hashes and ids have no
  // capitals. Run ids are blanked first, so text around them is still tested.
  {
    id: 'base64-like',
    re: /[A-Za-z0-9+/_-]{32,}={0,2}/g,
    keep: (s) => /\d/.test(s) && /[a-z]/.test(s) && /[A-Z]/.test(s),
    prepare: (line) => line.replace(RUN_ID, ' ').replace(CHECK_ID, ' ').replace(VSCODE_SERVER_FOLDER, ' '),
  },
];

/** Scans every file under root, except folders named in skip, for token-like strings. */
export function scanTree(root, { skip = ['.raw'] } = {}) {
  const hits = [];
  const counts = Object.fromEntries([...SCAN_RULES.map(({ id }) => [id, 0]), ['known-secret', 0]]);
  let files = 0;
  const known = [...secrets].flatMap((s) => [s, jsonEscaped(s)]);

  const walk = (dir) => {
    for (const d of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, d.name);
      if (d.isDirectory()) {
        if (!skip.includes(d.name)) walk(full);
        continue;
      }
      if (!d.isFile()) continue;
      files += 1;
      const rel = path.relative(root, full).split(path.sep).join('/');
      readFileSync(full, 'utf8').split(/\r?\n/).forEach((line, i) => {
        for (const { id, re, keep, prepare } of SCAN_RULES) {
          for (const m of (prepare ? prepare(line) : line).matchAll(re)) {
            if (keep && !keep(m[0])) continue;
            counts[id] += 1;
            hits.push({ file: rel, line: i + 1, rule: id, length: m[0].length });
          }
        }
        if (known.some((s) => line.includes(s))) {
          counts['known-secret'] += 1;
          hits.push({ file: rel, line: i + 1, rule: 'known-secret' });
        }
      });
    }
  };
  if (existsSync(root)) walk(root);
  return {
    scannedAt: new Date().toISOString(),
    root: path.relative(path.dirname(root), root),
    skipped: skip,
    filesScanned: files,
    knownSecretsChecked: secrets.size,
    totalHits: hits.length,
    counts,
    hits: hits.slice(0, 100),
  };
}
