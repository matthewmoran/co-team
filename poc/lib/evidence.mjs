// Evidence writer, redaction and token scan (docs/12-proof-of-concept-plan.md,
// "Expected evidence"). Everything written outside evidence/.raw/ goes through redact().
//
// The repository is public (since 2026-11-29), so besides tokens the writer also removes, and the
// scan also counts: GitHub logins registered during the run (the account guard's expected login
// and the label the token bridge reports), this machine's name, the Windows account name, user
// SIDs and raw profile paths.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { APPDATA, EVIDENCE_DIR, HOME, LOCALAPPDATA } from './paths.mjs';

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
export function registerIdentifier(value, label = '[account]') {
  const v = typeof value === 'string' ? value.trim() : '';
  if (v.length >= 2 && v.length <= 200 && !identifiers.has(v.toLowerCase())) identifiers.set(v.toLowerCase(), { re: wordRe(v), label });
}

/**
 * Remembers an organization, enterprise or internal host name of the enterprise binding
 * (`privateNames`, 2026-11-29): redact() writes it as [private], in plain and encoded forms, and
 * scanTree() counts any copy (rule known-identifier).
 */
export const registerPrivateName = (value) => registerIdentifier(value, '[private]');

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

/** The plain redactions: known secrets, GitHub tokens, profile paths, SIDs, logins, machine words. */
function redactPlain(text) {
  let out = String(text);
  for (const s of secrets) out = out.split(s).join('[REDACTED]').split(jsonEscaped(s)).join('[REDACTED]');
  out = out.replace(GITHUB_TOKEN, '[REDACTED]');
  for (const [re, alias] of PATH_ALIASES) out = out.replace(re, alias);
  out = out.replace(USER_SID, '[user-sid]').replace(RAW_PROFILE_PATH, (m) => m.replace(/Users([\\/]{1,2}).*$/i, 'Users$1[profile]'));
  for (const { re, label } of identifiers.values()) out = out.replace(re, label);
  for (const w of machineWords) out = out.replace(w.re, w.label);
  return out;
}

// ---------------------------------------------------------------- encoded forms
//
// Run 20261129T213337Z-P0-10: the 1.148.0 host's edit confirmation carried an `after.content` URI
// `pending-edit-content://<hex>/<toolCallId>/<hex>` whose last segment is the hex of the target's
// absolute path, the owner's real profile path included. The plain redactor missed it because it
// was hex. So redact() also decodes encoded runs: every hex run of 24 or more digits of even length
// (as UTF-8, else UTF-16LE) and every base64 or base64url run of 24 or more characters. A run whose
// decoding is text and in which the plain redactor would change anything is replaced by the same
// encoding of the redacted text (so `pending-edit-content://...` keeps a meaningful value, the hex
// of `%USERPROFILE%\...`); if it cannot be re-encoded, by ENCODED_MARKER. A run whose decoding is
// not text (hashes, UUIDs, random ids, tokens) or holds nothing to redact is left exactly as it is.

/** Hex runs: 24 or more hex digits, an even number, not part of a longer alphanumeric run. */
export const HEX_RUN = /(?<![0-9A-Za-z])(?:[0-9a-fA-F]{2}){12,}(?![0-9A-Za-z])/g;
/** Base64 and base64url runs of 24 or more characters (with optional padding). */
export const BASE64_RUN = /(?<![A-Za-z0-9+/_-])[A-Za-z0-9+/_-]{24,}={0,2}(?![A-Za-z0-9+/=_-])/g;
/** The same without `/`: the segments of a run that is a path or URI, for the scan's base64-like rule. */
const BASE64_SEGMENT = /(?<![A-Za-z0-9+_-])[A-Za-z0-9+_-]{24,}={0,2}(?![A-Za-z0-9+=_-])/g;
export const ENCODED_MARKER = '[encoded-redacted]';
const NOT_TEXT = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F�]/;

/** True when a decoding is plausibly text: no control or replacement characters, mostly printable ASCII. */
export function looksLikeText(s) {
  if (typeof s !== 'string' || s.length < 8 || NOT_TEXT.test(s)) return false;
  const ascii = s.match(/[\x20-\x7E]/g)?.length ?? 0;
  return ascii >= 0.8 * s.length;
}

/** The text decodings of one encoded run: [{ encoding, text }], possibly empty. */
export function decodeRun(run, kind) {
  const out = [];
  if (kind === 'hex') {
    const buf = Buffer.from(run, 'hex');
    const u8 = buf.toString('utf8');
    if (looksLikeText(u8)) out.push({ encoding: 'hex-utf8', text: u8 });
    else if (buf.length % 2 === 0) {
      const u16 = buf.toString('utf16le');
      if (looksLikeText(u16)) out.push({ encoding: 'hex-utf16le', text: u16 });
    }
    return out;
  }
  const body = run.replace(/=+$/, '');
  if (body.length % 4 === 1) return out;
  const url = /[-_]/.test(body);
  if (url && /[+/]/.test(body)) return out;
  const text = Buffer.from(body, url ? 'base64url' : 'base64').toString('utf8');
  if (looksLikeText(text)) out.push({ encoding: url ? 'base64url' : 'base64', text });
  return out;
}

function encodeAs(encoding, text, original) {
  if (encoding === 'hex-utf8' || encoding === 'hex-utf16le') {
    const hex = Buffer.from(text, encoding === 'hex-utf8' ? 'utf8' : 'utf16le').toString('hex');
    return /[A-F]/.test(original) && !/[a-f]/.test(original) ? hex.toUpperCase() : hex;
  }
  const padded = /=$/.test(original);
  let b = Buffer.from(text, 'utf8').toString(encoding === 'base64url' ? 'base64url' : 'base64');
  if (!padded) b = b.replace(/=+$/, '');
  else if (encoding === 'base64url') while (b.length % 4) b += '=';
  return b;
}

/** Replaces encoded runs whose text decoding holds something to redact (depth: nested encodings). */
function redactEncoded(text, depth = 0) {
  const pass = (input, re, kind) => input.replace(re, (run) => {
    for (const d of decodeRun(run, kind)) {
      const cleaned = redactAll(d.text, depth + 1);
      if (cleaned !== d.text) {
        try {
          return encodeAs(d.encoding, cleaned, run);
        } catch {
          return ENCODED_MARKER;
        }
      }
    }
    return run;
  });
  return pass(pass(String(text), HEX_RUN, 'hex'), BASE64_RUN, 'base64');
}

function redactAll(text, depth = 0) {
  return redactPlain(depth < 2 ? redactEncoded(text, depth) : String(text));
}

export function redact(text) {
  return redactAll(text, 0);
}

/**
 * The encoded runs of a line whose text decoding holds something to redact: [{ kind, encoding,
 * length }] (never the value). The scan counts each as rule `encoded-private`.
 */
export function encodedPrivateRuns(line) {
  const hits = [];
  for (const [re, kind] of [[HEX_RUN, 'hex'], [BASE64_RUN, 'base64']]) {
    for (const m of String(line).matchAll(re)) {
      for (const d of decodeRun(m[0], kind)) if (redactAll(d.text, 1) !== d.text) hits.push({ kind, encoding: d.encoding, length: m[0].length });
    }
  }
  return hits;
}

/** Blanks encoded runs that decode to text (they are not random tokens), for the scan's base64-like rule. */
const blankTextRuns = (line) => line
  .replace(HEX_RUN, (r) => (decodeRun(r, 'hex').length ? ' ' : r))
  .replace(BASE64_SEGMENT, (r) => (decodeRun(r, 'base64').length ? ' ' : r));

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

// ---------------------------------------------------------------- session ids in file listings
//
// Copilot session ids reach evidence also as file names (2026-11-30, pre-push review): the host's
// own copilot home lists session-state/.session-operation-locks/<uuid>.lock (the same uuids as the
// scrubbed sdkSessionId values, D47), and the snapshots of %USERPROFILE%\.copilot list
// session-state/<uuid>/..., session-state/.session-operation-locks/<uuid>.lock and ide/<uuid>.lock.
// They are not secrets, but they identify the owner's sessions, so the writer replaces each such
// uuid with a placeholder: `<id-` + the first 8 hex digits of sha256(uuid + ':' + run id) + `>`.
// It is stable within a run (two paths with the same id still match), cannot be turned back into
// the id, and the same id gets another placeholder in another run. Only uuids right after those
// folder names are touched, with `/`, `\` or a JSON-escaped `\\` as separator; session, chat and
// turn uuids we mint ourselves stay. Masking is idempotent. Attribution and classification work on
// the raw paths in memory (lib/runner.mjs); only what is written is masked.
const LISTING_UUID = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
const LISTING_SEP = String.raw`(?:/|\\{1,2})`;
const LISTING_PREFIX = String.raw`(?<![A-Za-z0-9_.-])(?:session-state${LISTING_SEP}(?:\.session-operation-locks${LISTING_SEP})?|ide${LISTING_SEP})`;
/** A uuid right after session-state/, session-state/.session-operation-locks/ or ide/ (any separator form). */
export const LISTED_SESSION_ID = new RegExp(`(${LISTING_PREFIX})(${LISTING_UUID})(?![0-9a-fA-F-])`, 'g');

/** The placeholder for one listed id in one run (the uuid in lower case). */
export const listedIdPlaceholder = (uuid, runId) => `<id-${createHash('sha256').update(`${String(uuid).toLowerCase()}:${runId}`).digest('hex').slice(0, 8)}>`;

/** Masks every listed session id in a text (pure, idempotent). */
export function maskListedSessionIds(text, runId) {
  return String(text).replace(LISTED_SESSION_ID, (m, prefix, uuid) => `${prefix}${listedIdPlaceholder(uuid, runId)}`);
}

/** How many unmasked listed session ids a text holds. */
export const countListedSessionIds = (text) => [...String(text).matchAll(LISTED_SESSION_ID)].length;

const RUN_ID_SEGMENT = /^\d{8}T\d{6}Z-[A-Za-z0-9]+-\d+$/;
/** The run a path belongs to: its last path segment that is a run id, or null. */
export const runIdInPath = (p) => String(p).split(/[\\/]/).filter((s) => RUN_ID_SEGMENT.test(s)).pop() ?? null;

/**
 * Evidence files that were public before listings were masked (on origin since 2026-11-29). They
 * stay byte-identical to their public versions, so the scan exempts exactly these paths (relative
 * to poc/evidence/) from rule `session-id-in-listing`; nothing else is exempt.
 */
export const PUBLIC_UNMASKED_EVIDENCE = Object.freeze([
  'preflight/20261128T225320Z-P0-1/copilot-snapshot.json',
  'preflight/20261128T225705Z-P0-2/copilot-snapshot.json',
  'preflight/20261129T144855Z-P0-3/copilot-snapshot.json',
  'safety/20261128T225320Z-P0-1/copilot-after.json',
  'safety/20261128T225705Z-P0-2/copilot-after.json',
  'safety/20261129T144855Z-P0-3/copilot-after.json',
  'safety/20261129T145444Z-P0-4/copilot-before.json',
  'safety/20261129T145444Z-P0-4/copilot-after.json',
]);
const PUBLIC_UNMASKED_ABS = new Set(PUBLIC_UNMASKED_EVIDENCE.map((p) => path.resolve(EVIDENCE_DIR, p).toLowerCase()));

/**
 * One committed evidence file's text masked as the writer masks at write time, with the file's own
 * run id (from its folder name; `evidence` for a file outside a run folder). The working-tree
 * rewrite and the history rebuild both use this. relPath is relative to poc/evidence/. Returns
 * { text, replaced, skipped }; the public files are returned unchanged.
 */
export function maskEvidenceFile(relPath, text) {
  const rel = String(relPath).split('\\').join('/');
  if (PUBLIC_UNMASKED_EVIDENCE.includes(rel)) return { text, replaced: 0, skipped: 'public before listings were masked' };
  const replaced = countListedSessionIds(text);
  if (!replaced) return { text, replaced: 0, skipped: null };
  // The same run id the writer of that folder uses (EvidenceWriter: run id, else folder name).
  const dir = path.posix.dirname(rel);
  const scope = runIdInPath(dir) ?? (dir === '.' ? 'evidence' : path.posix.basename(dir));
  return { text: maskListedSessionIds(text, scope), replaced, skipped: null };
}

/**
 * maskEvidenceFile on a file's bytes (the working-tree rewrite and the history rebuild call this,
 * so both produce the same bytes). A file whose bytes are not plain UTF-8 text is refused (throws)
 * when it would need masking. Returns { buf, replaced, skipped }.
 */
export function maskEvidenceBytes(relPath, buf) {
  const text = buf.toString('utf8');
  if (!countListedSessionIds(text)) return { buf, replaced: 0, skipped: null };
  if (!Buffer.from(text, 'utf8').equals(buf)) throw new Error(`${relPath}: not plain UTF-8 text; not masked`);
  const r = maskEvidenceFile(relPath, text);
  return { buf: r.replaced ? Buffer.from(r.text, 'utf8') : buf, replaced: r.replaced, skipped: r.skipped };
}

/**
 * Writes redacted files into one run folder; service request identifiers get SERVICE_ID_MARKER and
 * listed session ids a placeholder (run id: `runId`, else the folder's run id, else its name).
 */
export class EvidenceWriter {
  constructor(dir, { runId = null } = {}) {
    this.dir = dir;
    this.files = [];
    this.runId = runId ?? runIdInPath(dir) ?? path.basename(dir);
  }

  writeText(name, text) {
    const file = path.join(this.dir, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, maskListedSessionIds(scrubServiceIdsText(redact(text)), this.runId));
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
/** The model's tool call ids as the 1.148.0 Copilot harness reports them (`toolu_` and 24 characters): ids, not secrets. */
const TOOL_CALL_ID = /\btoolu_[A-Za-z0-9]{16,40}\b/g;

// Token-like patterns. A hit is reported by file, line and length only, never by value.
const SCAN_RULES = [
  { id: 'token-field-name', re: /connectiontoken/gi },
  { id: 'github-token-prefix', re: GITHUB_TOKEN },
  { id: 'pipe-path', re: /[\\/]{2,4}[.?][\\/]{1,2}pipe[\\/]/gi },
  { id: 'agent-host-pipe-name', re: /vscode-agent-host-[0-9a-f]{8,}/gi },
  { id: 'tkn-parameter', re: /[?&]tkn=/gi },
  // Long base64-like runs with digits and both letter cases. Hex hashes and ids have no
  // capitals. Run ids are blanked first, so text around them is still tested.
  // Since run 20261129T213337Z-P0-10 also blanked first: the model's tool call ids (`toolu_...`,
  // which sit between `/` in the host's pending-edit-content URIs) and encoded runs that decode to
  // text (the hex of a session URI or a redacted path, the base64 segment of a changeset scope).
  // Those are not random tokens; rule `encoded-private` checks what such text holds.
  {
    id: 'base64-like',
    re: /[A-Za-z0-9+/_-]{32,}={0,2}/g,
    keep: (s) => /\d/.test(s) && /[a-z]/.test(s) && /[A-Z]/.test(s),
    prepare: (line) => blankTextRuns(line.replace(RUN_ID, ' ').replace(CHECK_ID, ' ').replace(VSCODE_SERVER_FOLDER, ' ').replace(TOOL_CALL_ID, ' ')),
  },
  // Private identifiers a public repository must not carry (2026-11-29).
  { id: 'user-sid', re: USER_SID },
  { id: 'profile-path', re: RAW_PROFILE_PATH, keep: (s) => !/Users[\\/]{1,2}\[profile\]$/i.test(s) },
  // Service request identifiers (SERVICE_ID_KEYS) with any value but the marker, plain or escaped.
  { id: 'service-request-id', re: new RegExp(`\\\\?"(?:${SERVICE_KEY_ALT})\\\\?"\\s*:\\s*(?!\\\\?"\\[service-id\\]\\\\?")(?:\\\\?"|-?\\d)`, 'g') },
  // A Copilot session id in a file listing that the writer did not mask (2026-11-30). The files in
  // PUBLIC_UNMASKED_EVIDENCE, public before masking, are exempt by name (scanFile).
  { id: 'session-id-in-listing', re: LISTED_SESSION_ID },
];

/** The scan's rules, counters and per-file scanner, shared by scanTree and scanText. */
function scanner() {
  const hits = [];
  const rules = [
    ...SCAN_RULES,
    ...[...identifiers.values()].map(({ re }) => ({ id: 'known-identifier', re })),
    ...machineWords.map((w) => ({ id: w.kind, re: w.re })),
  ];
  const counts = Object.fromEntries([...SCAN_RULES.map(({ id }) => [id, 0]), ['known-identifier', 0], ['machine-name', 0], ['os-user-name', 0], ['known-secret', 0], ['encoded-private', 0]]);
  const known = [...secrets].flatMap((s) => [s, jsonEscaped(s)]);
  const scanFile = (rel, text, abs = null) => {
    // Exempt by name only: the eight files that were public before listings were masked.
    const publicUnmasked = abs !== null && PUBLIC_UNMASKED_ABS.has(path.resolve(abs).toLowerCase());
    text.split(/\r?\n/).forEach((line, i) => {
      for (const { id, re, keep, prepare } of rules) {
        if (id === 'session-id-in-listing' && publicUnmasked) continue;
        for (const m of (prepare ? prepare(line) : line).matchAll(re)) {
          if (keep && !keep(m[0])) continue;
          counts[id] += 1;
          hits.push({ file: rel, line: i + 1, rule: id, length: m[0].length });
        }
      }
      if (known.some((k) => line.includes(k))) {
        counts['known-secret'] += 1;
        hits.push({ file: rel, line: i + 1, rule: 'known-secret' });
      }
      // Hex, base64 or base64url runs whose text decoding holds a profile path, a login, a
      // machine name, a token or another redactable value (since run P0-10).
      for (const e of encodedPrivateRuns(line)) {
        counts['encoded-private'] += 1;
        hits.push({ file: rel, line: i + 1, rule: 'encoded-private', encoding: e.encoding, length: e.length });
      }
    });
  };
  return { hits, counts, scanFile };
}

/**
 * Scans one text with exactly the rules scanTree applies to committed evidence (tools/report.mjs
 * prints a report only when this finds nothing). Returns { totalHits, counts, hits } (hits by
 * line, rule and length, never by value).
 */
export function scanText(text, { name = 'text' } = {}) {
  const { hits, counts, scanFile } = scanner();
  scanFile(name, String(text));
  return { totalHits: hits.length, counts, hits: hits.slice(0, 100) };
}

/** Scans every file under root, except folders named in skip, for token-like strings and private identifiers. */
export function scanTree(root, { skip = ['.raw'] } = {}) {
  const { hits, counts, scanFile } = scanner();
  let files = 0;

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
      scanFile(rel, readFileSync(full, 'utf8'), full);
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
