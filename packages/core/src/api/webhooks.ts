/**
 * WebhookDispatcher (v0.5) — POST JSON events to registered endpoints.
 *
 * Events:
 *   'run.done'          — an API / chat run finished (data: { botId, runId?, text? })
 *   'run.error'         — an API / chat run failed (data: { botId, runId?, error })
 *   'approval.needed'   — an agent run is waiting for approval
 *                         (data: { botId, callId, call: { name } }; tool args are
 *                         deliberately omitted from outbound webhook payloads)
 *   'automation.notify' — an automation wants to notify the outside world
 *                         (data: { message, at? } — same shape as the
 *                         automation `notify` handler)
 *
 * Delivery is best-effort: a dead endpoint, a timeout or a non-2xx
 * status is recorded in the dispatch result and NEVER throws out of
 * `dispatch()`. One bad webhook must not break the others, and must
 * never break the run that produced the event.
 *
 * Signing (v0.8): when the host passes an `hmacSecret` (read by the
 * host from Vault namespace `webhook`, key `hmac-secret`), every POST
 * carries `X-Open-Bot-Signature: sha256=<hex>` — HMAC-SHA256 over
 * `"<timestamp>.<raw JSON body>"` — plus `X-Open-Bot-Timestamp`
 * (epoch seconds). Receivers verify with the exported
 * `verifyWebhookSignature(secret, timestamp, body, signature)`, which
 * rejects timestamps more than 5 minutes off (replay protection).
 * Without a secret the POST goes out unsigned and the dispatcher logs
 * a warning on EVERY unsigned delivery (v0.15, M5 — trước đây chỉ cảnh
 * báo một lần, dễ bị bỏ qua); it never crashes and never blocks
 * delivery. Payload không đổi shape (không thêm field `signed`).
 *
 * SSRF (v0.15, M5): URL webhook phải trỏ tới đích public. Lúc đăng ký
 * (`add`, đồng bộ) chặn ngay URL là IP literal nội bộ / `localhost`;
 * trước MỖI lần gửi (`deliverOne`) kiểm tra lại bằng DNS và pin socket
 * vào một địa chỉ đã xác minh — chặn cả DNS rebinding giữa bước kiểm tra
 * và lúc kết nối. URL nội bộ thì từ chối gửi, log rõ, không throw.
 * Operator-configured RFC 6052 NAT64 prefixes are applied to both literal
 * registration checks and per-delivery DNS answers. The shared `isPrivateIp`
 * classifier comes from `packages/core/src/egress/policy.ts` and is reused by tools and webhooks.
 * Host nào thật sự cần webhook nội bộ (receiver chạy trên localhost)
 * thì bật `allowInternalUrls: true` khi tạo dispatcher — mặc định tắt.
 *
 * Data minimization (M5): the internal `approval.needed` event can carry
 * file contents, credentials, or other tool arguments. Before serialization,
 * outbound deliveries keep only `botId`, `callId`, and `call.name`; the
 * original event remains unchanged. HMAC, when configured, signs these exact
 * minimized bytes.
 *
 * Persistence: registrations live in `<userData>/webhooks.json`
 * (plain JSON, URLs only — no secrets). Writes are atomic
 * (temp file + rename), like the Vault store.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { request as httpRequest, type RequestOptions as HttpRequestOptions } from 'node:http';
import { request as httpsRequest } from 'node:https';
import {
  DEFAULT_DNS_LOOKUP_TIMEOUT_MS,
  getEffectiveNat64Prefixes,
  isPrivateIp,
  withDnsLookupTimeout,
} from '../egress/policy';
import type {
  WebhookDispatchResult,
  WebhookDispatcherOptions,
  WebhookEvent,
  WebhookEventKind,
  WebhookRegistration,
} from './types';

export { isPrivateIp };

/**
 * Runtime-only extensions kept local rather than in serializable API types:
 *  - `allowInternalUrls`: legacy explicit opt-in to internal destinations;
 *  - `lookupFn`: DNS resolver injection for deterministic tests;
 *  - `requestFn`: transport seam used only by regression tests.
 * Operator NAT64 prefixes are part of the public `WebhookDispatcherOptions`.
 */
interface WebhookTransportOptions {
  headers: Record<string, string>;
  body: string;
  signal: AbortSignal;
  /** Fresh per-test Agent; production defaults to agent=false. */
  agent: HttpRequestOptions['agent'];
  lookup?: NonNullable<HttpRequestOptions['lookup']>;
}

interface WebhookTransportResult {
  ok: boolean;
  status: number;
}

type WebhookRequestFn = (
  url: URL,
  options: WebhookTransportOptions,
) => Promise<WebhookTransportResult>;

interface WebhookDispatcherOptionsV015 extends WebhookDispatcherOptions {
  lookupFn?: (hostname: string) => Promise<Array<{ address: string }>>;
  /** Narrow transport seam for deterministic tests; production uses Node HTTP(S). */
  requestFn?: WebhookRequestFn;
  /** Internal native-transport fixture seam; production defaults to agent=false. */
  agent?: HttpRequestOptions['agent'];
  /** Internal deterministic test seam; production defaults to WEBHOOK_TIMEOUT_MS. */
  timeoutMs?: number;
}

/** Per-delivery HTTP timeout (5 s). A slow endpoint must not stall a run. */
export const WEBHOOK_TIMEOUT_MS = 5_000;

function awaitWithAbort<T>(operation: Promise<T>, signal: AbortSignal, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const cleanup = (): void => signal.removeEventListener('abort', onAbort);
    const finish = (callback: (value: any) => void, value: any): void => {
      if (settled) return;
      settled = true;
      cleanup();
      callback(value);
    };
    const onAbort = (): void => {
      const error = new Error(`Webhook delivery timed out after ${timeoutMs} ms.`);
      error.name = 'AbortError';
      finish(reject, error);
    };
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });
    operation.then(
      (value) => finish(resolve, value),
      (error) => finish(reject, error),
    );
  });
}

/**
 * Max age of a webhook timestamp a receiver should accept, seconds
 * (5 minutes). `verifyWebhookSignature` rejects anything older/newer
 * than this — replay protection for signed webhooks.
 */
export const WEBHOOK_SIGNATURE_MAX_AGE_SECONDS = 300;

/**
 * Sign a webhook payload: HMAC-SHA256 over `"<timestamp>.<body>"`,
 * returned as `sha256=<hex>` (the value of the
 * `X-Open-Bot-Signature` header). `timestamp` is epoch seconds.
 */
export function signWebhookPayload(secret: string, timestamp: number, body: string): string {
  const hmac = createHmac('sha256', secret);
  hmac.update(`${timestamp}.${body}`, 'utf-8');
  return `sha256=${hmac.digest('hex')}`;
}

/**
 * Verify a webhook signature (for receivers, e.g. an external app
 * checking a POST really came from open-bot). Returns false when:
 * the timestamp is not an integer number of epoch seconds, it is
 * more than WEBHOOK_SIGNATURE_MAX_AGE_SECONDS (5 min) away from now
 * (replay protection), the signature is malformed, or the HMAC does
 * not match. Comparison is timing-safe. `signature` may carry the
 * `sha256=` prefix or be bare hex.
 */
export function verifyWebhookSignature(
  secret: string,
  timestamp: number,
  body: string,
  signature: string,
): boolean {
  if (typeof secret !== 'string' || secret.length === 0) return false;
  if (!Number.isInteger(timestamp)) return false;
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSeconds - timestamp) > WEBHOOK_SIGNATURE_MAX_AGE_SECONDS) return false;
  if (typeof signature !== 'string' || signature.length === 0) return false;
  const presentedHex = signature.startsWith('sha256=') ? signature.slice('sha256='.length) : signature;
  if (!/^[0-9a-fA-F]+$/.test(presentedHex)) return false;
  const expected = signWebhookPayload(secret, timestamp, body).slice('sha256='.length);
  const presentedBuf = Buffer.from(presentedHex.toLowerCase(), 'utf-8');
  const expectedBuf = Buffer.from(expected, 'utf-8');
  if (presentedBuf.length !== expectedBuf.length) return false;
  return timingSafeEqual(presentedBuf, expectedBuf);
}

export const WEBHOOK_EVENT_KINDS: readonly WebhookEventKind[] = [
  'run.done',
  'run.error',
  'approval.needed',
  'automation.notify',
];

// --- SSRF URL checks for webhook endpoints ---------------------------------
// DNS resolution and URL validation stay local to this API module. IP-range
// classification is shared with tools through core's egress policy; do not
// duplicate or maintain a separate list of special-purpose address ranges.


export interface WebhookSsrfCheckOptions {
  /** Explicit internal-target opt-in; DNS validation and socket pinning still apply. */
  allowInternalUrls?: boolean;
  /** Hàm resolve DNS (test inject fake; mặc định dns.lookup). */
  lookupFn?: (hostname: string) => Promise<Array<{ address: string }>>;
  /** DNS lookup deadline in milliseconds (default 5000; range 1..120000). */
  dnsTimeoutMs?: number;
  /** Operator-configured RFC 6052 network-specific NAT64 prefixes. */
  nat64Prefixes?: string[];
}

/**
 * Kiểm tra URL webhook trỏ tới đích public. Trả về URL đã parse khi OK,
 * ném lỗi tiếng Việt rõ ràng khi bị chặn (kèm host/IP để log).
 *  - hostname là IP literal → kiểm tra trực tiếp;
 *  - hostname là tên miền → resolve bằng DNS, TẤT CẢ địa chỉ trả về đều
 *    phải là IP public (một tên miền trỏ cả public + private vẫn bị chặn);
 *  - DNS resolve lỗi → chặn luôn (fail closed).
 */
/**
 * URL userinfo must never become an implicit Basic Authorization header.
 * The previous fetch transport rejected credentialed URLs; Node http.request(URL)
 * derives `auth` from URL username/password. Reject this before storing, logging,
 * resolving or opening a transport, regardless of the internal-target opt-in.
 */
function assertNoEmbeddedWebhookCredentials(url: URL): void {
  if (url.username.length > 0 || url.password.length > 0) {
    throw new Error('Webhook URLs must not contain embedded credentials.');
  }
}

/** Mask likely credential-bearing query parameters before logging or returning a display URL. */
function redactWebhookUrlForDiagnostics(raw: string | URL): string {
  try {
    const url = new URL(raw instanceof URL ? raw.toString() : raw);
    if (url.username) url.username = '[REDACTED]';
    if (url.password) url.password = '[REDACTED]';
    const sensitiveQueryKey = /token|secret|pass(word|wd)?|api[-_]?key|access[-_]?key|credential|signature|jwt|session|(^|[-_])auth(orization)?($|[-_])|(^|[-_])sig($|[-_])|(^|[-_])code($|[-_])/i;
    for (const key of new Set(url.searchParams.keys())) {
      if (sensitiveQueryKey.test(key)) url.searchParams.set(key, '[REDACTED]');
    }
    if (url.hash) url.hash = '#[REDACTED]';
    return url.toString();
  } catch {
    // Never echo a malformed URL: it may contain unparseable credentials.
    return '[invalid webhook URL]';
  }
}
interface ResolvedWebhookUrl {
  url: URL;
  /** All DNS answers checked by the SSRF policy; used to pin the socket lookup without a second resolution. */
  pinnedAddresses?: string[];
}

/**
 * Resolve once, reject every non-public answer, and retain one validated
 * address for the actual socket connection. Checking DNS and then allowing
 * fetch() to resolve again leaves a DNS-rebinding window.
 */
async function resolveWebhookUrlPublic(
  raw: string | URL,
  opts: WebhookSsrfCheckOptions = {},
): Promise<ResolvedWebhookUrl> {
  const nat64Prefixes = getEffectiveNat64Prefixes(opts.nat64Prefixes);
  let url: URL;
  try {
    url = raw instanceof URL ? raw : new URL(raw);
  } catch {
    throw new Error('URL webhook không hợp lệ.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`Webhook chỉ cho phép http:// và https://, nhận được "${url.protocol}"`);
  }
  assertNoEmbeddedWebhookCredentials(url);

  const rawHost = url.hostname.toLowerCase();
  const host = rawHost.startsWith('[') && rawHost.endsWith(']')
    ? rawHost.slice(1, -1)
    : rawHost;
  // A single trailing DNS root dot must not bypass the special-use localhost policy.
  const policyHost = host.endsWith('.') ? host.slice(0, -1) : host;
  if (!opts.allowInternalUrls && (policyHost === 'localhost' || policyHost.endsWith('.localhost'))) {
    throw new Error(
      `Chặn SSRF: webhook "${url.hostname}" là host nội bộ (localhost) — webhook không được POST tới service nội bộ.`,
    );
  }
  if (isIP(host) !== 0) {
    if (!opts.allowInternalUrls && isPrivateIp(host, nat64Prefixes)) {
      throw new Error(
        `Chặn SSRF: webhook "${url.hostname}" là IP nội bộ/riêng — webhook không được POST tới service nội bộ.`,
      );
    }
    return { url };
  }

  const lookupFn =
    opts.lookupFn ??
    (async (hostname: string) => dnsLookup(hostname, { all: true, verbatim: true }));
  let addresses: Array<{ address: string }>;
  try {
    addresses = await withDnsLookupTimeout(lookupFn(host), opts.dnsTimeoutMs);
  } catch (err) {
    if (err instanceof Error && err.name === 'TimeoutError') {
      throw new Error(
        `Chặn SSRF: DNS lookup "${url.hostname}" timed out after ${opts.dnsTimeoutMs ?? DEFAULT_DNS_LOOKUP_TIMEOUT_MS} ms — không gửi.`,
      );
    }
    throw new Error(
      `Chặn SSRF: webhook không resolve được "${url.hostname}" nên không xác minh được đích đến — không gửi.`,
    );
  }
  if (!Array.isArray(addresses) || addresses.length === 0) {
    throw new Error(`Chặn SSRF: webhook "${url.hostname}" không resolve ra địa chỉ nào.`);
  }
  for (const entry of addresses) {
    const address = typeof entry?.address === 'string' ? entry.address : '';
    if (!address || isIP(address) === 0) {
      throw new Error(
        `Chặn SSRF: webhook "${url.hostname}" resolve ra DNS answer không phải IP hợp lệ (${address || 'empty answer'}) — không gửi.`,
      );
    }
    if (!opts.allowInternalUrls && isPrivateIp(address, nat64Prefixes)) {
      throw new Error(
        `Chặn SSRF: webhook "${url.hostname}" resolve ra IP nội bộ/riêng (${address}) — webhook không được POST tới service nội bộ.`,
      );
    }
  }

  return { url, pinnedAddresses: addresses.map((entry) => entry.address) };
}

/**
 * Pin Node's socket lookup to the complete set of already-approved DNS answers.
 * Returning all validated families lets Node 24's address selection/fallback
 * try another approved address without opening a DNS-rebinding window.
 */
function createPinnedLookup(addresses: readonly string[]): NonNullable<HttpRequestOptions['lookup']> {
  const records = addresses.map((address) => {
    const family = isIP(address);
    if (family === 0) throw new Error('Cannot pin webhook delivery to an invalid IP address.');
    return { address, family };
  });
  if (records.length === 0) throw new Error('Cannot pin webhook delivery without a validated DNS address.');

  const lookup: NonNullable<HttpRequestOptions['lookup']> = (_hostname, options, callback) => {
    const requestedFamily = typeof options === 'number'
      ? options
      : typeof options === 'object' && options !== null
        ? options.family ?? 0
        : 0;
    const candidates = requestedFamily === 0
      ? records
      : records.filter((record) => record.family === requestedFamily);
    if (candidates.length === 0) {
      callback(new Error(`No validated webhook DNS address is available for family ${requestedFamily}.`), '', 0);
      return;
    }
    if (typeof options === 'object' && options !== null && options.all) {
      callback(null, candidates);
      return;
    }
    callback(null, candidates[0].address, candidates[0].family);
  };
  return lookup;
}

async function sendWebhookRequest(
  url: URL,
  options: WebhookTransportOptions,
): Promise<WebhookTransportResult> {
  const request = url.protocol === 'https:' ? httpsRequest : httpRequest;
  return new Promise((resolve, reject) => {
    const requestOptions: HttpRequestOptions = {
      // Do not reuse pooled sockets: every delivery must exercise the pinned lookup.
      agent: options.agent,
      method: 'POST',
      headers: options.headers,
      signal: options.signal,
      ...(options.lookup ? { lookup: options.lookup } : {}),
    };
    const outgoing = request(url, requestOptions, (response) => {
      const status = response.statusCode ?? 0;
      response.once('error', reject);
      response.once('aborted', () => reject(new Error('Webhook response was aborted.')));
      response.once('end', () => resolve({ ok: status >= 200 && status < 300, status }));
      response.resume();
    });
    outgoing.once('error', reject);
    outgoing.end(options.body);
  });
}

/** Public compatibility helper: validate a webhook URL without performing a request. */
export async function assertWebhookUrlPublic(
  raw: string | URL,
  opts: WebhookSsrfCheckOptions = {},
): Promise<URL> {
  return (await resolveWebhookUrlPublic(raw, opts)).url;
}

const WEBHOOK_FILE_VERSION = 1;

interface WebhookStoreFile {
  version: 1;
  webhooks: WebhookRegistration[];
}

function isEventKind(value: unknown): value is WebhookEventKind {
  return (
    typeof value === 'string' &&
    (WEBHOOK_EVENT_KINDS as readonly string[]).includes(value)
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Keep approval notifications useful without sending the tool's input.
 * Arguments may contain file contents, tokens, or other workspace data.
 */
function serializeWebhookEvent(event: WebhookEvent): string {
  if (event.kind !== 'approval.needed') {
    return JSON.stringify(event);
  }

  // Treat malformed/legacy approval payloads as empty data, never fall
  // back to serializing an untrusted shape that may contain tool inputs.
  const source = isRecord(event.data) ? event.data : {};
  const call = isRecord(source['call']) ? source['call'] : undefined;
  const data: Record<string, unknown> = {};
  if (typeof source['botId'] === 'string') data['botId'] = source['botId'];
  if (typeof source['callId'] === 'string') data['callId'] = source['callId'];
  if (typeof call?.['name'] === 'string') data['call'] = { name: call['name'] };

  return JSON.stringify({ kind: event.kind, at: event.at, data });
}

export class WebhookDispatcher {
  private readonly storePath: string;
  private webhooks: WebhookRegistration[];
  /**
   * v0.8: HMAC secret for signing deliveries. Supplied by the host
   * (Vault namespace `webhook`, key `hmac-secret`) — this class never
   * reads the Vault. Empty/absent = send unsigned + warn on EVERY
   * delivery (v0.15, M5 — không còn cảnh báo một lần rồi thôi).
   */
  private hmacSecret: string;
  /**
   * v0.15 (M5): cho phép webhook tới URL nội bộ (loopback/private).
   * Mặc định false = chặn SSRF. Chỉ bật khi host biết receiver chạy
   * trên máy local và chấp nhận rủi ro.
   */
  private readonly allowInternalUrls: boolean;
  /** Hàm resolve DNS inject được (test dùng fake, mặc định dns.lookup). */
  private readonly lookupFn?: (hostname: string) => Promise<Array<{ address: string }>>;
  private readonly nat64Prefixes?: string[];
  private readonly requestFn: WebhookRequestFn;
  private readonly agent: HttpRequestOptions['agent'];
  private readonly timeoutMs: number;

  constructor(options: WebhookDispatcherOptions) {
    if (!options.storePath) throw new Error('WebhookDispatcher needs a storePath.');
    const nat64Prefixes = getEffectiveNat64Prefixes(options.nat64Prefixes);
    this.storePath = options.storePath;
    this.hmacSecret = typeof options.hmacSecret === 'string' ? options.hmacSecret : '';
    const extra = options as WebhookDispatcherOptionsV015;
    this.allowInternalUrls = extra.allowInternalUrls === true;
    this.lookupFn = extra.lookupFn;
    this.nat64Prefixes = nat64Prefixes;
    this.requestFn = extra.requestFn ?? sendWebhookRequest;
    this.agent = extra.agent ?? false;
    this.timeoutMs = extra.timeoutMs ?? WEBHOOK_TIMEOUT_MS;
    if (!Number.isFinite(this.timeoutMs) || this.timeoutMs < 1 || this.timeoutMs > 120_000) {
      throw new Error(`Webhook timeout must be between 1 and 120000 ms, got ${String(this.timeoutMs)}.`);
    }
    this.webhooks = this.loadStore();
  }

  /** Path of the JSON store file. */
  get path(): string {
    return this.storePath;
  }

  /**
   * v0.8: replace the HMAC secret at runtime (e.g. the host generated
   * one after the dispatcher was created). Pass ''/undefined to go
   * back to unsigned deliveries.
   */
  setHmacSecret(secret: string | undefined): void {
    this.hmacSecret = typeof secret === 'string' ? secret : '';
  }

  /** True when deliveries are currently signed. */
  get isSigning(): boolean {
    return this.hmacSecret.length > 0;
  }

  /** All registrations (copies — mutating the result changes nothing). */
  list(): WebhookRegistration[] {
    return this.webhooks.map((w) => ({ ...w, events: [...w.events] }));
  }

  /**
   * Register a new webhook. Throws on a non-http(s) URL, an empty
   * event list, or an unknown event kind. Also throws (v0.15, M5) when
   * the URL is an internal literal IP / localhost and the dispatcher
   * was not created with `allowInternalUrls: true` — chặn SSRF ngay lúc
   * đăng ký thay vì đợi tới lúc gửi. Returns the registration
   * (with a generated id).
   */
  add(url: string, events: string[]): WebhookRegistration {
    const parsed = validateUrl(url, this.allowInternalUrls, this.nat64Prefixes);
    const kinds = validateEvents(events);
    const registration: WebhookRegistration = {
      id: randomUUID(),
      url: parsed.toString(),
      events: kinds,
    };
    this.webhooks.push(registration);
    this.saveStore();
    return { ...registration, events: [...registration.events] };
  }

  /** Remove a webhook by id. Returns true when one was removed. */
  remove(id: string): boolean {
    const before = this.webhooks.length;
    this.webhooks = this.webhooks.filter((w) => w.id !== id);
    if (this.webhooks.length === before) return false;
    this.saveStore();
    return true;
  }

  /**
   * Deliver `event` to every webhook registered for its kind.
   * Best-effort: never throws; each result records ok / status / error.
   * Deliveries run in parallel (one slow endpoint does not delay the rest).
   */
  async dispatch(event: WebhookEvent): Promise<WebhookDispatchResult[]> {
    if (!isEventKind(event.kind)) {
      throw new Error(`Unknown webhook event kind: ${String(event.kind)}`);
    }
    const targets = this.webhooks.filter((w) => w.events.includes(event.kind));
    const body = serializeWebhookEvent(event);
    return Promise.all(targets.map((w) => this.deliverOne(w, body)));
  }

  private async deliverOne(
    webhook: WebhookRegistration,
    body: string,
  ): Promise<WebhookDispatchResult> {
    const base: WebhookDispatchResult = {
      webhookId: webhook.id,
      url: redactWebhookUrlForDiagnostics(webhook.url),
      ok: false,
    };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      let resolved: ResolvedWebhookUrl;
      try {
        // Always resolve hostnames once and pin the actual socket lookup to
        // the checked answer set. allowInternalUrls relaxes only the private-IP
        // classification; it must never disable DNS validation or pinning.
        // DNS validation is part of the same delivery budget as HTTP(S).
        // The resolver may not be cancellable, but a late result must never
        // resume this method and start an outbound transport request.
        resolved = await awaitWithAbort(
          resolveWebhookUrlPublic(webhook.url, {
            allowInternalUrls: this.allowInternalUrls,
            lookupFn: this.lookupFn,
            nat64Prefixes: this.nat64Prefixes,
          }),
          controller.signal,
          this.timeoutMs,
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.warn(`[webhooks] ${message} — không gửi tới ${redactWebhookUrlForDiagnostics(webhook.url)}.`);
        return { ...base, error: message };
      }

      const headers: Record<string, string> = {
        'Content-Type': 'application/json; charset=utf-8',
      };
      if (this.hmacSecret.length > 0) {
        const timestamp = Math.floor(Date.now() / 1000);
        headers['X-Open-Bot-Signature'] = signWebhookPayload(this.hmacSecret, timestamp, body);
        headers['X-Open-Bot-Timestamp'] = String(timestamp);
      } else {
        console.warn(
          `[webhooks] Webhook ${redactWebhookUrlForDiagnostics(webhook.url)} đang gửi KHÔNG ký HMAC — ` +
            'bất kỳ ai cũng có thể giả mạo POST này. ' +
            'Đặt secret ở Vault namespace "webhook", key "hmac-secret" để receiver xác thực được nguồn.',
        );
      }

      // Node's HTTP(S) client does not follow redirects. For a hostname that
      // passed SSRF validation, its DNS lookup is pinned to the checked IP.
      const transportOptions: WebhookTransportOptions = {
        headers,
        body,
        signal: controller.signal,
        agent: this.agent,
        ...(resolved.pinnedAddresses
          ? { lookup: createPinnedLookup(resolved.pinnedAddresses) }
          : {}),
      };
      const response = await this.requestFn(resolved.url, transportOptions);
      return { ...base, ok: response.ok, status: response.status };
    } catch (err) {
      const message =
        err instanceof Error
          ? err.name === 'AbortError'
            ? `Webhook delivery timed out after ${this.timeoutMs} ms.`
            : err.message
          : 'Webhook delivery failed.';
      return { ...base, error: message };
    } finally {
      clearTimeout(timer);
    }
  }

  // --- Persistence ----------------------------------------------------------

  private loadStore(): WebhookRegistration[] {
    let raw: string;
    try {
      raw = fs.readFileSync(this.storePath, 'utf-8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw err;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      // A corrupt store must not kill all webhooks: warn and start empty
      // (same fail-open pattern as the model registry's models.json).
      console.warn(`[webhooks] Store is not valid JSON, starting empty: ${this.storePath}`);
      return [];
    }
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      (parsed as WebhookStoreFile).version !== 1 ||
      !Array.isArray((parsed as WebhookStoreFile).webhooks)
    ) {
      console.warn(`[webhooks] Store has an unsupported shape, starting empty: ${this.storePath}`);
      return [];
    }
    // Validate on load so a hand-edited file cannot inject bad entries.
    const out: WebhookRegistration[] = [];
    for (const entry of (parsed as WebhookStoreFile).webhooks) {
      if (
        typeof entry !== 'object' ||
        entry === null ||
        typeof (entry as WebhookRegistration).id !== 'string' ||
        typeof (entry as WebhookRegistration).url !== 'string' ||
        !Array.isArray((entry as WebhookRegistration).events)
      ) {
        continue;
      }
      try {
        const url = validateUrl((entry as WebhookRegistration).url, this.allowInternalUrls, this.nat64Prefixes);
        const events = validateEvents((entry as WebhookRegistration).events);
        out.push({ id: (entry as WebhookRegistration).id, url: url.toString(), events });
      } catch {
        // Skip one bad entry; the rest of the file still loads.
      }
    }
    return out;
  }

  private saveStore(): void {
    const file: WebhookStoreFile = { version: 1, webhooks: this.webhooks };
    const dir = path.dirname(this.storePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${this.storePath}.tmp-${process.pid}`;
    fs.writeFileSync(tmpPath, JSON.stringify(file, null, 2), { mode: 0o600 });
    fs.renameSync(tmpPath, this.storePath);
  }
}

function validateUrl(url: string, allowInternalUrls = false, nat64Prefixes: readonly string[] = getEffectiveNat64Prefixes()): URL {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('Invalid webhook URL.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Webhook URL must use http: or https:.');
  }
  assertNoEmbeddedWebhookCredentials(parsed);
  // v0.15 (M5-a): chặn đồng bộ URL nội bộ ngay lúc đăng ký/nạp store —
  // IP literal nội bộ + localhost. Tên miền (cần DNS) được kiểm tra lại
  // trước mỗi lần gửi ở deliverOne (assertWebhookUrlPublic). Bật
  // allowInternalUrls thì bỏ qua bước này.
  if (!allowInternalUrls) {
    const rawHost = parsed.hostname.toLowerCase();
    const host = rawHost.startsWith('[') && rawHost.endsWith(']') ? rawHost.slice(1, -1) : rawHost;
    const policyHost = host.endsWith('.') ? host.slice(0, -1) : host;
    if (policyHost === 'localhost' || policyHost.endsWith('.localhost')) {
      throw new Error(
        `Chặn SSRF: webhook "${parsed.hostname}" là host nội bộ (localhost) — webhook không được POST tới service nội bộ.`,
      );
    }
    if (isIP(host) !== 0 && isPrivateIp(host, nat64Prefixes)) {
      throw new Error(
        `Chặn SSRF: webhook "${parsed.hostname}" là IP nội bộ/riêng — webhook không được POST tới service nội bộ.`,
      );
    }
  }
  return parsed;
}

function validateEvents(events: unknown): WebhookEventKind[] {
  if (!Array.isArray(events) || events.length === 0) {
    throw new Error('Webhook needs at least one event kind.');
  }
  const kinds: WebhookEventKind[] = [];
  for (const e of events) {
    if (!isEventKind(e)) {
      throw new Error(`Unknown webhook event kind: ${String(e)}`);
    }
    if (!kinds.includes(e)) kinds.push(e);
  }
  return kinds;
}

export type {
  WebhookDispatchResult,
  WebhookDispatcherOptions,
  WebhookEvent,
  WebhookEventKind,
  WebhookRegistration,
} from './types';
