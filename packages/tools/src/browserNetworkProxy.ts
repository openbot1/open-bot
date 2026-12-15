/**
 * Per-browser HTTP proxy that enforces SSRF policy at Chromium's network edge.
 *
 * Every HTTP request, HTTPS CONNECT tunnel, and WebSocket upgrade is validated
 * in this process. DNS is resolved here; upstream sockets connect to the
 * validated IP literal, never the original hostname. This prevents Chromium
 * from performing a second, potentially different DNS lookup after validation.
 */
import { lookup as dnsLookup } from 'node:dns/promises';
import { createServer, request as httpRequest } from 'node:http';
import type { ClientRequest, IncomingMessage, RequestOptions, ServerResponse } from 'node:http';
import { connect as netConnect, isIP } from 'node:net';
import type { AddressInfo, Socket } from 'node:net';
import type { Duplex } from 'node:stream';
/** Minimal structural contract avoids coupling to Playwright's generic Page type identity. */
export interface WebRtcInitPage {
  addInitScript(script: () => void): Promise<unknown>;
}
import { getEffectiveNat64Prefixes } from '@open-bot/core/dist/egress/policy';
import { DEFAULT_DNS_LOOKUP_TIMEOUT_MS, isPrivateIp, withDnsLookupTimeout } from './ssrf';


export type BrowserProxyLookupFn = (
  hostname: string,
) => Promise<Array<{ address: string }>>;

export type BrowserProxyConnectFn = (options: {
  host: string;
  port: number;
  family: number;
  /** Distinguish HTTPS CONNECT tunnels from plain WebSocket upgrades in diagnostics. */
  purpose: 'connect' | 'websocket';
}) => Socket;

export type BrowserProxyRequestFn = (options: RequestOptions) => ClientRequest;

export interface BrowserEgressProxyOptions {
  /** Explicit localhost/loopback only; RFC1918, link-local and metadata remain blocked. */
  allowLocalUrls?: boolean;
  /** Operator-configured RFC 6052 network-specific NAT64 prefixes. */
  nat64Prefixes?: string[];
  /** DNS resolver injection for deterministic tests. */
  lookupFn?: BrowserProxyLookupFn;
  /** DNS resolution deadline in milliseconds (default 5000; range 1..120000). */
  dnsTimeoutMs?: number;
  /** Socket connector injection for deterministic tests; production uses net.connect(). */
  connectFn?: BrowserProxyConnectFn;
  /** HTTP request injection for local controlled-server tests; production uses http.request(). */
  requestFn?: BrowserProxyRequestFn;
  /** Absolute HTTP upstream deadline in milliseconds (default 30000; test seam, range 1..120000). */
  upstreamTimeoutMs?: number;
  /** Upstream TCP connection deadline in milliseconds (default 10000; test seam, range 1..120000). */
  connectTimeoutMs?: number;
  /** Optional test-only observer for HTTP parser errors on the loopback proxy listener. */
  onClientErrorForTests?: (error: Error) => void;
}

export interface BrowserEgressProxy {
  /** Loopback proxy URL suitable for Playwright's Chromium proxy setting. */
  server: string;
  close(): Promise<void>;
}

/**
 * Disable the renderer-facing WebRTC peer-connection API before page code runs.
 * Playwright applies this init script to future documents and frames. This is
 * browser-surface hardening, not an OS-level network sandbox.
 */
export async function disablePageWebRtc(page: WebRtcInitPage): Promise<void> {
  await page.addInitScript(() => {
    for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection']) {
      let target: object | null = globalThis;
      let shadowedGlobal = false;
      while (target && target !== Object.prototype) {
        const current = Object.getOwnPropertyDescriptor(target, name);
        if (current) {
          if (current.configurable === false) {
            if ('value' in current && current.value === undefined) {
              if (target === globalThis) shadowedGlobal = true;
              target = Object.getPrototypeOf(target) as object | null;
              continue;
            }
            throw new Error('Unable to disable the WebRTC peer-connection API.');
          }
          Object.defineProperty(target, name, {
            configurable: false,
            enumerable: current.enumerable ?? true,
            writable: false,
            value: undefined,
          });
          if (target === globalThis) shadowedGlobal = true;
        }
        target = Object.getPrototypeOf(target) as object | null;
      }
      if (!shadowedGlobal) {
        Object.defineProperty(globalThis, name, {
          configurable: false,
          enumerable: true,
          writable: false,
          value: undefined,
        });
      }
    }
  });
}

interface ResolvedEndpoint {
  address: string;
  family: number;
  port: number;
}

const BLOCKED_BODY = 'Blocked by browser egress policy.';
const UPSTREAM_CONNECT_TIMEOUT_MS = 10_000;
const UPSTREAM_HTTP_TIMEOUT_MS = 30_000;

function normalizeHost(hostname: string): string {
  let host = hostname.trim().toLowerCase();
  if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1);
  return host;
}

function isLocalHostname(hostname: string): boolean {
  // A trailing root dot is equivalent to the undotted DNS name.
  const host = hostname.endsWith('.') ? hostname.slice(0, -1) : hostname;
  return host === 'localhost' || host.endsWith('.localhost');
}

function isLoopbackAddress(address: string): boolean {
  if (isIP(address) === 4) return address.split('.')[0] === '127';
  if (isIP(address) === 6) {
    const lower = address.toLowerCase();
    return lower === '::1' || lower === '0:0:0:0:0:0:0:1';
  }
  return false;
}

function parsePort(raw: string): number {
  if (!/^\d{1,5}$/.test(raw)) throw new Error('Invalid destination port.');
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Invalid destination port.');
  }
  return port;
}

/** Parse CONNECT's host:port authority without accepting paths or credentials. */
function parseConnectAuthority(authority: string): { hostname: string; port: number } {
  const match = /^(?:\[([^\]]+)\]|([^:[\]]+)):(\d{1,5})$/.exec(authority.trim());
  if (!match) throw new Error('Invalid CONNECT authority.');
  const hostname = normalizeHost(match[1] ?? match[2] ?? '');
  if (!hostname || hostname.includes('%')) throw new Error('Invalid CONNECT hostname.');
  return { hostname, port: parsePort(match[3]) };
}

async function resolveEndpoint(
  hostname: string,
  port: number,
  options: BrowserEgressProxyOptions,
): Promise<ResolvedEndpoint> {
  const host = normalizeHost(hostname);
  if (!host || host.includes('%')) throw new Error('Invalid destination hostname.');

  const localName = isLocalHostname(host);
  if (localName && !options.allowLocalUrls) {
    throw new Error('Local hostnames are blocked.');
  }

  const family = isIP(host);
  let addresses: Array<{ address: string }>;
  if (family !== 0) {
    addresses = [{ address: host }];
  } else {
    const lookup = options.lookupFn ?? (async (name: string) =>
      dnsLookup(name, { all: true, verbatim: true }));
    try {
      addresses = await withDnsLookupTimeout(lookup(host), options.dnsTimeoutMs);
    } catch (err) {
      if (err instanceof Error && err.name === 'TimeoutError') {
        throw new Error(`Destination DNS resolution timed out after ${options.dnsTimeoutMs ?? DEFAULT_DNS_LOOKUP_TIMEOUT_MS} ms.`);
      }
      throw new Error('Destination DNS resolution failed.');
    }
  }

  if (!Array.isArray(addresses) || addresses.length === 0) {
    throw new Error('Destination did not resolve to an address.');
  }

  // Reject mixed public/private answers as a whole. An explicit localhost
  // or loopback target must resolve exclusively to loopback, even when an
  // injected or misconfigured resolver returns a public address.
  const explicitLoopbackTarget = localName || isLoopbackAddress(host);
  for (const answer of addresses) {
    if (!answer || isIP(answer.address) === 0) {
      throw new Error('Destination DNS returned an invalid IP address.');
    }
    const loopbackAnswer = isLoopbackAddress(answer.address);
    if (options.allowLocalUrls === true && explicitLoopbackTarget && !loopbackAnswer) {
      throw new Error('Explicit localhost target must resolve only to loopback addresses.');
    }
    if (isPrivateIp(answer.address, options.nat64Prefixes)) {
      const approvedLoopback = options.allowLocalUrls === true && explicitLoopbackTarget && loopbackAnswer;
      if (!approvedLoopback) throw new Error('Destination resolves to a local or non-public address.');
    }
  }

  const address = addresses[0].address;
  return { address, family: isIP(address), port };
}

function writeSocketStatus(socket: Duplex, status: number, reason: string): void {
  if (socket.destroyed) return;
  const body = status === 403 ? BLOCKED_BODY : 'Browser egress proxy could not connect.';
  socket.end(
    'HTTP/1.1 ' + status + ' ' + reason + '\r\n' +
    'Connection: close\r\n' +
    'Content-Type: text/plain; charset=utf-8\r\n' +
    'Content-Length: ' + Buffer.byteLength(body) + '\r\n\r\n' +
    body,
  );
}

function deniedResponse(res: ServerResponse): void {
  if (res.headersSent) {
    res.destroy();
    return;
  }
  res.statusCode = 403;
  res.setHeader('content-type', 'text/plain; charset=utf-8');
  res.setHeader('connection', 'close');
  res.end(BLOCKED_BODY);
}

function badGatewayResponse(res: ServerResponse): void {
  if (res.headersSent) {
    res.destroy();
    return;
  }
  res.statusCode = 502;
  res.setHeader('content-type', 'text/plain; charset=utf-8');
  res.setHeader('connection', 'close');
  res.end('Browser egress proxy could not connect to the destination.');
}

function parseHttpTarget(rawTarget: string): URL {
  let url: URL;
  try {
    url = new URL(rawTarget);
  } catch {
    throw new Error('Proxy requests must use an absolute HTTP URL.');
  }
  if (url.protocol !== 'http:' || !url.hostname || url.username || url.password) {
    throw new Error('Only credential-free HTTP proxy requests are supported.');
  }
  return url;
}

function parseUpgradeTarget(rawTarget: string): URL {
  let url: URL;
  try {
    url = new URL(rawTarget);
  } catch {
    throw new Error('WebSocket proxy requests must use an absolute URL.');
  }
  if ((url.protocol !== 'ws:' && url.protocol !== 'http:') || !url.hostname || url.username || url.password) {
    throw new Error('Only credential-free ws:// or http:// proxy upgrades are supported.');
  }
  return url;
}

function filteredHeaders(
  source: IncomingMessage['headers'],
  host: string,
): Record<string, string | string[] | undefined> {
  const headers: Record<string, string | string[] | undefined> = { ...source };
  const connectionTokens = String(source.connection ?? '')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  for (const name of [
    'proxy-authorization', 'proxy-connection', 'connection', 'keep-alive',
    'te', 'trailer', 'upgrade', ...connectionTokens,
  ]) {
    delete headers[name];
  }
  headers.host = host;
  return headers;
}

function outboundResponseHeaders(
  source: IncomingMessage['headers'],
): Record<string, string | string[] | undefined> {
  const headers: Record<string, string | string[] | undefined> = { ...source };
  const connectionTokens = String(source.connection ?? '')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  for (const name of [
    'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
    'te', 'trailer', 'transfer-encoding', 'upgrade', ...connectionTokens,
  ]) {
    delete headers[name];
  }
  return headers;
}

function defaultConnect(options: { host: string; port: number; family: number; purpose: 'connect' | 'websocket' }): Socket {
  // options.host is a validated IP literal: net.connect cannot resolve the
  // original untrusted hostname a second time. Do not pass the diagnostic
  // purpose field to Node's net.connect options.
  return netConnect({ host: options.host, port: options.port, family: options.family });
}

export async function startBrowserEgressProxy(
  options: BrowserEgressProxyOptions = {},
): Promise<BrowserEgressProxy> {
  const policyOptions: BrowserEgressProxyOptions = {
    ...options,
    nat64Prefixes: getEffectiveNat64Prefixes(options.nat64Prefixes),
  };
  const sockets = new Set<Duplex>();
  const connectSocket = options.connectFn ?? defaultConnect;
  const request = options.requestFn ?? httpRequest;
  const upstreamTimeoutMs = options.upstreamTimeoutMs ?? UPSTREAM_HTTP_TIMEOUT_MS;
  if (!Number.isFinite(upstreamTimeoutMs) || upstreamTimeoutMs < 1 || upstreamTimeoutMs > 120_000) {
    throw new Error(`Browser HTTP upstream timeout must be between 1 and 120000 ms, got ${String(upstreamTimeoutMs)}.`);
  }
  const connectTimeoutMs = options.connectTimeoutMs ?? UPSTREAM_CONNECT_TIMEOUT_MS;
  if (!Number.isFinite(connectTimeoutMs) || connectTimeoutMs < 1 || connectTimeoutMs > 120_000) {
    throw new Error(`Browser upstream connect timeout must be between 1 and 120000 ms, got ${String(connectTimeoutMs)}.`);
  }

  const trackSocket = (socket: Duplex): void => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  };

  const server = createServer((req, res) => {
    let url: URL;
    try {
      url = parseHttpTarget(req.url ?? '');
    } catch {
      deniedResponse(res);
      return;
    }

    const port = url.port ? parsePort(url.port) : 80;
    let clientGone = false;
    let upstream: ClientRequest | null = null;
    const abortUpstream = (): void => {
      clientGone = true;
      upstream?.destroy();
    };
    // Register before DNS lookup: the browser may disconnect while resolution
    // is pending. A late continuation must never create an outbound request.
    req.once('aborted', abortUpstream);
    res.once('close', () => {
      if (!res.writableEnded) abortUpstream();
    });

    void resolveEndpoint(url.hostname, port, policyOptions).then((endpoint) => {
      if (clientGone || req.aborted || res.destroyed || res.writableEnded) return;
      const outgoing = request({
        hostname: endpoint.address,
        family: endpoint.family,
        port: endpoint.port,
        method: req.method,
        path: url.pathname + url.search,
        headers: filteredHeaders(req.headers, url.host),
        agent: false,
      });
      upstream = outgoing;
      const connectTimer = setTimeout(() => {
        outgoing.destroy(new Error('Browser HTTP upstream TCP connection exceeded its deadline.'));
      }, connectTimeoutMs);
      connectTimer.unref?.();
      const clearConnectTimer = (): void => clearTimeout(connectTimer);
      outgoing.on('socket', (socket) => {
        trackSocket(socket);
        // Node emits this socket before its TCP connection completes. Enforce
        // the shorter connect budget independently of the full HTTP deadline.
        if (socket.connecting) socket.once('connect', clearConnectTimer);
        else clearConnectTimer();
      });
      const requestTimer = setTimeout(() => {
        outgoing.destroy(new Error('Browser HTTP upstream exceeded its absolute request deadline.'));
      }, upstreamTimeoutMs);
      const clearRequestTimer = (): void => clearTimeout(requestTimer);
      // Bound both the total upstream operation and idle socket periods. This
      // covers connection establishment, response headers, and response body;
      // client disconnect still destroys the request immediately.
      outgoing.setTimeout(upstreamTimeoutMs, () => {
        outgoing.destroy(new Error('Browser HTTP upstream was idle beyond its deadline.'));
      });
      outgoing.once('close', () => { clearConnectTimer(); clearRequestTimer(); });
      outgoing.once('response', (upstreamRes) => {
        clearConnectTimer();
        if (clientGone || res.destroyed) {
          clearRequestTimer();
          upstreamRes.destroy();
          return;
        }
        upstreamRes.once('end', clearRequestTimer);
        upstreamRes.once('aborted', () => {
          clearRequestTimer();
          res.destroy();
        });
        upstreamRes.once('error', () => {
          clearRequestTimer();
          res.destroy();
        });
        upstreamRes.once('close', clearRequestTimer);
        res.writeHead(
          upstreamRes.statusCode ?? 502,
          upstreamRes.statusMessage,
          outboundResponseHeaders(upstreamRes.headers),
        );
        upstreamRes.pipe(res);
      });
      outgoing.once('error', () => {
        clearConnectTimer();
        clearRequestTimer();
        if (!clientGone && !res.destroyed) badGatewayResponse(res);
      });
      req.pipe(outgoing);
    }).catch(() => {
      if (!clientGone && !res.destroyed) deniedResponse(res);
    });
  });

  server.on('connect', (req, clientSocket, head) => {
    let target: { hostname: string; port: number };
    try {
      target = parseConnectAuthority(req.url ?? '');
    } catch {
      writeSocketStatus(clientSocket, 403, 'Forbidden');
      return;
    }

    let clientGone = clientSocket.destroyed;
    let pendingUpstream: Socket | null = null;
    const abortPendingConnect = (): void => {
      clientGone = true;
      pendingUpstream?.destroy();
      // Before the tunnel is established, peer EOF aborts the request. Close
      // the still-readable half of the socket too, so the browser cannot hang
      // waiting for a response to a cancelled CONNECT/upgrade.
      clientSocket.destroy();
    };
    const abortClientConnection = (): void => {
      clientGone = true;
      pendingUpstream?.destroy();
    };
    clientSocket.once('end', abortPendingConnect);
    clientSocket.once('close', abortClientConnection);
    clientSocket.once('error', abortClientConnection);

    void resolveEndpoint(target.hostname, target.port, policyOptions).then((endpoint) => {
      if (clientGone || clientSocket.destroyed) return;
      const upstream = connectSocket({
        host: endpoint.address,
        port: endpoint.port,
        family: endpoint.family,
        purpose: 'connect',
      });
      pendingUpstream = upstream;
      trackSocket(clientSocket);
      trackSocket(upstream);

      let settled = false;
      const connectTimer = setTimeout(() => {
        if (settled) return;
        settled = true;
        if (!clientGone && !clientSocket.destroyed) {
          writeSocketStatus(clientSocket, 502, 'Bad Gateway');
        }
        upstream.destroy();
      }, connectTimeoutMs);
      connectTimer.unref?.();

      const failBeforeConnect = () => {
        if (settled) return;
        settled = true;
        clearTimeout(connectTimer);
        if (!clientGone && !clientSocket.destroyed) {
          writeSocketStatus(clientSocket, 502, 'Bad Gateway');
        }
        upstream.destroy();
      };
      upstream.once('error', failBeforeConnect);
      upstream.once('close', failBeforeConnect);
      upstream.once('connect', () => {
        if (settled) {
          upstream.destroy();
          return;
        }
        // The pre-connect EOF handler is no longer needed. Once established,
        // pipe() must preserve TCP half-close semantics for the tunnel.
        clientSocket.off('end', abortPendingConnect);
        settled = true;
        clearTimeout(connectTimer);
        if (clientGone || clientSocket.destroyed) {
          upstream.destroy();
          return;
        }
        upstream.off('error', failBeforeConnect);
        upstream.on('error', () => clientSocket.destroy());
        clientSocket.write('HTTP/1.1 200 Connection Established\r\nProxy-Agent: open-bot\r\n\r\n');
        if (head.length > 0) upstream.write(head);
        clientSocket.pipe(upstream);
        upstream.pipe(clientSocket);
      });
    }).catch(() => {
      if (!clientGone && !clientSocket.destroyed) writeSocketStatus(clientSocket, 403, 'Forbidden');
    });
  });

  server.on('upgrade', (req, clientSocket, head) => {
    let url: URL;
    try {
      url = parseUpgradeTarget(req.url ?? '');
    } catch {
      writeSocketStatus(clientSocket, 403, 'Forbidden');
      return;
    }

    const port = url.port ? parsePort(url.port) : 80;
    let clientGone = clientSocket.destroyed;
    let pendingUpstream: Socket | null = null;
    const abortPendingConnect = (): void => {
      clientGone = true;
      pendingUpstream?.destroy();
      // Before the tunnel is established, peer EOF aborts the request. Close
      // the still-readable half of the socket too, so the browser cannot hang
      // waiting for a response to a cancelled CONNECT/upgrade.
      clientSocket.destroy();
    };
    const abortClientConnection = (): void => {
      clientGone = true;
      pendingUpstream?.destroy();
    };
    clientSocket.once('end', abortPendingConnect);
    clientSocket.once('close', abortClientConnection);
    clientSocket.once('error', abortClientConnection);

    void resolveEndpoint(url.hostname, port, policyOptions).then((endpoint) => {
      if (clientGone || clientSocket.destroyed) return;
      const upstream = connectSocket({
        host: endpoint.address,
        port,
        family: endpoint.family,
        purpose: 'websocket',
      });
      pendingUpstream = upstream;
      trackSocket(clientSocket);
      trackSocket(upstream);

      let settled = false;
      const connectTimer = setTimeout(() => {
        if (settled) return;
        settled = true;
        if (!clientGone && !clientSocket.destroyed) {
          writeSocketStatus(clientSocket, 502, 'Bad Gateway');
        }
        upstream.destroy();
      }, connectTimeoutMs);
      connectTimer.unref?.();

      const failBeforeConnect = () => {
        if (settled) return;
        settled = true;
        clearTimeout(connectTimer);
        if (!clientGone && !clientSocket.destroyed) {
          writeSocketStatus(clientSocket, 502, 'Bad Gateway');
        }
        upstream.destroy();
      };
      upstream.once('error', failBeforeConnect);
      upstream.once('close', failBeforeConnect);
      upstream.once('connect', () => {
        if (settled) {
          upstream.destroy();
          return;
        }
        // The pre-connect EOF handler is no longer needed. Once established,
        // pipe() must preserve TCP half-close semantics for the tunnel.
        clientSocket.off('end', abortPendingConnect);
        settled = true;
        clearTimeout(connectTimer);
        if (clientGone || clientSocket.destroyed) {
          upstream.destroy();
          return;
        }
        upstream.off('error', failBeforeConnect);
        upstream.on('error', () => clientSocket.destroy());

        const headerLines: string[] = ['Host: ' + url.host];
        for (let index = 0; index < req.rawHeaders.length; index += 2) {
          const name = req.rawHeaders[index];
          const value = req.rawHeaders[index + 1];
          const lower = name.toLowerCase();
          if (lower === 'host' || lower === 'proxy-authorization' || lower === 'proxy-connection') {
            continue;
          }
          headerLines.push(name + ': ' + value);
        }
        upstream.write(
          req.method + ' ' + (url.pathname + url.search) + ' HTTP/' + req.httpVersion + '\r\n' +
          headerLines.join('\r\n') + '\r\n\r\n',
        );
        if (head.length > 0) upstream.write(head);
        clientSocket.pipe(upstream);
        upstream.pipe(clientSocket);
      });
    }).catch(() => {
      if (!clientGone && !clientSocket.destroyed) writeSocketStatus(clientSocket, 403, 'Forbidden');
    });
  });

  server.on('connection', trackSocket);
  server.on('clientError', (error, socket) => {
    options.onClientErrorForTests?.(error);
    writeSocketStatus(socket, 400, 'Bad Request');
  });

  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error) => {
      server.off('listening', onListening);
      reject(error);
    };
    const onListening = () => {
      server.off('error', onError);
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(0, '127.0.0.1');
  });

  const address = server.address() as AddressInfo | null;
  if (!address || typeof address === 'string') {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    throw new Error('Could not bind the browser egress proxy to loopback.');
  }

  let closing: Promise<void> | null = null;
  return {
    server: 'http://127.0.0.1:' + address.port,
    close(): Promise<void> {
      if (!closing) {
        closing = new Promise<void>((resolve, reject) => {
          server.close((error) => error ? reject(error) : resolve());
          for (const socket of sockets) socket.destroy();
        });
      }
      return closing;
    },
  };
}
