/**
 * PII/secret redaction for crash reports (v0.86, P2-7).
 *
 * A crash report must NEVER carry personal data: no user name, no home
 * directory path, no chat content, no API key / token. Everything the
 * collector records goes through `redactCrashText` first — message,
 * stack, and any file path inside them.
 *
 * Pure functions: no I/O, no logging. The home directory defaults to
 * `os.homedir()` when the caller does not pass one (tests pass a fake
 * home so the test never depends on the real machine).
 */

import * as os from 'node:os';
import { redactBearer, redactSecrets, REDACTED } from '../util/redact';

/** What a redacted home directory looks like inside a report. */
export const REDACTED_HOME = '<home>';
/** What a redacted user name looks like inside a report. */
export const REDACTED_USER = '<user>';

export interface RedactCrashOptions {
  /** Home directory to hide (default: `os.homedir()`). */
  homeDir?: string;
  /** User name to hide (default: `os.userInfo().username`, best-effort). */
  username?: string;
  /** Extra known secrets to blank out (exact match, via `redactSecrets`). */
  extraSecrets?: string[];
}

/** Escape a literal string for use inside a RegExp. */
function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Redact PII/secrets from free text before it is stored in a crash
 * report. Order matters: home dir first (it also hides the user name
 * inside the path), then the bare user name, then token shapes, then
 * known secrets.
 *
 * Patterns blanked out:
 *  - the home directory, in both `/home/<user>` and `C:\Users\<user>`
 *    spellings (and any path under it — the whole prefix is replaced,
 *    the tail stays, so `/home/x/project/a.ts` becomes
 *    `<home>/project/a.ts`: still useful for debugging, no PII);
 *  - the bare user name anywhere else (best-effort);
 *  - `Authorization: Bearer <token>` and bare `Bearer <token>`;
 *  - `sk-…` / `xai-…` / `sk-ant-…`-style keys (any run of 20+ token
 *    chars after a known key prefix);
 *  - `api_key` / `apikey` / `token` / `password` / `passwd` assignments
 *    (`key=value`, `key: value`, JSON `"key": "value"`);
 *  - long hex/base64-looking runs (32+ chars) that appear right after
 *    the word `key` or `secret`.
 *
 * Never throws: bad input returns the input (or '' for non-strings).
 */
export function redactCrashText(text: string, opts: RedactCrashOptions = {}): string {
  if (typeof text !== 'string' || text === '') return text;
  let out = text;

  // 1. Home directory — every spelling of it.
  const home = opts.homeDir ?? safeHomedir();
  if (home) {
    // Windows home may be given with backslashes; the same path may
    // also appear with forward slashes in a stack trace.
    const variants = new Set<string>([home, home.replace(/\\/g, '/')]);
    // `C:\Users\name` → also hide the bare `C:/Users/name` form.
    for (const v of [...variants]) {
      if (v) out = out.split(v).join(REDACTED_HOME);
    }
    // Case-insensitive pass for the Windows form (drive letters and
    // user names are case-insensitive on Windows; a stack trace may
    // spell the path differently from os.homedir()).
    const lower = home.toLowerCase();
    if (lower !== home) {
      out = out.replace(new RegExp(escapeRegExp(lower), 'gi'), REDACTED_HOME);
    }
  }

  // 2. Bare user name (outside the home path, e.g. `user "huy"` in a
  // message, or a `~huy` expansion). Only when it is 2+ chars, and
  // only as a whole word, so common words are not mangled.
  const username = opts.username ?? safeUsername();
  if (username && username.length >= 2) {
    // `C:\Users\<name>` / `/Users/<name>` (macOS) is a home dir even
    // when os.homedir() reports a different (POSIX) spelling — hide
    // the whole prefix, not just the bare name.
    out = out.replace(
      new RegExp(`(?:[A-Za-z]:)?[\\\\/]Users[\\\\/]${escapeRegExp(username)}`, 'g'),
      REDACTED_HOME,
    );
    out = out.replace(new RegExp(`\\b${escapeRegExp(username)}\\b`, 'g'), REDACTED_USER);
  }

  // 3. Bearer tokens (header shape + bare shape).
  out = redactBearer(out);

  // Basic/Digest/Negotiate/NTLM credentials may appear after log prefixes or
  // inside one-line JSON. Find the header anywhere in the physical log line.
  // Treat the remainder as opaque: Digest parameters and other scheme payload
  // bytes are credentials too, so none of them may survive the redaction.
  out = out.split(/(\r?\n|\\n)/).map((part) => {
    if (part === '\n' || part === '\r\n' || part === '\\n') return part;
    const authorization = /(^|[^\w-])(["']?)([A-Za-z0-9_-]*Authorization)(["']?)(\s*:\s*)(["']?)(?:Basic|Digest|Negotiate|NTLM)\s+/i.exec(part);
    if (!authorization) return part;

    const headerStart = authorization.index + authorization[1].length;
    const header = [
      authorization[2],
      authorization[3],
      authorization[4],
      authorization[5],
      authorization[6],
    ].join('');
    const payload = part.slice(authorization.index + authorization[0].length);
    let suffix = '';
    const valueQuote = authorization[6];
    if (valueQuote) {
      let closingQuote = -1;
      for (let index = 0; index < payload.length; index += 1) {
        if (payload[index] !== valueQuote) continue;
        let precedingSlashes = 0;
        for (let cursor = index - 1; cursor >= 0 && payload[cursor] === '\\'; cursor -= 1) {
          precedingSlashes += 1;
        }
        if (precedingSlashes % 2 === 0 && /^\s*(?:[,}\]]|$)/.test(payload.slice(index + 1))) {
          closingQuote = index;
          break;
        }
      }
      if (closingQuote >= 0) {
        suffix = payload.slice(closingQuote);
      }
    }
    return part.slice(0, headerStart) + header + REDACTED + suffix;
  }).join('');

  // 4. Key-like assignments, including JSON/header spellings and values
  // quoted with spaces. Split both real and escaped log separators so each
  // key is matched at a true start-of-line word boundary.
  out = out.split(/(\r?\n|\\n)/).map((part) => {
    if (part === '\n' || part === '\r\n' || part === '\\n') return part;
    return part.replace(
      /\b([A-Za-z_][A-Za-z0-9._-]*[_-])?(api[_-]?key|apikey|api[_-]?token|access[_-]?(?:key|token)|auth(?:orization)?|auth[_-]?token|refresh[_-]?token|session[_-]?token|token|secret|client[_-]?(?:id[_-]?)?secret|password|passwd|pwd|private[_-]?key|aws[_-]?secret[_-]?access[_-]?key|aws[_-]?access[_-]?key[_-]?id|aws[_-]?session[_-]?token|cookie|set-cookie|credential|credentials|passphrase|signature|sig|gh[_-]?token|github[_-]?token)\b(\s*["']?\s*[:=]\s*)(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|([^\s,;}\]]+))/gi,
      (_match, prefix: string | undefined, key: string, separator: string, doubleQuoted: string | undefined, singleQuoted: string | undefined) => {
        const value = doubleQuoted !== undefined
          ? '"' + REDACTED + '"'
          : singleQuoted !== undefined
            ? "'" + REDACTED + "'"
            : REDACTED;
        return (prefix ?? '') + key + separator + value;
      },
    );
  }).join('');

  // PEM private-key blocks are secrets even without a key=value label.
  out = out.replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/gi, REDACTED);

  // 5. URL userinfo can contain credentials even when no token-shaped
  // value is present. Keep the scheme/host visible, never user:password.
  out = out.replace(/\b([a-z][a-z0-9+.-]*:\/\/)[^/@\s]+@/gi, (_match, prefix: string) => prefix + REDACTED + '@');

  // 6. Compact credential formats that do not use key=value syntax.
  out = out.replace(/\b(?:eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|xapp-[A-Za-z0-9-]{10,}|sk_(?:live|test)_[A-Za-z0-9]{8,}|AIza[0-9A-Za-z_-]{30,}|npm_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|ASIA[0-9A-Z]{16}|hf_[A-Za-z0-9]{20,}|pypi-[A-Za-z0-9_-]{20,}|dckr_pat_[A-Za-z0-9_-]{20,}|SG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,})\b/gi, REDACTED);

  // 7. Bare provider key shapes: sk-…, xai-…, sk-ant-… (16+ chars).
  out = out.replace(/\b(?:sk|sk-ant|xai)-[A-Za-z0-9_-]{16,}\b/g, REDACTED);

  // 8. Long standalone hex/base64 runs that look like a token (32+
  // chars, mixed case/digits) — only when they appear as a whole token.
  // Keep lowercase 40/64-char SHA digests used in diagnostic identifiers.
  out = out.replace(/\b[A-Za-z0-9+/=_-]{40,}\b/g, (m) => {
    if (/^[0-9a-f]{40}$/.test(m) || /^[0-9a-f]{64}$/.test(m)) return m;
    return REDACTED;
  });

  // 9. Caller-supplied known secrets (exact match).
  if (opts.extraSecrets && opts.extraSecrets.length > 0) {
    out = redactSecrets(out, opts.extraSecrets);
  }

  return out;
}

function safeHomedir(): string {
  try {
    return os.homedir();
  } catch {
    return '';
  }
}

function safeUsername(): string {
  try {
    return os.userInfo().username;
  } catch {
    return '';
  }
}
