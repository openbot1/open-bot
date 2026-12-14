/**
 * Egress policy — kiểm tra đích mạng (P0-2, REA deep-dive lần 2 §10/§13).
 *
 * Lấy kiến trúc từ Grok Bot (egress tunnel + fail-closed + allowlist
 * theo team + IP allowlist cho GitHub checkout + phân loại lỗi), viết
 * lại hoàn toàn bằng code gốc. Không sao chép code/text/tài sản xAI.
 *
 * Thứ tự kiểm tra trong `checkEgress()` (fail-closed, rẻ trước đắt sau):
 *  1. Policy thiếu/tắt → `unconfigured` (không DNS, không fetch).
 *  2. Target parse lỗi / scheme không hỗ trợ → `blocked` (invalid target).
 *  3. Loopback/localhost → chỉ context `local-service` (+
 *     `allowLocalServices`) hoặc `allowPrivateDestinations` mới qua.
 *  4. IP literal → private thì chặn (trừ `allowPrivateDestinations`);
 *     public thì mode allowlist đòi nằm trong `allowIpRanges`.
 *  5. Hostname, mode allowlist → phải khớp `allowHosts`, nếu không thì
 *     chặn luôn (không resolve DNS — không rò rỉ đích ra ngoài).
 *  6. DNS resolve (chỉ khi đã qua bước 5 hoặc mode allow-public):
 *     mọi địa chỉ trả về đều phải public (trừ `allowPrivateDestinations`);
 *     context `github-checkout` + `githubEgressIps` có giá trị thì mọi
 *     địa chỉ phải nằm trong dải đó. DNS lỗi → `unreachable`;
 *     không ra địa chỉ nào → `invalid_response`.
 *
 * `checkEgressSync()` là bản đồng bộ (không DNS) cho đường không await
 * được (daemon flush fragment lúc đóng session): hostname ở mode
 * allow-public không xác minh được → `unreachable` khi failClosed.
 */
import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import {
  defaultEgressTelemetry,
  type EgressTelemetry,
} from './telemetry';
import type {
  EgressContext,
  EgressDecision,
  EgressErrorCode,
  EgressErrorKind,
  EgressPolicy,
  EgressTarget,
} from './types';
import { EgressError } from './types';

export type { EgressTarget };
export type { EgressContext, EgressDecision, EgressPolicy } from './types';
export { EgressError } from './types';

export const DEFAULT_DNS_LOOKUP_TIMEOUT_MS = 5_000;

/** Bound shared egress DNS resolution; late resolver results cannot resume the caller. */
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


/**
 * Operator NAT64 configuration. Comma-separated RFC 6052 IPv6 prefixes
 * (length /32, /40, /48, /56, /64 or /96), for example:
 * OPEN_BOT_NAT64_PREFIXES="2001:4860:100::/96,2001:db8:64::/96".
 * Invalid non-empty configuration throws so egress checks fail closed.
 */
export function getConfiguredNat64Prefixes(): string[] {
  const raw = process.env.OPEN_BOT_NAT64_PREFIXES;
  if (raw === undefined || raw.trim() === '') return [];
  const prefixes = raw.split(',').map((prefix) => prefix.trim());
  for (const prefix of prefixes) {
    const match = /^([^/]+)\/(32|40|48|56|64|96)$/.exec(prefix);
    if (!match || match[1].includes('%') || isIP(match[1]) !== 6) {
      throw new Error('Invalid OPEN_BOT_NAT64_PREFIXES entry; expected comma-separated IPv6 RFC 6052 /32, /40, /48, /56, /64 or /96 prefixes.');
    }
  }
  return prefixes;
}

/**
 * Parse an IPv6 literal into eight 16-bit groups. IPv4-mapped literals may
 * use either dotted-decimal or hexadecimal notation; normalize both forms.
 */
function ipv6Groups(raw: string): number[] | null {
  let value = raw.toLowerCase().split('%', 1)[0];
  if (value.includes('.')) {
    const lastColon = value.lastIndexOf(':');
    if (lastColon < 0) return null;
    const ipv4 = value.slice(lastColon + 1);
    if (isIP(ipv4) !== 4) return null;
    const octets = ipv4.split('.').map(Number);
    const high = ((octets[0] << 8) | octets[1]).toString(16);
    const low = ((octets[2] << 8) | octets[3]).toString(16);
    value = value.slice(0, lastColon + 1) + high + ':' + low;
  }

  const compression = value.indexOf('::');
  let parts: string[];
  if (compression >= 0) {
    if (value.indexOf('::', compression + 2) >= 0) return null;
    const leftText = value.slice(0, compression);
    const rightText = value.slice(compression + 2);
    const left = leftText ? leftText.split(':') : [];
    const right = rightText ? rightText.split(':') : [];
    const zeroGroups = 8 - left.length - right.length;
    if (zeroGroups < 1) return null;
    parts = [...left, ...Array.from({ length: zeroGroups }, () => '0'), ...right];
  } else {
    parts = value.split(':');
  }

  if (parts.length !== 8 || parts.some((part) => !/^[0-9a-f]{1,4}$/.test(part))) {
    return null;
  }
  return parts.map((part) => Number.parseInt(part, 16));
}

type Nat64DecodeResult = { matched: false } | { matched: true; embeddedIPv4: string | null };

/** Decode one operator-configured RFC 6052 prefix; malformed suffix/u-octet fails closed. */
function decodeConfiguredNat64(ip: string, prefix: string): Nat64DecodeResult {
  const match = /^(.+)\/(32|40|48|56|64|96)$/.exec(prefix);
  if (!match || isIP(match[1]) !== 6) return { matched: false };
  const prefixLength = Number(match[2]);
  const groups = ipv6Groups(ip);
  const network = parseCidr(prefix);
  if (!groups || !network || network.bits !== 128) return { matched: false };
  const addressValue = groups.reduce((value, group) => (value << 16n) | BigInt(group), 0n);
  const shift = BigInt(128 - prefixLength);
  if ((addressValue >> shift) !== (network.network >> shift)) return { matched: false };
  let embedded: bigint;
  if (prefixLength === 96) {
    // RFC 6052 requires the reserved u octet (bits 64..71) to be zero,
    // including when it is part of a network-specific /96 prefix.
    if (((addressValue >> 56n) & 0xffn) !== 0n) return { matched: true, embeddedIPv4: null };
    embedded = addressValue & 0xffffffffn;
  }
  else {
    const highBits = 64 - prefixLength;
    const lowBits = 32 - highBits;
    const highMask = (1n << BigInt(highBits)) - 1n;
    const lowMask = lowBits === 0 ? 0n : (1n << BigInt(lowBits)) - 1n;
    const high = (addressValue >> 64n) & highMask;
    const lowShift = BigInt(128 - (72 + lowBits));
    const low = lowBits === 0 ? 0n : (addressValue >> lowShift) & lowMask;
    const uOctet = (addressValue >> 56n) & 0xffn;
    const suffixBits = 128 - (72 + lowBits);
    const suffixMask = suffixBits === 0 ? 0n : (1n << BigInt(suffixBits)) - 1n;
    if (uOctet !== 0n || (addressValue & suffixMask) !== 0n) return { matched: true, embeddedIPv4: null };
    embedded = (high << BigInt(lowBits)) | low;
  }
  return { matched: true, embeddedIPv4: [
    Number((embedded >> 24n) & 0xffn), Number((embedded >> 16n) & 0xffn),
    Number((embedded >> 8n) & 0xffn), Number(embedded & 0xffn),
  ].join('.') };
}

/** IP bị chặn: loopback, link-local, private, unspecified, CGNAT, TEST-NET, multicast, reserved. */
/** Merge caller prefixes while keeping every operator-configured prefix active. */
export function getEffectiveNat64Prefixes(additional?: readonly string[]): string[] {
  const configured = getConfiguredNat64Prefixes();
  if (additional !== undefined && !Array.isArray(additional)) throw new Error('Invalid operator NAT64 prefix list.');
  const prefixes = [...new Set([...configured, ...(additional ?? [])])];
  for (const prefix of prefixes) {
    if (typeof prefix !== 'string' || !/^.+\/(32|40|48|56|64|96)$/.test(prefix) ||
        isIP(prefix.slice(0, prefix.lastIndexOf('/'))) !== 6 || prefix.includes('%')) {
      throw new Error('Invalid operator NAT64 prefix; expected an IPv6 RFC 6052 /32, /40, /48, /56, /64 or /96 prefix.');
    }
  }
  return prefixes;
}

export function isPrivateIp(ip: string, nat64Prefixes?: readonly string[]): boolean {
  const effectivePrefixes = getEffectiveNat64Prefixes(nat64Prefixes);
  const trimmed = ip.trim();
  if (trimmed.length === 0) return true;
  // Parse IPv6 once so alternate representations cannot bypass the same IPv4 policy.
  const groups = isIP(trimmed) === 6 ? ipv6Groups(trimmed) : null;
  const embeddedV4 = (high: number, low: number): string => [
    high >> 8,
    high & 0xff,
    low >> 8,
    low & 0xff,
  ].join('.');
  if (groups && groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff) {
    // IPv4-mapped IPv6: dotted-decimal and hexadecimal spellings.
    return isPrivateIp(embeddedV4(groups[6], groups[7]));
  }
  if (groups) {
    // More than one matching Pref64 makes the embedded IPv4 interpretation
    // ambiguous (e.g. an address can look public under a broad /32 and private
    // under a nested /96). Never let configuration order select the permissive
    // interpretation: fail closed whenever multiple configured prefixes match.
    let configuredMatch: string | null = null;
    let configuredMatchCount = 0;
    for (const prefix of effectivePrefixes) {
      const decoded = decodeConfiguredNat64(trimmed, prefix);
      if (!decoded.matched) continue;
      configuredMatchCount += 1;
      if (configuredMatchCount > 1) return true;
      configuredMatch = decoded.embeddedIPv4;
    }
    if (configuredMatchCount === 1) {
      return configuredMatch === null || isPrivateIp(configuredMatch);
    }
    // RFC 6052 well-known NAT64 prefix (64:ff9b::/96): classify the
    // embedded IPv4 address, preserving public destinations while blocking
    // private, loopback, link-local, metadata, and reserved IPv4 targets.
    if (
      groups[0] === 0x0064 && groups[1] === 0xff9b &&
      groups.slice(2, 6).every((group) => group === 0)
    ) {
      return isPrivateIp(embeddedV4(groups[6], groups[7]));
    }
    // RFC 8215 local-use NAT64 prefix is not globally reachable; fail closed.
    if (groups[0] === 0x0064 && groups[1] === 0xff9b && groups[2] === 0x0001) {
      return true;
    }
    // 6to4 (2002::/16) is a deprecated transition mechanism and IANA
    // does not guarantee its global reachability; reject the entire prefix.
    if (groups[0] === 0x2002) return true;
    // Deprecated IPv4-compatible IPv6 addresses must not be treated as public.
    if (groups.slice(0, 6).every((group) => group === 0)) return true;
    // 2001::/23 is reserved by default, but IANA has specific globally
    // reachable allocations inside it. Preserve only those exact allocations;
    // reject the rest of the parent block by default.
    if (groups[0] === 0x2001 && groups[1] < 0x0200) {
      const assignedIetfException =
        (groups[1] === 0x0001 && groups.slice(2, 7).every((group) => group === 0) &&
          (groups[7] === 1 || groups[7] === 2 || groups[7] === 3)) ||
        groups[1] === 0x0003 ||
        (groups[1] === 0x0004 && groups[2] === 0x0112) ||
        (groups[1] & 0xfff0) === 0x0020 || (groups[1] & 0xfff0) === 0x0030;
      if (!assignedIetfException) return true;
    }
    // Deprecated site-local, documentation, benchmarking, transition/tunnel,
    // and non-global special-purpose prefixes are not public egress targets.
    if ((groups[0] & 0xffc0) === 0xfec0) return true; // fec0::/10 site-local
    if (groups[0] === 0x0100 && groups[1] === 0 && groups[2] === 0 &&
        (groups[3] === 0 || groups[3] === 1)) return true; // IANA 100::/64 and dummy prefix
    if (groups[0] === 0x2001 && groups[1] === 0x0000) return true; // Teredo 2001:0::/32
    if (groups[0] === 0x2001 && groups[1] === 0x0002 && groups[2] === 0) return true; // 2001:2::/48 benchmarking
    if (groups[0] === 0x2001 && (groups[1] & 0xfff0) === 0x0010) return true; // deprecated ORCHID 2001:10::/28
    if (groups[0] === 0x2001 && groups[1] === 0x0db8) return true; // 2001:db8::/32 documentation
    if (groups[0] === 0x3ffe) return true; // retired 6bone prefix
    if (groups[0] === 0x3fff && (groups[1] & 0xf000) === 0) return true; // 3fff::/20 documentation
    if (groups[0] === 0x5f00) return true; // 5f00::/16 SRv6 SIDs (not globally reachable)
    // IANA currently assigns global-unicast IPv6 from 2000::/3 only.
    // All other prefixes are reserved or special-purpose unless explicitly
    // handled above (mapped, NAT64 and transition forms).
    if (groups[0] < 0x2000 || groups[0] > 0x3fff) return true;
  }
  const v4 = trimmed;
  if (isIP(v4) === 4) {
    const parts = v4.split('.').map(Number);
    const [a, b] = parts;
    if (a === 10) return true; // 10/8
    if (a === 127) return true; // 127/8 loopback
    if (a === 169 && b === 254) return true; // 169.254/16 link-local
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16/12
    if (a === 192 && b === 168) return true; // 192.168/16
    if (a === 0) return true; // 0.0.0.0/8 ("this network")
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64/10 CGNAT
    if (a === 192 && b === 0 && parts[2] === 0) {
      // IANA's 192.0.0.0/24 parent is non-global by default, except the
      // globally reachable PCP and TURN anycast allocations at .9 and .10.
      if (parts[3] !== 9 && parts[3] !== 10) return true;
    }
    if (a === 192 && b === 0 && parts[2] === 2) return true; // 192.0.2/24 TEST-NET-1
    if (a === 192 && b === 88 && parts[2] === 99) return true; // 192.88.99/24 deprecated 6to4 relay anycast
    if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmarking (RFC 2544)
    if (a === 198 && b === 51 && parts[2] === 100) return true; // TEST-NET-2
    if (a === 203 && b === 0 && parts[2] === 113) return true; // TEST-NET-3
    if (a >= 224) return true; // 224/4 multicast + 240/4 reserved
    return false;
  }
  if (isIP(trimmed) === 6) {
    const lower = trimmed.toLowerCase();
    if (lower === '::1' || lower === '::') return true; // loopback / unspecified
    if (lower.startsWith('fe8') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb')) {
      return true; // fe80::/10 link-local
    }
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // fc00::/7 unique-local
    if (lower.startsWith('ff')) return true; // ff00::/8 multicast
    return false;
  }
  return true; // Không phải IP hợp lệ → coi như không an toàn.
}

/** true khi IP là loopback (127/8, ::1) hoặc hostname là localhost. */
export function isLoopbackTarget(host: string): boolean {
  const lower = host.toLowerCase();
  if (lower === 'localhost' || lower.endsWith('.localhost')) return true;
  if (isIP(lower) === 4) {
    return lower.split('.')[0] === '127';
  }
  return lower === '::1';
}

// --- IP / CIDR ---------------------------------------------------------------

/** Parse một IP (v4/v6) thành BigInt + số bit (32/128). null khi không phải IP. */
function parseIpToBigInt(ip: string): { value: bigint; bits: number } | null {
  if (isIP(ip) === 4) {
    const parts = ip.split('.').map(Number);
    let value = 0n;
    for (const p of parts) value = (value << 8n) | BigInt(p);
    return { value, bits: 32 };
  }
  if (isIP(ip) === 6) {
    // Mở rộng '::' rồi parse từng nhóm 16-bit.
    const lower = ip.toLowerCase();
    const [head, tail] = lower.split('::');
    const headParts = head === '' ? [] : head.split(':');
    const tailParts = tail === undefined || tail === '' ? [] : tail.split(':');
    if (lower.includes('::') && headParts.length + tailParts.length >= 8) return null;
    const missing = 8 - headParts.length - tailParts.length;
    if (missing < 0) return null;
    const groups = [
      ...headParts,
      ...Array<string>(missing).fill('0'),
      ...tailParts,
    ];
    if (groups.length !== 8) return null;
    let value = 0n;
    for (const g of groups) {
      const n = Number.parseInt(g, 16);
      if (!Number.isFinite(n) || n < 0 || n > 0xffff) return null;
      value = (value << 16n) | BigInt(n);
    }
    return { value, bits: 128 };
  }
  return null;
}

/** Parse CIDR ('203.0.113.0/24', '2001:db8::/32') hoặc IP đơn thành { network, bits, prefix }. */
function parseCidr(entry: string): { network: bigint; bits: number; prefix: number } | null {
  const trimmed = entry.trim();
  const slash = trimmed.indexOf('/');
  if (slash === -1) {
    const parsed = parseIpToBigInt(trimmed);
    if (parsed === null) return null;
    return { network: parsed.value, bits: parsed.bits, prefix: parsed.bits };
  }
  const addr = trimmed.slice(0, slash);
  const prefix = Number.parseInt(trimmed.slice(slash + 1), 10);
  const parsed = parseIpToBigInt(addr);
  if (parsed === null) return null;
  if (!Number.isFinite(prefix) || prefix < 0 || prefix > parsed.bits) return null;
  const hostBits = BigInt(parsed.bits - prefix);
  const network = (parsed.value >> hostBits) << hostBits;
  return { network, bits: parsed.bits, prefix };
}

/** true khi `ip` nằm trong `entry` (IP đơn hoặc CIDR, v4/v6). Entry lỗi → false. */
export function ipInRange(ip: string, entry: string): boolean {
  const parsedIp = parseIpToBigInt(ip);
  const cidr = parseCidr(entry);
  if (parsedIp === null || cidr === null) return false;
  if (parsedIp.bits !== cidr.bits) return false;
  const hostBits = BigInt(cidr.bits - cidr.prefix);
  const network = (parsedIp.value >> hostBits) << hostBits;
  return network === cidr.network;
}

/** true khi `ip` nằm trong ít nhất một entry của `ranges`. */
export function ipInRanges(ip: string, ranges: readonly string[]): boolean {
  return ranges.some((entry) => ipInRange(ip, entry));
}

// --- Host matching -----------------------------------------------------------

/** Khớp host với một pattern allowlist: exact, hoặc `*.example.com` (subdomain, không khớp bare domain). */
export function matchAllowHost(host: string, pattern: string): boolean {
  const h = host.toLowerCase();
  const p = pattern.toLowerCase().trim();
  if (p.startsWith('*.')) {
    const suffix = p.slice(1); // '.example.com'
    return h.endsWith(suffix) && h.length > suffix.length;
  }
  return h === p;
}

/** true khi `host` khớp ít nhất một pattern trong `allowHosts`. */
export function hostAllowlisted(host: string, allowHosts: readonly string[]): boolean {
  return allowHosts.some((pattern) => matchAllowHost(host, pattern));
}

// --- Policy ------------------------------------------------------------------

export const GITHUB_HOSTS = ['github.com', 'ssh.github.com'] as const;

/** Policy mặc định: fail-closed, mode allowlist rỗng (chặn mọi agent network), local-service loopback được phép. */
export function createDefaultEgressPolicy(): EgressPolicy {
  return {
    enabled: true,
    mode: 'allowlist',
    allowHosts: [],
    allowIpRanges: [],
    allowPrivateDestinations: false,
    allowLocalServices: true,
    githubEgressIps: [],
    failClosed: true,
  };
}

/**
 * Policy "allow-public": mọi host public được ra ngoài, chỉ chặn đích
 * private — cùng ngữ nghĩa với SSRF guard cũ (`packages/tools/src/ssrf.ts`).
 * Dùng khi host muốn nới lỏng từ fail-closed mặc định mà vẫn giữ chặn LAN.
 */
export function createAllowPublicEgressPolicy(): EgressPolicy {
  return { ...createDefaultEgressPolicy(), mode: 'allow-public' };
}

function normalizeStringList(raw: unknown, what: string): string[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.some((v) => typeof v !== 'string' || v.trim() === '')) {
    throw new Error(`Invalid egress policy: "${what}" must be an array of non-empty strings`);
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of raw as string[]) {
    const normalized = v.trim().toLowerCase();
    if (!seen.has(normalized)) {
      seen.add(normalized);
      out.push(normalized);
    }
  }
  return out;
}

function normalizeBoolean(raw: unknown, what: string, fallback: boolean): boolean {
  if (raw === undefined || raw === null) return fallback;
  if (typeof raw !== 'boolean') {
    throw new Error(`Invalid egress policy: "${what}" must be a boolean`);
  }
  return raw;
}

/**
 * Validate + chuẩn hoá một policy (từ file/JSON/RPC) và trả về bản đầy
 * đủ mặc định. Ném Error rõ ràng khi shape sai. Không mutate input.
 */
export function validateEgressPolicy(raw: unknown): EgressPolicy {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error('Invalid egress policy: must be an object');
  }
  const rec = raw as Record<string, unknown>;
  if (rec['mode'] !== undefined && rec['mode'] !== 'allowlist' && rec['mode'] !== 'allow-public') {
    throw new Error('Invalid egress policy: "mode" must be "allowlist" or "allow-public"');
  }
  const allowHosts = normalizeStringList(rec['allowHosts'], 'allowHosts');
  for (const h of allowHosts) {
    if (h.includes('/') || h.includes(':') || h.includes(' ')) {
      throw new Error(`Invalid egress policy: allowHosts entry "${h}" must be a hostname or "*.domain"`);
    }
  }
  const allowIpRanges = normalizeStringList(rec['allowIpRanges'], 'allowIpRanges');
  for (const r of allowIpRanges) {
    if (parseCidr(r) === null) {
      throw new Error(`Invalid egress policy: allowIpRanges entry "${r}" must be an IP or CIDR`);
    }
  }
  const githubEgressIps = normalizeStringList(rec['githubEgressIps'], 'githubEgressIps');
  for (const r of githubEgressIps) {
    if (parseCidr(r) === null) {
      throw new Error(`Invalid egress policy: githubEgressIps entry "${r}" must be an IP or CIDR`);
    }
  }
  return {
    enabled: normalizeBoolean(rec['enabled'], 'enabled', true),
    mode: (rec['mode'] as EgressPolicy['mode']) ?? 'allowlist',
    allowHosts,
    allowIpRanges,
    allowPrivateDestinations: normalizeBoolean(rec['allowPrivateDestinations'], 'allowPrivateDestinations', false),
    allowLocalServices: normalizeBoolean(rec['allowLocalServices'], 'allowLocalServices', true),
    githubEgressIps,
    failClosed: normalizeBoolean(rec['failClosed'], 'failClosed', true),
  };
}

/** Merge policy team (override) lên trên policy chung: team có field nào thì thắng field đó. */
export function mergeEgressPolicies(base: EgressPolicy, override: EgressPolicy): EgressPolicy {
  const merged = validateEgressPolicy({ ...validateEgressPolicy(base), ...validateEgressPolicy(override) });
  // validateEgressPolicy đã điền mặc định cho field thiếu — merge thủ
  // công để field team không đặt thì giữ giá trị base, không rơi về mặc định.
  const b = validateEgressPolicy(base);
  const o = override;
  return {
    enabled: o.enabled ?? b.enabled,
    mode: o.mode ?? b.mode,
    allowHosts: o.allowHosts !== undefined ? [...o.allowHosts] : [...(b.allowHosts ?? [])],
    allowIpRanges: o.allowIpRanges !== undefined ? [...o.allowIpRanges] : [...(b.allowIpRanges ?? [])],
    allowPrivateDestinations: o.allowPrivateDestinations ?? b.allowPrivateDestinations,
    allowLocalServices: o.allowLocalServices ?? b.allowLocalServices,
    githubEgressIps: o.githubEgressIps !== undefined ? [...o.githubEgressIps] : [...(b.githubEgressIps ?? [])],
    failClosed: o.failClosed ?? b.failClosed,
  };
}

// --- Target parsing ----------------------------------------------------------

const URL_TARGET_RE = /\b(?:https?|ssh|git|ftp):\/\/[^\s'"<>\x60]+/g;
const GIT_SCP_RE = /\bgit@([A-Za-z0-9.-]+):[^\s'"<>\x60]+/g;
const TRAILING_PUNCT_RE = /[.,;:!?)\]}'"]+$/;

const CURL_OPTIONS_WITH_VALUE = new Set([
  // Short and common transfer options.
  '-A', '--user-agent',
  '-b', '--cookie',
  '-c', '--cookie-jar',
  '-C', '--continue-at',
  '-d', '--data', '--data-ascii', '--data-binary', '--data-raw', '--data-urlencode',
  '-D', '--dump-header',
  '-e', '--referer',
  '-E', '--cert', '--cert-type',
  '-F', '--form', '--form-string',
  '--expand-data', '--expand-url', '--expand-variable',
  '-H', '--header',
  '-K', '--config',
  '-m', '--max-time', '--connect-timeout', '--max-redirs', '--retry', '--retry-delay',
  '-o', '--output', '--output-dir',
  '-P', '--ftp-port',
  '-Q', '--quote',
  '-r', '--range',
  '-t', '--telnet-option',
  '-T', '--upload-file', '--upload-flags',
  '-u', '--user',
  '-U', '--proxy-user',
  '-w', '--write-out',
  '-X', '--request',
  '-Y', '--speed-limit',
  '-y', '--speed-time',
  '-z', '--time-cond',

  // Connection, TLS, DNS and transfer settings with separate values.
  '--abstract-unix-socket', '--alt-svc', '--aws-sigv4',
  '--cacert', '--capath', '--ciphers', '--create-file-mode', '--crlfile', '--curves',
  '--delegation',
  '--dns-interface', '--dns-ipv4-addr', '--dns-ipv6-addr', '--dns-servers', '--doh-url',
  '--ech', '--egd-file', '--engine', '--etag-compare', '--etag-save', '--expect100-timeout',
  '--ftp-account', '--ftp-alternative-to-user', '--ftp-method', '--ftp-ssl-ccc-mode',
  '--happy-eyeballs-timeout-ms', '--haproxy-clientip',
  '--hostpubmd5', '--hostpubsha256', '--hsts',
  '--interface', '--ip-tos', '--ipfs-gateway', '--json',
  '--keepalive-cnt', '--keepalive-time',
  '--key', '--key-type', '--knownhosts', '--krb',
  '--libcurl', '--limit-rate', '--local-port', '--login-options',
  '--mail-auth', '--mail-from', '--mail-rcpt',
  '--max-filesize', '--max-redirs', '--max-time',
  '--netrc-file', '--noproxy', '--oauth2-bearer',
  '--parallel-max', '--parallel-max-host',
  '--pass', '--pinnedpubkey',
  '--proto', '--proto-default', '--proto-redir',
  '--pubkey', '--random-file', '--rate',
  '--request-target', '--retry-max-time',
  '--sasl-authzid', '--service-name', '--sigalgs',
  '--socks4', '--socks4a', '--socks5', '--socks5-gssapi-service', '--socks5-hostname',
  '--stderr',
  '--tftp-blksize', '--tls-max', '--tls13-ciphers', '--tlsauthtype', '--tlspassword', '--tlsuser',
  '--trace', '--trace-ascii', '--trace-config',
  '--unix-socket', '--url-query', '--variable', '--vlan-priority',

  // Proxy TLS/auth options. Proxy endpoints themselves are parsed below.
  '--proxy-cacert', '--proxy-capath', '--proxy-cert', '--proxy-cert-type',
  '--proxy-ciphers', '--proxy-crlfile', '--proxy-header', '--proxy-key',
  '--proxy-key-type', '--proxy-pass', '--proxy-pinnedpubkey', '--proxy-service-name',
  '--proxy-tls13-ciphers', '--proxy-tlsauthtype', '--proxy-tlspassword',
  '--proxy-tlsuser',

  // Proxy endpoint flags: their values are separately added as egress targets.
  '--preproxy', '--proxy1.0',
]);

const WGET_OPTIONS_WITH_VALUE = new Set([
  '-A', '--accept',
  '-a', '--append-output',
  '-D', '--domains',
  '-e', '--execute',
  '-i', '--input-file',
  '-I', '--include-directories',
  '-o', '--output-file',
  '-O', '--output-document',
  '-P', '--directory-prefix',
  '-R', '--reject',
  '-T', '--timeout',
  '-t', '--tries',
  '-U', '--user-agent',
  '-w', '--wait',
  '-X', '--exclude-directories',

  '--accept-regex', '--append-output', '--backups', '--base',
  '--bind-address', '--bind-dns-address',
  '--body-data', '--body-file',
  '--ca-certificate', '--certificate', '--compression', '--config',
  '--connect-timeout', '--cut-dirs',
  '--default-page', '--dns-servers', '--dns-timeout',
  '--egd-file', '--exclude-domains',
  '--follow-tags', '--ftp-password', '--ftp-user',
  '--header', '--http-password', '--http-user',
  '--ignore-tags', '--limit-rate', '--load-cookies',
  '--local-encoding', '--max-redirect', '--method',
  '--output-document', '--output-file',
  '--password', '--post-data', '--post-file', '--prefer-family',
  '--private-key', '--private-key-type', '--progress',
  '--proxy-password', '--proxy-user',
  '--quota', '--random-file', '--read-timeout', '--referer',
  '--regex-type', '--reject-regex', '--remote-encoding',
  '--restrict-file-names', '--save-cookies', '--secure-protocol',
  '--timeout', '--tries', '--user',
  '--wait', '--waitretry',
]);

/** Parse một target (URL string, host trần, hoặc EgressTarget) thành { host, scheme }. Ném EgressError khi không parse được. */
export function parseEgressTarget(target: string | URL | EgressTarget): EgressTarget {
  if (typeof target === 'object' && target !== null && !(target instanceof URL) && 'host' in target) {
    const host = String((target as EgressTarget).host ?? '').trim().toLowerCase();
    if (host === '') {
      throw new EgressError('blocked', 'Egress: đích trống, không kiểm tra được.', 'egress_invalid_target');
    }
    return { host, scheme: (target as EgressTarget).scheme, raw: (target as EgressTarget).raw };
  }
  const raw = target instanceof URL ? target.toString() : String(target);
  const trimmed = raw.trim();
  if (trimmed === '') {
    throw new EgressError('blocked', 'Egress: đích trống, không kiểm tra được.', 'egress_invalid_target');
  }
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) {
    let url: URL;
    try {
      url = new URL(trimmed);
    } catch {
      throw new EgressError('blocked', 'Egress: URL đích không parse được, chặn.', 'egress_invalid_target');
    }
    if (url.hostname === '') {
      throw new EgressError('blocked', 'Egress: URL đích không có host, chặn.', 'egress_invalid_target');
    }
    // WHATWG URL giữ ngoặc vuông cho IPv6 ('[::1]') — bỏ ngoặc để
    // isIP/isPrivateIp/isLoopbackTarget nhận diện đúng.
    const rawHost = url.hostname.toLowerCase();
    const host =
      rawHost.startsWith('[') && rawHost.endsWith(']') ? rawHost.slice(1, -1) : rawHost;
    return { host, scheme: url.protocol.replace(':', ''), raw: trimmed };
  }
  const scp = trimmed.match(/^git@([A-Za-z0-9.-]+):/);
  if (scp !== null) {
    return { host: (scp[1] as string).toLowerCase(), scheme: 'ssh', raw: trimmed };
  }
  // Host trần (không scheme): coi như hostname https. Dấu '/' hay khoảng
  // trắng thì không phải host hợp lệ → chặn.
  if (/[\s/:]/.test(trimmed)) {
    throw new EgressError('blocked', 'Egress: đích không phải host/URL hợp lệ, chặn.', 'egress_invalid_target');
  }
  return { host: trimmed.toLowerCase(), scheme: 'https', raw: trimmed };
}

/**
 * Split just enough shell syntax to distinguish common HTTP-client
 * operands from option values. This is deliberately not a shell parser:
 * it never expands substitutions or executes anything.
 */
function tokenizeShellCommand(command: string): string[] {
  const tokens: string[] = [];
  let token = '';
  let quote: "'" | '"' | null = null;
  let escaped = false;
  const push = (): void => {
    if (token !== '') tokens.push(token);
    token = '';
  };

  for (const char of command) {
    if (escaped) {
      token += char;
      escaped = false;
      continue;
    }
    if (char === '\\' && quote !== "'") {
      escaped = true;
      continue;
    }
    if (quote !== null) {
      if (char === quote) quote = null;
      else token += char;
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      continue;
    }
    if (/\s/.test(char)) {
      push();
      continue;
    }
    if (char === ';' || char === '|' || char === '&') {
      push();
      tokens.push(char);
      continue;
    }
    token += char;
  }
  if (escaped) token += '\\';
  push();
  return tokens;
}

function httpClientKind(token: string): 'curl' | 'wget' | undefined {
  if (token.includes('=')) return undefined;
  const basename = token.replace(/\\/g, '/').split('/').pop()?.toLowerCase();
  if (basename === 'curl' || basename === 'curl.exe') return 'curl';
  if (basename === 'wget' || basename === 'wget.exe') return 'wget';
  return undefined;
}

function parseHttpClientTarget(value: string): EgressTarget | undefined {
  const trimmed = value.trim();
  const cleaned =
    trimmed.startsWith('[') && trimmed.endsWith(']')
      ? trimmed
      : trimmed.replace(TRAILING_PUNCT_RE, '');
  if (cleaned === '' || cleaned === '-') return undefined;
  try {
    const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(cleaned) ? cleaned : 'https://' + cleaned;
    const url = new URL(candidate);
    if (!url.hostname || url.hostname === '*') return undefined;
    return parseEgressTarget(url);
  } catch {
    return undefined;
  }
}

function isAttachedShortOption(token: string, options: Set<string>): boolean {
  if (!token.startsWith('-') || token.startsWith('--')) return false;
  for (const option of options) {
    if (
      option.length === 2 &&
      option[0] === '-' &&
      token.length > option.length &&
      token.startsWith(option)
    ) {
      return true;
    }
  }
  return false;
}

function appendCurlOptionTarget(value: string, push: (target: EgressTarget) => void): void {
  const target = parseHttpClientTarget(value);
  if (target) push(target);
}

function appendDnsServerTargets(value: string, push: (target: EgressTarget) => void): void {
  for (const entry of value.split(',')) {
    const address = entry.trim();
    if (address === '') continue;
    // curl / Wget DNS-server lists may contain bare IPv4 or IPv6 literals;
    // preserve them as explicit network targets rather than URL operands.
    if (isIP(address) !== 0) {
      push({ host: address.toLowerCase(), scheme: 'https', raw: address });
    } else {
      appendCurlOptionTarget(address, push);
    }
  }
}

function appendCurlResolveTargets(value: string, push: (target: EgressTarget) => void): void {
  const match = value.match(/^(?:\[[^\]]+\]|[^:]+):(\d+):(.+)$/);
  if (!match) return;
  for (const address of (match[2] as string).split(',')) {
    appendCurlOptionTarget(address.trim(), push);
  }
}

function appendCurlConnectToTarget(value: string, push: (target: EgressTarget) => void): void {
  const match = value.match(/^(?:\[[^\]]+\]|[^:]+):(\d+):(?:\[([^\]]+)\]|([^:]+)):(\d+)$/);
  if (!match) return;
  const host = match[2] ? '[' + match[2] + ']' : match[3] as string;
  appendCurlOptionTarget(host, push);
}

/**
 * Trích các đích mạng từ một chuỗi lệnh shell. Bắt URL có scheme,
 * Git SCP-like (git@host:path) và URL operand dạng host trần trong
 * các lệnh curl/wget thông dụng (curl -I example.com,
 * wget example.com/file). Host trần trong giá trị option như --header,
 * --user-agent và --output không bị hiểu nhầm thành đích; URL có scheme
 * vẫn được bộ quét URL chung nhận diện một cách thận trọng.
 *
 * Đây là heuristic tĩnh, KHÔNG phải shell parser: không đọc config file,
 * không mở rộng command substitution và không thể kiểm soát process tự
 * mở socket. Trả về danh sách đã dedupe; không thực thi gì, không DNS.
 */
export function extractNetworkTargets(command: string): EgressTarget[] {
  const seen = new Set<string>();
  const out: EgressTarget[] = [];
  const push = (target: EgressTarget): void => {
    const key = (target.scheme ?? '') + '://' + target.host;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(target);
  };

  for (const match of command.matchAll(URL_TARGET_RE)) {
    const cleaned = match[0].replace(TRAILING_PUNCT_RE, '');
    try {
      push(parseEgressTarget(cleaned));
    } catch {
      // URL bắt bằng regex nhưng parse lỗi → bỏ qua ở đây; lệnh vẫn
      // qua denylist, và phía thực thi sẽ lỗi rõ khi chạy.
    }
  }
  for (const match of command.matchAll(GIT_SCP_RE)) {
    push({ host: (match[1] as string).toLowerCase(), scheme: 'ssh', raw: match[0] });
  }

  const tokens = tokenizeShellCommand(command);
  for (let i = 0; i < tokens.length; i += 1) {
    const client = httpClientKind(tokens[i] as string);
    if (!client) continue;
    const valueOptions = client === 'curl' ? CURL_OPTIONS_WITH_VALUE : WGET_OPTIONS_WITH_VALUE;
    let optionsEnded = false;

    for (let j = i + 1; j < tokens.length; j += 1) {
      const token = tokens[j] as string;
      if (token === ';' || token === '|' || token === '&') break;
      if (httpClientKind(token)) break;
      if (token === '--') {
        optionsEnded = true;
        continue;
      }

      if (token === '--dns-servers' || token.startsWith('--dns-servers=')) {
        const value = token === '--dns-servers' ? tokens[j + 1] : token.slice('--dns-servers='.length);
        if (value !== undefined && value !== ';' && value !== '|' && value !== '&') {
          appendDnsServerTargets(value, push);
          if (token === '--dns-servers') j += 1;
        }
        continue;
      }

      if (client === 'curl') {
        const inlineOptions = [
          ['--url=', appendCurlOptionTarget],
          ['--proxy=', appendCurlOptionTarget],
          ['--preproxy=', appendCurlOptionTarget],
          ['--proxy1.0=', appendCurlOptionTarget],
          ['--socks4=', appendCurlOptionTarget],
          ['--socks4a=', appendCurlOptionTarget],
          ['--socks5=', appendCurlOptionTarget],
          ['--socks5-hostname=', appendCurlOptionTarget],
          ['--resolve=', appendCurlResolveTargets],
          ['--connect-to=', appendCurlConnectToTarget],
        ] as const;
        const inline = inlineOptions.find(([prefix]) => token.startsWith(prefix));
        if (inline) {
          inline[1](token.slice(inline[0].length), push);
          continue;
        }

        if (
          token === '--url' || token === '--proxy' || token === '-x' ||
          token === '--preproxy' || token === '--proxy1.0' ||
          token === '--socks4' || token === '--socks4a' ||
          token === '--socks5' || token === '--socks5-hostname' ||
          token === '--resolve' || token === '--connect-to'
        ) {
          const value = tokens[j + 1];
          if (value !== undefined && value !== ';' && value !== '|' && value !== '&') {
            if (token === '--resolve') appendCurlResolveTargets(value, push);
            else if (token === '--connect-to') appendCurlConnectToTarget(value, push);
            else appendCurlOptionTarget(value, push);
            j += 1;
          }
          continue;
        }

        if (token.startsWith('-x') && token.length > 2 && !token.startsWith('--')) {
          appendCurlOptionTarget(token.slice(2), push);
          continue;
        }
      }

      if (!optionsEnded && token.startsWith('-') && token !== '-') {
        const equalsAt = token.indexOf('=');
        const option = equalsAt >= 0 ? token.slice(0, equalsAt) : token;
        if (valueOptions.has(token)) {
          j += 1;
        } else if (equalsAt >= 0 && valueOptions.has(option)) {
          // Long option with an inline value, e.g. --header=Authorization:...
        } else if (isAttachedShortOption(token, valueOptions)) {
          // Short option and its value share one token, e.g. -o/tmp/output.
        }
        continue;
      }

      if (token.startsWith('-')) continue;
      const target = parseHttpClientTarget(token);
      if (target) push(target);
    }
  }
  return out;
}

// --- Checking ----------------------------------------------------------------

export interface CheckEgressOptions {
  /** Ngữ cảnh kiểm tra (mặc định 'agent'). */
  context?: EgressContext;
  /** Hàm resolve DNS (test inject fake; mặc định dns.lookup). */
  lookupFn?: (hostname: string) => Promise<Array<{ address: string }>>;
  /** DNS resolution deadline in milliseconds (default 5000; range 1..120000). */
  dnsTimeoutMs?: number;
  /** Telemetry ghi đếm (mặc định instance global; null = không ghi). */
  telemetry?: EgressTelemetry | null;
}

function resolvePolicy(policy: EgressPolicy | undefined | null): EgressPolicy {
  if (policy === undefined || policy === null) {
    throw new EgressError(
      'unconfigured',
      'Egress chưa cấu hình (egress_unconfigured): chưa có policy egress rõ ràng nên chặn. ' +
        'Cấu hình allowlist host/IP cho bot/team rồi thử lại.',
    );
  }
  const valid = validateEgressPolicy(policy);
  if (valid.enabled === false) {
    throw new EgressError(
      'unconfigured',
      'Egress chưa cấu hình (egress_unconfigured): policy egress đang tắt nên chặn. ' +
        'Bật policy rồi thử lại.',
    );
  }
  return valid;
}

function blocked(kind: EgressErrorKind, code: EgressErrorCode, message: string): EgressError {
  return new EgressError(kind, message, code);
}

/**
 * Kiểm tra một IP literal đã parse xong (bước chung cho checkEgress và
 * checkEgressSync). Ném EgressError khi bị chặn, trả về EgressDecision
 * khi qua. `isGithub` = context github-checkout (áp githubEgressIps).
 */
function checkLiteralIp(
  ip: string,
  policy: EgressPolicy,
  isGithub: boolean,
): EgressDecision {
  if (isPrivateIp(ip)) {
    if (policy.allowPrivateDestinations === true) {
      return { allowed: true, reason: 'private-allowed' };
    }
    throw blocked(
      'blocked',
      'egress_private_destination',
      `Egress chặn đích private (egress_private_destination): IP đích là địa chỉ nội bộ/riêng. ` +
        `Chỉ cho phép khi policy bật allowPrivateDestinations.`,
    );
  }
  if (isGithub && (policy.githubEgressIps?.length ?? 0) > 0) {
    if (ipInRanges(ip, policy.githubEgressIps ?? [])) {
      return { allowed: true, reason: 'github-egress-ip' };
    }
    throw blocked(
      'blocked',
      'egress_not_allowlisted',
      'Egress chặn GitHub checkout (egress_not_allowlisted): IP đích không nằm trong githubEgressIps của policy.',
    );
  }
  if (policy.mode === 'allowlist') {
    if (ipInRanges(ip, policy.allowIpRanges ?? [])) {
      return { allowed: true, reason: 'allowlisted-ip' };
    }
    throw blocked(
      'blocked',
      'egress_not_allowlisted',
      'Egress chặn đích ngoài allowlist (egress_not_allowlisted): IP đích không có trong allowIpRanges của policy.',
    );
  }
  return { allowed: true, reason: 'allow-public' };
}

/**
 * Kiểm tra một đích mạng theo policy. Trả về EgressDecision khi cho
 * qua, ném EgressError (kèm `kind`/`code`) khi chặn. Không ghi URL/path
 * vào telemetry hay message lỗi ngoài host.
 */
export async function checkEgress(
  target: string | URL | EgressTarget,
  policy: EgressPolicy | undefined | null,
  opts: CheckEgressOptions = {},
): Promise<EgressDecision> {
  const context = opts.context ?? 'agent';
  const telemetry = opts.telemetry === undefined ? defaultEgressTelemetry : opts.telemetry;
  try {
    const decision = await checkEgressInner(target, policy, context, opts.lookupFn, opts.dnsTimeoutMs);
    telemetry?.record('allowed', context);
    return decision;
  } catch (err) {
    if (err instanceof EgressError) {
      telemetry?.record(err.kind, context);
    }
    throw err;
  }
}

async function checkEgressInner(
  target: string | URL | EgressTarget,
  policyInput: EgressPolicy | undefined | null,
  context: EgressContext,
  lookupFn?: CheckEgressOptions['lookupFn'],
  dnsTimeoutMs?: CheckEgressOptions['dnsTimeoutMs'],
): Promise<EgressDecision> {
  const policy = resolvePolicy(policyInput);
  const parsed = parseEgressTarget(target);
  const host = parsed.host;
  const isGithub = context === 'github-checkout';

  // Loopback / localhost: chỉ local-service (allowLocalServices) hoặc
  // allowPrivateDestinations mới qua. Agent gọi 127.0.0.1 vẫn chặn.
  if (isLoopbackTarget(host)) {
    if (context === 'local-service' && policy.allowLocalServices !== false) {
      return { allowed: true, reason: 'local-service' };
    }
    if (policy.allowPrivateDestinations === true) {
      return { allowed: true, reason: 'private-allowed' };
    }
    throw blocked(
      'blocked',
      'egress_loopback_blocked',
      `Egress chặn localhost/loopback (egress_loopback_blocked): host "${host}" là đích nội bộ. ` +
        `Agent không được gọi service nội bộ; chỉ local-service (vd Ollama 127.0.0.1) mới được phép.`,
    );
  }

  // IP literal: kiểm tra trực tiếp, không cần DNS.
  if (isIP(host) !== 0) {
    return checkLiteralIp(host, policy, isGithub);
  }

  // Hostname, mode allowlist: phải khớp allowHosts trước khi resolve
  // DNS — ngoài allowlist thì chặn luôn, không rò rỉ đích ra ngoài.
  if (policy.mode === 'allowlist') {
    const inAllowHosts = hostAllowlisted(host, policy.allowHosts ?? []);
    const isGithubHost = (GITHUB_HOSTS as readonly string[]).includes(host);
    if (!inAllowHosts) {
      // GitHub checkout: githubEgressIps là allowlist theo IP — host
      // github.com vẫn phải qua bước DNS bên dưới để kiểm tra IP, nên
      // không chặn sớm khi context github-checkout và có githubEgressIps.
      if (!(isGithub && isGithubHost && (policy.githubEgressIps?.length ?? 0) > 0)) {
        throw blocked(
          'blocked',
          'egress_not_allowlisted',
          `Egress chặn đích ngoài allowlist (egress_not_allowlisted): host "${host}" không có trong allowHosts của policy.`,
        );
      }
    }
    if (inAllowHosts && !isGithub) {
      return checkResolvedAddresses(host, policy, false, lookupFn, dnsTimeoutMs);
    }
    if (isGithub && isGithubHost) {
      return checkResolvedAddresses(host, policy, true, lookupFn, dnsTimeoutMs);
    }
    // inAllowHosts && isGithub nhưng host không phải github.com (vd
    // allowHosts có 'example.com' mà context là github-checkout):
    // rơi xuống kiểm tra DNS thường.
    return checkResolvedAddresses(host, policy, false, lookupFn, dnsTimeoutMs);
  }

  // Mode allow-public: resolve DNS, mọi địa chỉ đều phải public.
  return checkResolvedAddresses(host, policy, isGithub, lookupFn, dnsTimeoutMs);
}

async function checkResolvedAddresses(
  host: string,
  policy: EgressPolicy,
  isGithub: boolean,
  lookupFn?: CheckEgressOptions['lookupFn'],
  dnsTimeoutMs?: CheckEgressOptions['dnsTimeoutMs'],
): Promise<EgressDecision> {
  const resolve =
    lookupFn ??
    (async (hostname: string) => dnsLookup(hostname, { all: true, verbatim: true }));
  let addresses: Array<{ address: string }>;
  try {
    addresses = await withDnsLookupTimeout(resolve(host), dnsTimeoutMs);
  } catch (err) {
    const detail = err instanceof Error && err.name === 'TimeoutError'
      ? `DNS lookup timed out after ${dnsTimeoutMs ?? DEFAULT_DNS_LOOKUP_TIMEOUT_MS} ms`
      : 'DNS resolution failed';
    if (policy.failClosed !== false) {
      throw blocked(
        'unreachable',
        'egress_unreachable',
        `Egress không xác minh được đích (egress_unreachable): ${detail} cho host "${host}" nên không fetch/kết nối.`,
      );
    }
    return { allowed: true, reason: 'unverified-public' };
  }
  if (addresses.length === 0) {
    throw blocked(
      'invalid_response',
      'egress_invalid_response',
      `Egress chặn đích (egress_invalid_response): host "${host}" không resolve ra địa chỉ nào.`,
    );
  }
  for (const { address } of addresses) {
    if (isPrivateIp(address)) {
      if (policy.allowPrivateDestinations === true) continue;
      throw blocked(
        'blocked',
        'egress_private_destination',
        `Egress chặn đích private (egress_private_destination): host "${host}" resolve ra IP nội bộ/riêng.`,
      );
    }
    if (isGithub && (policy.githubEgressIps?.length ?? 0) > 0) {
      if (!ipInRanges(address, policy.githubEgressIps ?? [])) {
        throw blocked(
          'blocked',
          'egress_not_allowlisted',
          'Egress chặn GitHub checkout (egress_not_allowlisted): IP mà github.com resolve ra không nằm trong githubEgressIps của policy.',
        );
      }
    }
  }
  if (isGithub && (policy.githubEgressIps?.length ?? 0) > 0) {
    return { allowed: true, reason: 'github-egress-ip' };
  }
  return { allowed: true, reason: policy.mode === 'allowlist' ? 'allowlisted-host' : 'allow-public' };
}

/**
 * Bản đồng bộ của `checkEgress` (không DNS) cho đường không await được
 * (daemon flush fragment lúc đóng session). Quy tắc:
 *  - Loopback / IP literal: kiểm tra đầy đủ như bản async.
 *  - Hostname, mode allowlist: phải khớp allowHosts, nếu không chặn
 *    (không cần DNS). Khớp rồi thì cho qua mà KHÔNG xác minh DNS
 *    (giới hạn đã ghi: DNS rebinding không bị bắt ở đường này).
 *  - Hostname, mode allow-public: không xác minh được → `unreachable`
 *    khi failClosed, cho qua khi failClosed=false.
 *  - github-checkout + githubEgressIps có giá trị: không xác minh được
 *    IP → `unreachable` khi failClosed.
 */
export function checkEgressSync(
  target: string | URL | EgressTarget,
  policyInput: EgressPolicy | undefined | null,
  opts: { context?: EgressContext; telemetry?: EgressTelemetry | null } = {},
): EgressDecision {
  const context = opts.context ?? 'agent';
  const telemetry = opts.telemetry === undefined ? defaultEgressTelemetry : opts.telemetry;
  try {
    const decision = checkEgressSyncInner(target, policyInput, context);
    telemetry?.record('allowed', context);
    return decision;
  } catch (err) {
    if (err instanceof EgressError) {
      telemetry?.record(err.kind, context);
    }
    throw err;
  }
}

function checkEgressSyncInner(
  target: string | URL | EgressTarget,
  policyInput: EgressPolicy | undefined | null,
  context: EgressContext,
): EgressDecision {
  const policy = resolvePolicy(policyInput);
  const parsed = parseEgressTarget(target);
  const host = parsed.host;
  const isGithub = context === 'github-checkout';

  if (isLoopbackTarget(host)) {
    if (context === 'local-service' && policy.allowLocalServices !== false) {
      return { allowed: true, reason: 'local-service' };
    }
    if (policy.allowPrivateDestinations === true) {
      return { allowed: true, reason: 'private-allowed' };
    }
    throw blocked(
      'blocked',
      'egress_loopback_blocked',
      `Egress chặn localhost/loopback (egress_loopback_blocked): host "${host}" là đích nội bộ.`,
    );
  }
  if (isIP(host) !== 0) {
    return checkLiteralIp(host, policy, isGithub);
  }
  if (policy.mode === 'allowlist') {
    const isGithubHost = (GITHUB_HOSTS as readonly string[]).includes(host);
    if (isGithub && isGithubHost && (policy.githubEgressIps?.length ?? 0) > 0) {
      // Không DNS ở đường sync → không xác minh được IP egress.
      if (policy.failClosed !== false) {
        throw blocked(
          'unreachable',
          'egress_unreachable',
          `Egress không xác minh được đích (egress_unreachable): không kiểm tra được IP của host "${host}" ở đường đồng bộ.`,
        );
      }
      return { allowed: true, reason: 'unverified-public' };
    }
    if (hostAllowlisted(host, policy.allowHosts ?? [])) {
      return { allowed: true, reason: 'allowlisted-host' };
    }
    throw blocked(
      'blocked',
      'egress_not_allowlisted',
      `Egress chặn đích ngoài allowlist (egress_not_allowlisted): host "${host}" không có trong allowHosts của policy.`,
    );
  }
  // Mode allow-public, không DNS → không xác minh được.
  if (policy.failClosed !== false) {
    throw blocked(
      'unreachable',
      'egress_unreachable',
      `Egress không xác minh được đích (egress_unreachable): không kiểm tra được host "${host}" ở đường đồng bộ.`,
    );
  }
  return { allowed: true, reason: 'unverified-public' };
}

/**
 * Kiểm tra checkout từ GitHub (git clone/fetch/pull) theo policy:
 * host phải là github.com/ssh.github.com, IP resolve ra phải nằm trong
 * `githubEgressIps` khi danh sách này có giá trị. Dùng cho git trong
 * box — xem docs/egress-policy.md.
 */
export async function checkGithubCheckout(
  target: string | URL | EgressTarget,
  policy: EgressPolicy | undefined | null,
  opts: CheckEgressOptions = {},
): Promise<EgressDecision> {
  return checkEgress(target, policy, { ...opts, context: 'github-checkout' });
}

/**
 * Phân loại lỗi fetch thành kind egress (dùng cho fetchPublic khi đi
 * qua policy): AbortError/timeout giữ nguyên message cũ của caller;
 * lỗi mạng khác → `unreachable` với message đã khử URL (không rò rỉ
 * đích vào log).
 */
export function classifyEgressFetchError(err: unknown): EgressError {
  if (err instanceof EgressError) return err;
  const e = err as Error;
  if (e?.name === 'AbortError') {
    return new EgressError('unreachable', 'Egress: request bị hủy/timeout (egress_unreachable).');
  }
  return new EgressError(
    'unreachable',
    'Egress không kết nối được tới đích (egress_unreachable): lỗi mạng khi fetch.',
  );
}
