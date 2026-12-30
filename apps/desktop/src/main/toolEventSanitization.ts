/**
 * Sanitize live tool events before IPC to the renderer.
 *
 * The durable harness/run-log sanitizers intentionally use a 2 KB string
 * limit. A live tool card may need a larger result preview, so this mirrors
 * the same redaction rules while retaining up to the existing 20 KB tool
 * result cap. Values remain local to the app; this is display-boundary
 * redaction, not data erasure from execution memory or durable logs.
 */
import {
  REDACTED,
  redactSecrets,
  sanitizeRunLogString,
} from '@open-bot/core';

const MAX_TOOL_EVENT_DISPLAY_STRING_CHARS = 20_000;
const MAX_TOOL_EVENT_STRUCTURED_JSON_CHARS = 1_000_000;
const MAX_TOOL_EVENT_THUMBNAIL_BASE64_CHARS = 300_000;
const MAX_TOOL_EVENT_THUMBNAIL_BYTES = 200_000;
// Keep the durable sanitizer's structural bounds without using its 2 KB text cap.
const MAX_TOOL_EVENT_ARRAY_ITEMS = 50;
const MAX_TOOL_EVENT_DEPTH = 4;

/**
 * Internal marker appended when any explicitly known Vault namespace or
 * entry could not be read. Never serialize this marker; it switches live
 * display sanitization to fail-closed mode for the whole payload.
 */
export const VAULT_SECRET_DISCOVERY_INCOMPLETE = '__OPEN_BOT_VAULT_SECRET_DISCOVERY_INCOMPLETE_9F4B7A__';

const SECRET_KEY_RE =
  /token|secret|password|passwd|pwd|api[-_]?key|access[-_]?key|authorization|authentication|auth(?!or)|credential|bearer|session|private|passphrase|cookie|signature|^sig$/i;
const TOKEN_COUNT_KEYS = new Set([
  'inputTokens',
  'outputTokens',
  'tokensUsed',
  'totalTokens',
  'tokensBefore',
  'tokensAfter',
]);

// Common provider/platform tokens, independent of the configured Vault keys.
const SECRET_VALUE_RE =
  /Bearer\s+[^\s"'<>]+|sk-[A-Za-z0-9_-]{4,}|xai-[A-Za-z0-9_-]{4,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|xapp-[A-Za-z0-9-]{10,}|sk_(?:live|test)_[A-Za-z0-9]{8,}|AIza[0-9A-Za-z_-]{30,}|npm_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|ASIA[0-9A-Z]{16}|hf_[A-Za-z0-9]{20,}|pypi-[A-Za-z0-9_-]{20,}|dckr_pat_[A-Za-z0-9_-]{20,}|SG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/i;
const SECRET_ASSIGNMENT_RE =
  /(?:^|[\s,{;?&"'])["']?(?:[A-Za-z_][A-Za-z0-9._-]*[_-])?(?:api[_-]?(?:key|token)|apikey|access[_-]?(?:key|token)|auth[_-]?token|refresh[_-]?token|token|secret|password|passwd|pwd|authorization|private[_-]?key|aws[_-]?secret[_-]?access[_-]?key|aws[_-]?access[_-]?key[_-]?id|aws[_-]?session[_-]?token|x[-_]amz[-_](?:security[-_]token|credential|signature)|session[-_]?token|signature|sig|client[_-]?(?:id[_-]?)?secret|access[_-]?key|secret[_-]?key|gh[_-]?token|github[_-]?token|passphrase|credentials?|cookie)["']?\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s"',}\]]+)/i;
const URL_USERINFO_RE = /\b[a-z][a-z0-9+.-]*:\/\/[^/@\s]+@/i;
const JWT_VALUE_RE = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/;
const PRIVATE_KEY_BLOCK_RE =
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/i;

const STRUCTURED_SECRET_FIELD_RE =
  /(?:access|refresh|id|oauth|auth)?token$|^(?:api|access|secret|signing)?key$|^(?:client)?secret$|^credentials?$|^(?:password|passwd|pwd|bearer|privatekey|cookie|signature|authorization)$/i;

/**
 * Extract opaque credential values from JSON-serialized Vault entries such
 * as MCP OAuth tokens and connector TokenSets. This lets live-event redaction
 * match an individual access/refresh token, not only the enclosing JSON blob.
 */
export function extractStructuredSecretValues(serialized: string): string[] {
  // A Vault entry starting with a JSON object/array is inspected as structured
  // token metadata. If it cannot be parsed or exceeds our inspection bound,
  // the collector must not silently treat the scan as complete.
  if (typeof serialized !== 'string' || !/^[\s]*[\[{]/.test(serialized)) return [];
  if (serialized.length > 256_000) return [VAULT_SECRET_DISCOVERY_INCOMPLETE];

  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized);
  } catch {
    return [VAULT_SECRET_DISCOVERY_INCOMPLETE];
  }

  const values = new Set<string>();
  let visited = 0;
  let incomplete = false;
  const visit = (value: unknown, depth: number): void => {
    if (depth > 8 || visited >= 512) {
      incomplete = true;
      return;
    }
    visited += 1;

    if (Array.isArray(value)) {
      if (value.length > 64) incomplete = true;
      for (const entry of value.slice(0, 64)) visit(entry, depth + 1);
      return;
    }
    if (typeof value !== 'object' || value === null) return;

    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length > 128) incomplete = true;
    for (const [key, entry] of entries.slice(0, 128)) {
      const normalizedKey = key.toLowerCase().replace(/[-_]/g, '');
      if (typeof entry === 'string' && normalizedKey.length > 0 && STRUCTURED_SECRET_FIELD_RE.test(normalizedKey)) {
        if (entry.length > 0) values.add(entry);
      } else if (entry !== null && typeof entry === 'object') {
        visit(entry, depth + 1);
      }
    }
  };

  visit(parsed, 0);
  if (incomplete) values.add(VAULT_SECRET_DISCOVERY_INCOMPLETE);
  return [...values];
}

/**
 * Read only explicitly known credential namespaces. Any incomplete scan
 * makes the returned set carry a fail-closed marker, so the caller can
 * redact every string leaf instead of trusting a partial credential set.
 *
 * The narrow reader interface lets tests inject list/read failures without
 * importing Electron's main process or depending on a real Vault backend.
 */
export interface KnownVaultSecretReader {
  listSecrets(namespace: string): string[];
  getSecret(namespace: string, key: string): string | null;
}

export function collectKnownVaultSecrets(
  vault: KnownVaultSecretReader,
  namespaces: readonly string[],
): string[] {
  const secrets = new Set<string>();
  for (const namespace of namespaces) {
    let ids: string[];
    try {
      ids = vault.listSecrets(namespace);
    } catch {
      secrets.add(VAULT_SECRET_DISCOVERY_INCOMPLETE);
      continue;
    }
    for (const id of ids) {
      try {
        const value = vault.getSecret(namespace, id);
        if (value) {
          secrets.add(value);
          for (const structuredSecret of extractStructuredSecretValues(value)) {
            secrets.add(structuredSecret);
          }
        }
      } catch {
        secrets.add(VAULT_SECRET_DISCOVERY_INCOMPLETE);
      }
    }
  }
  return [...secrets];
}

function containsCredential(value: string): boolean {
  return SECRET_VALUE_RE.test(value)
    || SECRET_ASSIGNMENT_RE.test(value)
    || URL_USERINFO_RE.test(value)
    || JWT_VALUE_RE.test(value)
    || PRIVATE_KEY_BLOCK_RE.test(value);
}

function isBoundedJpegThumbnail(key: string, value: string): boolean {
  if (
    key !== 'thumbnailBase64'
    || value.length === 0
    || value.length > MAX_TOOL_EVENT_THUMBNAIL_BASE64_CHARS
    || value.length % 4 !== 0
    || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)
  ) return false;

  const bytes = Buffer.from(value, 'base64');
  return bytes.length > 3
    && bytes.length <= MAX_TOOL_EVENT_THUMBNAIL_BYTES
    && bytes[0] === 0xff
    && bytes[1] === 0xd8
    && bytes[2] === 0xff;
}

function sanitizeValue(
  value: unknown,
  knownSecrets: readonly string[],
  depth: number,
  key = '',
): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    // Tool results may be JSON strings containing binary image previews. Parse
    // only bounded structured JSON so its syntax survives sanitization; plain
    // text retains the existing 20 KB display bound.
    const trimmed = value.trimStart();
    const structuredJsonCandidate = trimmed.startsWith('{') || trimmed.startsWith('[');
    if (
      depth < MAX_TOOL_EVENT_DEPTH
      && structuredJsonCandidate
      && value.length > MAX_TOOL_EVENT_STRUCTURED_JSON_CHARS
    ) return REDACTED;
    if (
      depth < MAX_TOOL_EVENT_DEPTH
      && structuredJsonCandidate
      && value.length > MAX_TOOL_EVENT_DISPLAY_STRING_CHARS
    ) {
      try {
        const parsed: unknown = JSON.parse(value);
        const safe = sanitizeValue(parsed, knownSecrets, depth + 1);
        const serialized = JSON.stringify(safe);
        if (serialized.length <= MAX_TOOL_EVENT_STRUCTURED_JSON_CHARS) return serialized;
        return REDACTED;
      } catch {
        // Non-JSON text continues through the ordinary display sanitizer.
      }
    }

    if (containsCredential(value)) return REDACTED;

    // The computer screenshot tool returns a bounded JPEG thumbnail as base64
    // inside its JSON result. Preserve that specific binary preview rather than
    // cutting it mid-stream and making the surrounding JSON unparseable.
    if (isBoundedJpegThumbnail(key, value)) return value;

    return redactSecrets(
      sanitizeRunLogString(value, MAX_TOOL_EVENT_DISPLAY_STRING_CHARS),
      [...knownSecrets],
    );
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (depth >= MAX_TOOL_EVENT_DEPTH) return '[nested content omitted]';
  if (Array.isArray(value)) {
    return value
      .slice(0, MAX_TOOL_EVENT_ARRAY_ITEMS)
      .map((entry) => sanitizeValue(entry, knownSecrets, depth + 1, key));
  }
  if (typeof value === 'object') {
    const safe: Record<string, unknown> = {};
    for (const [entryKey, entry] of Object.entries(value as Record<string, unknown>)) {
      const isNumericTokenCount = TOKEN_COUNT_KEYS.has(entryKey)
        && typeof entry === 'number'
        && Number.isFinite(entry);
      const sanitized = !isNumericTokenCount && SECRET_KEY_RE.test(entryKey)
        ? REDACTED
        : sanitizeValue(entry, knownSecrets, depth + 1, entryKey);
      // Assign as an own data property. Plain `safe[key] = ...` treats
      // an attacker-controlled "__proto__" key as the legacy prototype
      // setter instead of preserving it as payload data.
      Object.defineProperty(safe, entryKey, {
        value: sanitized,
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
    return safe;
  }
  return String(value);
}

function sanitizeFailClosedValue(value: unknown, depth: number): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return REDACTED;
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (depth >= MAX_TOOL_EVENT_DEPTH) return '[nested content omitted]';
  if (Array.isArray(value)) {
    return value
      .slice(0, MAX_TOOL_EVENT_ARRAY_ITEMS)
      .map((entry) => sanitizeFailClosedValue(entry, depth + 1));
  }
  if (typeof value === 'object') {
    const safe: Record<string, unknown> = {};
    for (const [entryKey, entry] of Object.entries(value as Record<string, unknown>)) {
      Object.defineProperty(safe, entryKey, {
        value: sanitizeFailClosedValue(entry, depth + 1),
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
    return safe;
  }
  return REDACTED;
}

/**
 * Return a bounded, non-mutating copy of a tool event payload safe for the
 * local renderer. Secret-shaped property names, common platform tokens and
 * known provider keys are redacted before the IPC boundary. If Vault secret
 * discovery was incomplete, redact every string leaf rather than allowing an
 * opaque credential to pass through because it did not match a known pattern.
 */
export function sanitizeToolEventPayload<T>(payload: T, knownSecrets: readonly string[] = []): T {
  if (knownSecrets.includes(VAULT_SECRET_DISCOVERY_INCOMPLETE)) {
    return sanitizeFailClosedValue(payload, 0) as T;
  }
  return sanitizeValue(payload, knownSecrets, 0) as T;
}
