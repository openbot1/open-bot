/**
 * SSRF guard cho các tool fetch URL do agent/user đưa vào (v0.15, sửa H3
 * của audit bảo mật).
 *
 * Vấn đề: `http_get`/`web_fetch` trước đây chỉ kiểm tra protocol, nên
 * agent (hoặc model bị lái bởi prompt injection từ một trang vừa fetch)
 * có thể GET service nội bộ không auth: Ollama ở 127.0.0.1:11434, Local
 * API, metadata cloud 169.254.169.254, service nội bộ khác.
 *
 * Guard này chặn trước khi fetch:
 *  - hostname là IP literal → kiểm tra trực tiếp;
 *  - hostname là tên miền → resolve bằng DNS, TẤT CẢ địa chỉ trả về đều
 *    phải là IP public (một tên miền trỏ cả public + private vẫn bị chặn);
 *  - redirect được follow thủ công (tối đa 5), mỗi hop kiểm tra lại URL
 *    đích — fetch mặc định follow redirect nên không dùng được ở đây.
 *
 * IP policy is delegated to core's shared egress classifier, also used by
 * webhook delivery. It fail-closes loopback/private/link-local, CGNAT,
 * TEST-NET and non-global special-purpose IPv4/IPv6 ranges. It normalizes
 * mapped IPv6, handles the IANA well-known NAT64 prefix, and rejects
 * deprecated transition/documentation/reserved prefixes. Provider-specific
 * network-specific NAT64 prefixes cannot be inferred generically here; they
 * require explicit operator policy/configuration.
 *
 * DNS resolve lỗi → chặn luôn (fail closed): không fetch khi không xác
 * minh được đích đến. `lookupFn` inject được để test không cần mạng thật.
 */
import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
// P0-2: SSRF check nối vào egress policy chung của core
// (`packages/core/src/egress/`). Đường cũ (không policy) giữ nguyên
// hành vi/messages để test cũ xanh; khi caller truyền `egressPolicy`
// thì kiểm tra đi qua policy (allowlist theo team, fail-closed,
// phân loại lỗi egress) thay vì chỉ chặn private.
import {
  checkEgress,
  classifyEgressFetchError,
  EgressError,
  isPrivateIp,
  type EgressContext,
  type EgressPolicy,
} from '@open-bot/core/dist/egress/policy';

export const MAX_SSRF_REDIRECTS = 5;
export const DEFAULT_DNS_LOOKUP_TIMEOUT_MS = 5_000;

/**
 * Bound DNS waits before any outbound request is allowed. The underlying
 * resolver may not support cancellation, so callers must ignore its late
 * completion and must never continue into transport after this promise rejects.
 */
export async function withDnsLookupTimeout<T>(
  lookup: Promise<T>,
  timeoutMs = DEFAULT_DNS_LOOKUP_TIMEOUT_MS,
): Promise<T> {
  if (!Number.isFinite(timeoutMs) || timeoutMs < 1 || timeoutMs > 120_000) {
    throw new Error(`DNS lookup timeout must be between 1 and 120000 ms, got ${String(timeoutMs)}.`);
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      lookup,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          const error = new Error(`DNS resolution timed out after ${timeoutMs} ms.`);
          error.name = 'TimeoutError';
          reject(error);
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export { isPrivateIp };

export interface SsrfCheckOptions {
  /** Hàm resolve DNS (test inject fake; mặc định dns.lookup). */
  lookupFn?: (hostname: string) => Promise<Array<{ address: string }>>;
  /** Operator-configured RFC 6052 network-specific NAT64 prefixes. */
  nat64Prefixes?: string[];
  /** DNS lookup deadline in milliseconds (default 5000; range 1..120000). */
  dnsTimeoutMs?: number;
  /**
   * P0-2: khi có, URL được kiểm tra bằng egress policy chung
   * (allowlist/fail-closed/phân loại lỗi) thay vì chỉ chặn đích
   * private. `null` = chặn fail-closed (không có policy rõ ràng).
   * Không truyền = giữ hành vi SSRF cũ (chỉ chặn private).
   */
  egressPolicy?: EgressPolicy | null;
  /** Ngữ cảnh egress khi dùng `egressPolicy` (mặc định 'agent'). */
  egressContext?: EgressContext;
}

/**
 * Kiểm tra URL theo egress policy chung (P0-2): cùng một đích, cùng
 * một luật với shell trong box và daemon — allowlist theo team,
 * fail-closed, chặn LAN/localhost, phân loại lỗi egress. Ném
 * EgressError (kèm `kind`/`code`) khi chặn.
 */
export async function assertEgressUrl(
  raw: string | URL,
  policy: EgressPolicy | undefined | null,
  opts: SsrfCheckOptions = {},
): Promise<URL> {
  const url = raw instanceof URL ? raw : new URL(raw);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new EgressError(
      'blocked',
      `Chỉ cho phép http:// và https://, nhận được "${url.protocol}"`,
      'egress_invalid_target',
    );
  }
  await checkEgress(url, policy, {
    context: opts.egressContext ?? 'agent',
    lookupFn: opts.lookupFn,
  });
  return url;
}

/**
 * Kiểm tra URL trỏ tới đích public. Trả về URL đã parse khi OK, ném lỗi
 * tiếng Việt rõ ràng khi bị chặn (kèm host/IP để log, không lộ body).
 *
 * P0-2: khi `opts.egressPolicy` được truyền (kể cả `null` = fail-closed
 * vì không có policy), kiểm tra đi qua egress policy chung
 * (`assertEgressUrl`) thay vì luật SSRF cũ.
 */
export async function assertPublicUrl(
  raw: string | URL,
  opts: SsrfCheckOptions = {},
): Promise<URL> {
  if (opts.egressPolicy !== undefined) {
    return assertEgressUrl(raw, opts.egressPolicy, opts);
  }
  let url: URL;
  try {
    url = raw instanceof URL ? raw : new URL(raw);
  } catch {
    throw new Error(`URL không hợp lệ: "${String(raw)}"`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`Chỉ cho phép http:// và https://, nhận được "${url.protocol}"`);
  }
  const rawHost = url.hostname.toLowerCase();
  const host = rawHost.startsWith('[') && rawHost.endsWith(']') ? rawHost.slice(1, -1) : rawHost;
  if (host === 'localhost' || host.endsWith('.localhost')) {
    throw new Error(
      `Chặn SSRF: "${url.hostname}" là host nội bộ (localhost) — http_get/web_fetch không được gọi service nội bộ.`,
    );
  }
  if (isIP(host) !== 0) {
    if (isPrivateIp(host, opts.nat64Prefixes)) {
      throw new Error(
        `Chặn SSRF: "${url.hostname}" là IP nội bộ/riêng — http_get/web_fetch không được gọi service nội bộ.`,
      );
    }
    return url;
  }
  const lookupFn =
    opts.lookupFn ??
    (async (hostname: string) => dnsLookup(hostname, { all: true, verbatim: true }));
  let addresses: Array<{ address: string }>;
  try {
    addresses = await withDnsLookupTimeout(lookupFn(host), opts.dnsTimeoutMs);
  } catch (err) {
    if (err instanceof Error && err.name === 'TimeoutError') {
      throw new Error(`Chặn SSRF: DNS lookup "${url.hostname}" timed out after ${opts.dnsTimeoutMs ?? DEFAULT_DNS_LOOKUP_TIMEOUT_MS} ms — không fetch.`);
    }
    throw new Error(
      `Chặn SSRF: không resolve được "${url.hostname}" nên không xác minh được đích đến — không fetch.`,
    );
  }
  if (addresses.length === 0) {
    throw new Error(`Chặn SSRF: "${url.hostname}" không resolve ra địa chỉ nào.`);
  }
  for (const { address } of addresses) {
    if (isPrivateIp(address, opts.nat64Prefixes)) {
      throw new Error(
        `Chặn SSRF: "${url.hostname}" resolve ra IP nội bộ/riêng (${address}) — http_get/web_fetch không được gọi service nội bộ.`,
      );
    }
  }
  return url;
}

/**
 * fetch() có chặn SSRF + timeout + follow redirect thủ công (tối đa 5 hop,
 * mỗi hop kiểm tra lại). Dùng cho các tool fetch URL do agent/user đưa vào.
 * Trả về Response của hop cuối (chưa đọc body).
 */
export async function fetchPublic(
  raw: string | URL,
  init: RequestInit = {},
  timeoutMs = 30_000,
  opts: SsrfCheckOptions = {},
): Promise<Response> {
  let url = await assertPublicUrl(raw, opts);
  let redirects = 0;
  for (;;) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res: Response;
    try {
      res = await fetch(url.toString(), { ...init, signal: controller.signal, redirect: 'manual' });
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        throw new Error(`Request timed out after ${timeoutMs}ms: ${url}`);
      }
      // P0-2: đường egress-aware (có policy) phân loại lỗi fetch thành
      // kind egress `unreachable`, message đã khử URL. Đường cũ giữ
      // nguyên lỗi gốc để test cũ xanh.
      if (opts.egressPolicy !== undefined) throw classifyEgressFetchError(err);
      throw err;
    } finally {
      clearTimeout(timer);
    }
    // Headers có thể không phải Headers thật (fetch bị mock trong test
    // trả object trơn): thiếu headers thì coi như không có redirect.
    const location = res.headers?.get?.('location') ?? null;
    if (res.status >= 300 && res.status < 400 && location && redirects < MAX_SSRF_REDIRECTS) {
      redirects += 1;
      // URL đích có thể là tương đối — resolve theo URL hiện tại rồi kiểm tra lại.
      url = await assertPublicUrl(new URL(location, url), opts);
      continue;
    }
    if (res.status >= 300 && res.status < 400 && location) {
      throw new Error(`Quá nhiều redirect (>${MAX_SSRF_REDIRECTS}) khi GET ${url}`);
    }
    return res;
  }
}
