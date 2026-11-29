// Evidence writer, redaction and token scan (docs/12-proof-of-concept-plan.md,
// "Expected evidence"). Everything written outside evidence/.raw/ goes through redact().
//
// The repository is public (since 2026-11-29), so besides tokens the writer also removes, and the
// scan also counts: GitHub logins registered during the run (the account guard's expected login
// and the label the token bridge reports), this machine's name, the Windows account name, user
// SIDs and raw profile paths.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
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

/** A whole-word, case-insensitive match of an identifier (logins and host names have letters, digits and hyphens). */
const wordRe = (s) => new RegExp(`(?<![A-Za-z0-9-])${escapeRegExp(s)}(?![A-Za-z0-9-])`, 'gi');

// Identifiers that are private but not secret: GitHub logins seen in this run (account guard).
// Held in memory only; redact() writes them as [account] and scanTree() counts any copy.
const identifiers = new Map();

/** Remembers a login so that redact() replaces it with [account] and scanTree() looks for it. */
export function registerIdentifier(value) {
  const v = typeof value === 'string' ? value.trim() : '';
  if (v.length >= 2 && v.length <= 100 && !identifiers.has(v.toLowerCase())) identifiers.set(v.toLowerCase(), wordRe(v));
}

/** Windows account names too common to scrub as words (they would garble text such as `read:user`). */
const COMMON_WORDS = new Set(['user', 'users', 'admin', 'administrator', 'owner', 'dev', 'test', 'guest', 'default', 'public', 'system', 'root', 'home', 'local', 'code']);
const machineWords = (() => {
  const out = [];
  const add = (kind, label, v) => {
    const s = String(v ?? '').trim();
    if (s.length >= 3 && !COMMON_WORDS.has(s.toLowerCase())) out.push({ kind, label, re: wordRe(s) });
  };
  try {
    add('machine-name', '[machine]', os.hostname());
  } catch {
    // none
  }
  try {
    add('os-user-name', '[os-user]', os.userInfo().username);
  } catch {
    // none
  }
  return out;
})();

/** User SIDs (domain or local accounts, and Entra ID accounts); capability SIDs (S-1-15-3-) are kept. */
const USER_SID = /\bS-1-(?:5-21|12-1)(?:-\d+){3,4}\b/g;
/** A Windows profile path that escaped the %USERPROFILE% alias (another user's, or an unusual spelling). */
const RAW_PROFILE_PATH = /\b[A-Za-z]:(?:\\{1,2}|\/)Users(?:\\{1,2}|\/)(?!(?:Public|Default|All Users)\b)[^\\/\s"'<>|*?%]+/gi;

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
  out = out.replace(USER_SID, '[user-sid]').replace(RAW_PROFILE_PATH, (m) => m.replace(/Users([\\/]{1,2}).*$/i, 'Users$1[profile]'));
  for (const re of identifiers.values()) out = out.replace(re, '[account]');
  for (const w of machineWords) out = out.replace(w.re, w.label);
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

/**
 * Keys whose values identify the owner's requests at the Copilot service. The 1.148.0 host puts
 * them under `chat/usage` `_meta["vscode.modelCall"]` (run 20261129T202203Z-P0-9: `apiCallId`,
 * `providerCallId`, `serviceRequestId`, `sdkSessionId`, `eventId`). They are not secrets, but they
 * have no use in a public repository, so the evidence writer replaces their values, at any depth,
 * with SERVICE_ID_MARKER. They stay only in the git-ignored `.raw/` traffic (which redact() alone
 * writes, so it keeps them), and the token scan counts any value that is not the marker
 * (rule `service-request-id`).
 */
export const SERVICE_ID_KEYS = ['apiCallId', 'providerCallId', 'serviceRequestId', 'sdkSessionId', 'eventId'];
export const SERVICE_ID_MARKER = '[service-id]';
const SERVICE_KEY_ALT = SERVICE_ID_KEYS.join('|');

/** A deep copy with the value of every SERVICE_ID_KEYS key (any depth) replaced by SERVICE_ID_MARKER. */
export function scrubServiceIds(value) {
  if (Array.isArray(value)) return value.map(scrubServiceIds);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, SERVICE_ID_KEYS.includes(k) && v != null && typeof v !== 'object' ? SERVICE_ID_MARKER : scrubServiceIds(v)]));
  }
  return value;
}

/**
 * The same for text: `"<key>": "<value>"` (or a number) in JSON, and its escaped form inside a
 * JSON string (`\"<key>\":\"<value>\"`), get the marker as value.
 */
// A JSON string value, and the same value as it appears inside another JSON string (each
// backslash doubled, each quote escaped): an inner escaped backslash is four backslashes, an inner
// escaped quote three backslashes and a quote, the terminator one backslash and a quote.
const PLAIN_VALUE = String.raw`(?:"(?:[^"\\]|\\.)*"|-?\d[\d.eE+-]*)`;
const ESCAPED_VALUE = String.raw`\\"(?:\\\\\\\\|\\\\\\"|\\\\[^"\\]|[^"\\])*\\"`;
const PLAIN_SERVICE_ID = new RegExp(String.raw`("(?:${SERVICE_KEY_ALT})"\s*:\s*)${PLAIN_VALUE}`, 'g');
const ESCAPED_SERVICE_ID = new RegExp(String.raw`(\\"(?:${SERVICE_KEY_ALT})\\"\s*:\s*)${ESCAPED_VALUE}`, 'g');

export function scrubServiceIdsText(text) {
  return String(text).replace(PLAIN_SERVICE_ID, `$1"${SERVICE_ID_MARKER}"`).replace(ESCAPED_SERVICE_ID, `$1\\"${SERVICE_ID_MARKER}\\"`);
}

/** Writes redacted files into one run folder; service request identifiers get SERVICE_ID_MARKER. */
export class EvidenceWriter {
  constructor(dir) {
    this.dir = dir;
    this.files = [];
  }

  writeText(name, text) {
    const file = path.join(this.dir, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, scrubServiceIdsText(redact(text)));
    if (!this.files.includes(name)) this.files.push(name);
    return file;
  }

  writeJson(name, value) {
    return this.writeText(name, `${JSON.stringify(scrubServiceIds(value), null, 2)}\n`);
  }
}

// Our own run ids (20261128T225320Z-P0-1) appear in artefact paths and look base64-like, and so do
// our longer check ids (P0-06-c1-step4-endpoint-loopback-tcp: digits, both cases, 32 or more
// characters; the first real host run's scan flagged three of them, 2026-11-29). Both are blanked
// before the base64-like rule; check ids are the experiment prefix, an optional step number or S,
// then lowercase words only, which a random token practically never is.
const RUN_ID = /\d{8}T\d{6}Z-[A-Za-z0-9]+-\d+/g;
// `FC` is the file-change runner's prefix (P0-FC-..., poc/preflight/p0-file-change.mjs).
const CHECK_ID = /\b(?:P0|E(?:1[0-2]|[1-9]))(?:-(?:\d{2}|S|FC))*(?:-[a-z0-9]+)+\b/g;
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
  // Private identifiers a public repository must not carry (2026-11-29).
  { id: 'user-sid', re: USER_SID },
  { id: 'profile-path', re: RAW_PROFILE_PATH, keep: (s) => !/Users[\\/]{1,2}\[profile\]$/i.test(s) },
  // Service request identifiers (SERVICE_ID_KEYS) with any value but the marker, plain or escaped.
  { id: 'service-request-id', re: new RegExp(`\\\\?"(?:${SERVICE_KEY_ALT})\\\\?"\\s*:\\s*(?!\\\\?"\\[service-id\\]\\\\?")(?:\\\\?"|-?\\d)`, 'g') },
];

/** Scans every file under root, except folders named in skip, for token-like strings and private identifiers. */
export function scanTree(root, { skip = ['.raw'] } = {}) {
  const hits = [];
  const rules = [
    ...SCAN_RULES,
    ...[...identifiers.values()].map((re) => ({ id: 'known-identifier', re })),
    ...machineWords.map((w) => ({ id: w.kind, re: w.re })),
  ];
  const counts = Object.fromEntries([...SCAN_RULES.map(({ id }) => [id, 0]), ['known-identifier', 0], ['machine-name', 0], ['os-user-name', 0], ['known-secret', 0]]);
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
        for (const { id, re, keep, prepare } of rules) {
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
    knownIdentifiersChecked: identifiers.size,
    machineWordsChecked: machineWords.map((w) => w.kind),
    totalHits: hits.length,
    counts,
    hits: hits.slice(0, 100),
  };
}
