import test from 'node:test';
import assert from 'node:assert/strict';
import * as http from 'node:http';
import * as net from 'node:net';
import * as https from 'node:https';
import { createHash } from 'node:crypto';

import { chromium } from 'playwright';
import { disablePageWebRtc, startBrowserEgressProxy } from '../../packages/tools/dist/browserNetworkProxy.js';

const TUNNEL_CERT = "-----BEGIN CERTIFICATE-----\nMIIDJTCCAg2gAwIBAgIUa8QmRqdEgHAUclX+605pqoKtS88wDQYJKoZIhvcNAQEL\nBQAwFjEUMBIGA1UEAwwLdHVubmVsLnRlc3QwHhcNMjYxMjA5MDk0NjQzWhcNMzYx\nMjA2MDk0NjQzWjAWMRQwEgYDVQQDDAt0dW5uZWwudGVzdDCCASIwDQYJKoZIhvcN\nAQEBBQADggEPADCCAQoCggEBAL3V5VytVkny3iLTQjGGrBF5Ff/Y29QOKGRPNngH\nHL4pw/+sHqrK0cFQmN73Dx2gqhFS0pWZ1BPn6XhKc7Z83ixbY1AdrkmTp5TLbv72\nwGy5kvK/Ps/l8IU2MzsJAP4UIwBoMBzKFS+vULaH1oy6oItCHOg3CjfLUY6gzK7H\nU7NrGvNsY5TBmRDUCBkFkJA1uXHxNDtqD7TOqRrX7YWQxDHuZMwVj6vgBiWpfXjb\nh4gF6cyM2qMDo8c+MKRB0xsDSWM+FztPVsKm3Cqi3T9Uuj4D5muHv/bAXx0Aobn5\ndp6Yz3tzTvlcjaNCp+roOp7ZDNioJIxkzlHH0LyJ9t7c24sCAwEAAaNrMGkwHQYD\nVR0OBBYEFO9Ybp42fOMqHwvLiuS4myI9a+WFMB8GA1UdIwQYMBaAFO9Ybp42fOMq\nHwvLiuS4myI9a+WFMA8GA1UdEwEB/wQFMAMBAf8wFgYDVR0RBA8wDYILdHVubmVs\nLnRlc3QwDQYJKoZIhvcNAQELBQADggEBABHc0W3Kxyfg9PVVLcJTrF8SOKcomeT4\nP/BQjNAdoEE88iHZMU4vQq0CRKnA2PbIr6X0VrEQWq54PAPBOdnu2NbBLTy77Fy4\nZ7PYIal98Y/3y9Pn870NQUdkgE3KZUq3gpm+d1fozyqjHVk+O+MBO5j1fbctZZzg\nxhev/7VNMFiUgb7GDaH4BcIXA2dCLQQ6pP1NPPsOZAGbq8JKWk6L7vb6BiTXsUYW\nWC0/OBv+jSPnJZlLfkX6yd89zF9YVpoZ721rKXQE2eboIt18YjMp5xloYHGVaq10\n8gzn9Oh43U+vwoCEwYYj/9Vl4GERnv6K3YVB94IObcjq5huM00/Cl4E=\n-----END CERTIFICATE-----";
const TUNNEL_KEY = "-----BEGIN PRIVATE KEY-----\nMIIEvAIBADANBgkqhkiG9w0BAQEFAASCBKYwggSiAgEAAoIBAQC91eVcrVZJ8t4i\n00IxhqwReRX/2NvUDihkTzZ4Bxy+KcP/rB6qytHBUJje9w8doKoRUtKVmdQT5+l4\nSnO2fN4sW2NQHa5Jk6eUy27+9sBsuZLyvz7P5fCFNjM7CQD+FCMAaDAcyhUvr1C2\nh9aMuqCLQhzoNwo3y1GOoMyux1OzaxrzbGOUwZkQ1AgZBZCQNblx8TQ7ag+0zqka\n1+2FkMQx7mTMFY+r4AYlqX1424eIBenMjNqjA6PHPjCkQdMbA0ljPhc7T1bCptwq\not0/VLo+A+Zrh7/2wF8dAKG5+XaemM97c075XI2jQqfq6Dqe2QzYqCSMZM5Rx9C8\nifbe3NuLAgMBAAECggEAR6gPtdXwNmWol/iqictN9CKCvVp8UCUv9f04kEIPBXD6\nfO3ZfZqlZpUnvzH+0K4uw+9BchroxMLLjA5+cynbK18rs7gga8GChlXsBe3aYLAD\n2gF6kjs3ePEmkWgqqb2sIKEzWAqnyKIik2PfBqwDoc1I4Ba2kqz6kh38ZRT0cUqb\ntYPx2sXmselQN5AQE0ijvGbMQjISKXSzTrfB2wqwrU8qPU2zmthw/TJ1MClVvjVE\ns1qpoc3JKdP9FmQkBgWOX3BSJrp+xEdbcMuWW1Tq4+hwn/ZgYJzSccx1ICv0nn6F\nAgGB6je9lyxQGMxeV6LPm0fdngYXqtQb6jqmgLb94QKBgQDtZifA5NFxJwXGS7xb\nEhOUCYzBTP8k/57SALy/CWpv2lP6xZ5G2zaht8xtXyRtYRG4PoHtvwg8GiXLKrb5\nluyR7CrOnRiN3i0aVqOieaUsqizMdHSz6oZtRWP7Szk+PSxLvleV9+3Ga8tWZ28P\nzlq8NMzPd5Tha6mcabjJ4Bt5IwKBgQDMtbFXl2owu2yBFX6cV6aDUc547FLnm63q\n+h5SUt/cAqorTwz0fYBE7qU3+hsMagWnANrgrK+aWJ6LU1K8b2VsQ1Ntd+W4Xkva\ntEdYq3MYV3lr9kxab/kXIbKO/0luudmXqhUfBgKji+PHGhRxvh+Sib4j8q+e50eB\n+YultL+eeQKBgErd+JOAlfyVTeDnaZNe9AWvrVAYtC463x9jVCL7GTIFLI7dW7kE\n0QnXKQUlCBvmjOwJ6nfL0xEBPgIAiovT6O9sB2P5bxDujFLOF/TZYBnh4RbpcxR6\nVcKIK6vIYVkbeai5cm29LqNww0OQgxn8/eh0zlJvZ+hfR7IoNTqVDpT5AoGACC1x\n6ifYTB4QlY+AQUqXEkPgVaBLJ4lmhy56q5s36hgJKDW+NL4Ws6o822GYVwSdOTCl\njbgYQ7gqjTJE6dYhXRPLb2IMwTKzIQd2miovLNfBt/hc0HgMoUntUh0Ml+nAsXhP\n469fx5y8+qUmD+0iYb4y5Ei7j0N57c1EMNhplzECgYA2f8wXyqGLZxyjO85hFU/0\nv9h9/uC8Mmo8rdTJiUrldZMf/OyxAV0QAOB2Gj9AbREu/yD74Wli51UFtY9qKJtO\nF4nVotCGkJVCQRZ98cigOGKvgzmaMSV+UjdV5m5BTtKyX/IVRN+gB5S7X2jSLDPL\nWz+m19/yjYGbAhetu80Eyg==\n-----END PRIVATE KEY-----";

function acceptWebSocket(socket, req, message) {
  const key = String(req.headers['sec-websocket-key'] ?? '');
  assert.ok(key, 'WebSocket handshake must include Sec-WebSocket-Key');
  const accept = createHash('sha1')
    .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
    .digest('base64');
  const payload = Buffer.from(message, 'utf8');
  const frame = Buffer.concat([Buffer.from([0x81, payload.length]), payload]);
  const headers = Buffer.from(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\n' +
    'Connection: Upgrade\r\n' +
    'Sec-WebSocket-Accept: ' + accept + '\r\n\r\n',
    'ascii',
  );
  socket.end(Buffer.concat([headers, frame]));
}

async function listen(server, host = '127.0.0.1') {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, host, resolve);
  });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  return address.port;
}

async function closeServer(server) {
  if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
  if (server.listening) await new Promise((resolve) => server.close(resolve));
}

test('real Chromium sends a public-to-loopback redirect through the proxy and private endpoint sees zero requests', async (t) => {
  let privateHits = 0;
  const privateServer = http.createServer((_req, res) => {
    privateHits += 1;
    res.end('private metadata must not be returned');
  });
  const privatePort = await listen(privateServer);

  let validatedConnectAttempts = 0;
  let validatedWebSocketUpstreamAttempts = 0;
  const connectAttemptDetails = [];
  let tunnelConnections = 0;
  let tunnelRequests = 0;
  let publicWebSocketHits = 0;
  let privateWebSocketHits = 0;
  let secureWebSocketUpgrades = 0;
  // A real TLS endpoint prevents Chromium from retrying a deliberately broken
  // echo tunnel. Count completed TLS handshakes, not raw TCP accept attempts.
  const tunnelTarget = https.createServer({ key: TUNNEL_KEY, cert: TUNNEL_CERT }, (req, res) => {
    tunnelRequests += 1;
    if (req.url === '/redirect-private-https') {
      res.writeHead(302, {
        location: 'https://127.0.0.1:' + privatePort + '/metadata',
        connection: 'close',
      });
      res.end('redirecting to a private HTTPS destination');
      return;
    }
    res.writeHead(200, { 'content-length': '2', connection: 'close' });
    res.end('ok');
  });
  tunnelTarget.on('secureConnection', () => {
    tunnelConnections += 1;
  });
  tunnelTarget.on('upgrade', (req, socket) => {
    assert.equal(req.url, '/ws', 'WSS fixture receives the expected upgrade path');
    secureWebSocketUpgrades += 1;
    acceptWebSocket(socket, req, 'secure-ws-ok');
  });
  const tunnelPort = await listen(tunnelTarget);
  const privateV6Server = http.createServer((_req, res) => {
    privateHits += 1;
    res.end('private IPv6 endpoint must not be reached');
  });
  const privateV6Port = await listen(privateV6Server, '::1');

  const privateWebSocketServer = http.createServer();
  privateWebSocketServer.on('upgrade', (req, socket) => {
    privateWebSocketHits += 1;
    acceptWebSocket(socket, req, 'private-ws-must-not-be-reached');
  });
  const privateWebSocketPort = await listen(privateWebSocketServer);

  let publicHits = 0;
  let redirectLoopHits = 0;
  let dnsRebindLookups = 0;
  let dnsRebindPrivateHits = 0;
  const publicServer = http.createServer((req, res) => {
    publicHits += 1;
    if (req.url === '/dns-rebind-start') {
      res.writeHead(302, {
        location: 'http://rebind.test:' + publicPort + '/dns-rebind-private',
        connection: 'close',
      });
      res.end('redirecting to the same hostname after its DNS answer changes');
      return;
    }
    if (req.url === '/dns-rebind-private') {
      dnsRebindPrivateHits += 1;
      res.end('must not receive a request after the resolver changes to loopback');
      return;
    }
    if (req.url === '/redirect-loop-a') {
      redirectLoopHits += 1;
      res.writeHead(302, {
        location: '/redirect-loop-b',
        'cache-control': 'no-store',
        connection: 'close',
      });
      res.end('redirect loop A');
      return;
    }
    if (req.url === '/redirect-loop-b') {
      redirectLoopHits += 1;
      res.writeHead(302, {
        location: '/redirect-loop-a',
        'cache-control': 'no-store',
        connection: 'close',
      });
      res.end('redirect loop B');
      return;
    }
    if (req.url === '/subresource-page') {
      res.writeHead(200, { 'content-type': 'text/html', connection: 'close' });
      res.end('<!doctype html><img src="http://public.test:' + publicPort + '/subresource-redirect">');
      return;
    }
    if (req.url === '/redirect-chain-start') {
      res.writeHead(302, { location: '/redirect-chain-private', connection: 'close' });
      res.end('relative redirect hop');
      return;
    }
    if (req.url === '/redirect-chain-private') {
      res.writeHead(302, {
        location: 'http://127.0.0.1:' + privatePort + '/metadata-chain',
        connection: 'close',
      });
      res.end('redirecting to a private target after a relative hop');
      return;
    }
    res.writeHead(302, {
      location: 'http://127.0.0.1:' + privatePort + '/metadata',
      connection: 'close',
    });
    res.end('redirecting');
  });
  const publicPort = await listen(publicServer);
  publicServer.on('upgrade', (req, socket) => {
    assert.equal(req.url, '/ws', 'public WebSocket fixture receives the expected path');
    publicWebSocketHits += 1;
    acceptWebSocket(socket, req, 'public-ws-ok');
  });

  let browser;
  let proxy;
  t.after(async () => {
    if (browser) await browser.close().catch(() => undefined);
    if (proxy) await proxy.close().catch(() => undefined);
    await closeServer(publicServer);
    await closeServer(privateServer);
    await closeServer(privateV6Server);
    await closeServer(privateWebSocketServer);
    await closeServer(tunnelTarget);
  });

  const resolvedHosts = [];
  proxy = await startBrowserEgressProxy({
    lookupFn: async (hostname) => {
      resolvedHosts.push(hostname);
      if (hostname === 'rebind.test') {
        dnsRebindLookups += 1;
        return [{ address: dnsRebindLookups === 1 ? '93.184.216.34' : '127.0.0.1' }];
      }
      assert.ok(hostname === 'public.test' || hostname === 'tunnel.test', 'unexpected Chromium proxy DNS target: ' + hostname);
      return [{ address: '93.184.216.34' }];
    },
    requestFn: (options) => http.request({ ...options, hostname: '127.0.0.1' }),
    connectFn: ({ host, port, family, purpose }) => {
      if (purpose === 'connect') {
        validatedConnectAttempts += 1;
        const detail = { host, port, family, connected: false, closed: false, hadError: false };
        connectAttemptDetails.push(detail);
        assert.equal(host, '93.184.216.34', 'Chromium upstream connections must use the validated address');
        assert.equal(family, 4);
        // Test-only connector: route the validated public address to the local HTTP/TLS/WS fixtures on their assigned ports.
        const socket = net.connect({ host: '127.0.0.1', port });
        socket.once('connect', () => { detail.connected = true; });
        socket.once('close', (hadError) => {
          detail.closed = true;
          detail.hadError = hadError;
        });
        return socket;
      }
      validatedWebSocketUpstreamAttempts += 1;
      assert.equal(host, '93.184.216.34', 'Chromium upstream connections must use the validated address');
      assert.equal(family, 4);
      // Test-only connector: route the validated public address to the local HTTP/TLS/WS fixtures on their assigned ports.
      return net.connect({ host: '127.0.0.1', port });
    },
  });

  browser = await chromium.launch({
    headless: true,
    args: [
      '--disable-quic',
      '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
    ],
  });

  // Exercise the same explicit per-context proxy setting used by production.
  // The browser proxy remains loopback-only and the implicit bypass is removed
  // only for this isolated context.
  assert.match(proxy.server, /^http:\/\/127\.0\.0\.1:\d+$/);
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    proxy: { server: proxy.server, bypass: '<-loopback>' },
  });
  const unguardedPage = await context.newPage();
  assert.equal(await unguardedPage.evaluate(() => typeof window.RTCPeerConnection), 'function', 'native WebRTC is available before the guard');
  await unguardedPage.close();

  const page = await context.newPage();
  await disablePageWebRtc(page);
  await page.route('**/favicon.ico', (route) => route.fulfill({ status: 204, body: '' }));
  const response = await page.goto('http://public.test:' + publicPort + '/redirect', {
    waitUntil: 'domcontentloaded',
    timeout: 15_000,
  });

  assert.ok(response, 'navigation must return the proxy response');
  assert.equal(response.status(), 403, 'proxy must reject the redirect destination');
  assert.equal(publicHits, 1, 'only the controlled public endpoint may receive a request');
  assert.equal(privateHits, 0, 'loopback/private endpoint must receive zero requests');
  assert.deepEqual(resolvedHosts, ['public.test'], 'Chromium must not resolve or open the private redirect target');

  // Subresource redirects must pass through the same pre-request proxy guard.
  const subresourcePage = await page.goto('http://public.test:' + publicPort + '/subresource-page', {
    waitUntil: 'domcontentloaded',
    timeout: 5_000,
  });
  assert.equal(subresourcePage?.status(), 200, 'public page containing the image must load');
  const imageResult = await page.evaluate(() => new Promise((resolve) => {
    const image = document.querySelector('img');
    if (!image) return resolve('missing');
    if (image.complete) return resolve(image.naturalWidth > 0 ? 'loaded' : 'failed');
    image.addEventListener('load', () => resolve('loaded'), { once: true });
    image.addEventListener('error', () => resolve('failed'), { once: true });
  }));
  assert.equal(imageResult, 'failed', 'private-target subresource redirect must be blocked by the proxy');
  assert.equal(privateHits, 0, 'both top-level and subresource private redirects must receive zero requests');
  assert.equal(publicHits, 3, 'only the top-level entry, subresource page and redirecting image may reach the public fixture');
  assert.deepEqual(resolvedHosts, ['public.test', 'public.test', 'public.test'], 'all public browser requests are resolved by the proxy');

  // Exercise a two-hop redirect chain: the first Location is relative and
  // points to another public URL; the second redirects to a private loopback
  // address. Every hop must traverse the proxy independently.
  const redirectChainResponse = await page.goto('http://public.test:' + publicPort + '/redirect-chain-start', {
    waitUntil: 'domcontentloaded',
    timeout: 5_000,
  });
  assert.ok(redirectChainResponse, 'multi-hop navigation must return the proxy denial response');
  assert.equal(redirectChainResponse.status(), 403, 'the final private redirect hop must be denied');
  assert.equal(publicHits, 5, 'both public hops in the redirect chain must reach the public fixture exactly once');
  assert.equal(privateHits, 0, 'the private endpoint after the relative redirect hop must receive zero requests');
  assert.deepEqual(
    resolvedHosts,
    ['public.test', 'public.test', 'public.test', 'public.test', 'public.test'],
    'the proxy must revalidate each public hop without resolving the private IP literal',
  );

  // The old blanket MAP * ~NOTFOUND host-resolver rule also rewrote HTTPS
  // proxy CONNECT endpoint names, preventing tunnel.test from reaching the
  // proxy at all. Chromium must send CONNECT so the proxy can resolve, vet,
  // and pin the destination itself. The local TLS fixture completes a real
  // handshake so browser retry behavior cannot inflate the tunnel count.
  const tunnelResponse = await page.goto('https://tunnel.test:' + tunnelPort + '/', {
    waitUntil: 'domcontentloaded',
    timeout: 5_000,
  });
  assert.ok(resolvedHosts.includes('tunnel.test'), 'Chromium must send tunnel.test to the mandatory proxy for DNS validation');
  assert.equal(tunnelResponse?.status(), 200, 'the TLS tunnel must complete a valid HTTP exchange');
  assert.ok(
    validatedConnectAttempts >= 1,
    'HTTPS navigation must create at least one validated proxy CONNECT attempt; ' +
      'upstream sockets=' + JSON.stringify(connectAttemptDetails) +
      ', completed TLS handshakes=' + tunnelConnections +
      ', HTTP requests=' + tunnelRequests,
  );
  assert.ok(
    connectAttemptDetails.every((attempt) =>
      attempt.host === '93.184.216.34' &&
      attempt.family === 4
    ),
    'every speculative/retry TCP socket must still use the validated public IP and remain pinned',
  );
  assert.equal(
    resolvedHosts.filter((hostname) => hostname === 'tunnel.test').length,
    validatedConnectAttempts,
    'each CONNECT upstream attempt must have its own proxy-side DNS validation',
  );
  assert.equal(tunnelConnections, 1, 'one successful HTTPS navigation must complete exactly one TLS handshake');
  assert.equal(tunnelRequests, 1, 'the established CONNECT tunnel must carry exactly one HTTP request');
  const connectAttemptsBeforePrivateRedirect = validatedConnectAttempts;

  // A TLS-protected public origin may itself redirect to an HTTPS private
  // destination. Chromium must issue a second CONNECT, which the proxy rejects
  // before creating an upstream socket or reaching the private listener.
  await assert.rejects(
    () => page.goto('https://tunnel.test:' + tunnelPort + '/redirect-private-https', {
      waitUntil: 'domcontentloaded',
      timeout: 5_000,
    }),
    /ERR_TUNNEL_CONNECTION_FAILED/,
    'an HTTPS redirect to a private IP must fail at the proxy CONNECT gate',
  );
  assert.equal(tunnelRequests, 2, 'the public HTTPS redirect response is reached once');
  assert.equal(tunnelConnections, 2, 'the public redirect response uses one successful TLS handshake');
  assert.ok(
    validatedConnectAttempts > connectAttemptsBeforePrivateRedirect,
    'the public HTTPS redirect must create another proxy-validated CONNECT attempt',
  );
  assert.ok(
    connectAttemptDetails.every((attempt) =>
      attempt.host === '93.184.216.34' &&
      attempt.family === 4
    ),
    'all CONNECT retries/speculative sockets remain pinned to the validated public IP',
  );
  assert.equal(
    resolvedHosts.filter((hostname) => hostname === 'tunnel.test').length,
    validatedConnectAttempts,
    'each CONNECT attempt, including Chromium preconnects/retries, must be resolved and validated by the proxy',
  );
  assert.deepEqual(
    resolvedHosts.filter((hostname) => hostname !== 'tunnel.test'),
    ['public.test', 'public.test', 'public.test', 'public.test', 'public.test'],
    'only the expected public HTTP fixtures are resolved outside the HTTPS tunnel host',
  );
  assert.equal(privateHits, 0, 'HTTPS redirect target must receive zero requests');

  // A blocked HTTPS redirect can leave Chromium's original browsing
  // context without a usable execution context even after page.goto rejects.
  // Isolate the remaining WebSocket/WebRTC probes in a new context that uses
  // the same mandatory proxy and the same test-only TLS fixture policy.
  const websocketContext = await browser.newContext({
    ignoreHTTPSErrors: true,
    proxy: { server: proxy.server, bypass: '<-loopback>' },
  });
  const websocketPage = await websocketContext.newPage();
  await disablePageWebRtc(websocketPage);
  await websocketPage.goto('about:blank', { waitUntil: 'load' });

  // Real Chromium WebSocket traffic must use the same egress proxy. First
  // prove a public ws:// handshake/message succeeds through a validated
  // numeric address; then prove a direct loopback ws:// target is rejected
  // before the private WebSocket listener receives any upgrade.
  const connectAttemptsBeforePublicWs = validatedConnectAttempts;
  const websocketUpstreamAttemptsBeforePublicWs = validatedWebSocketUpstreamAttempts;
  const publicWsResult = await websocketPage.evaluate((url) => new Promise((resolve) => {
    const socket = new WebSocket(url);
    const timer = setTimeout(() => resolve('timeout'), 5_000);
    socket.addEventListener('message', (event) => {
      clearTimeout(timer);
      resolve(String(event.data));
    }, { once: true });
    socket.addEventListener('error', () => {
      clearTimeout(timer);
      resolve('error');
    }, { once: true });
  }), 'ws://public.test:' + publicPort + '/ws');
  assert.equal(publicWsResult, 'public-ws-ok', 'public WebSocket must complete its proxied handshake and message');
  assert.equal(publicWebSocketHits, 1, 'the public WebSocket endpoint must receive exactly one upgrade');

  // Chromium may carry ws:// over HTTP CONNECT (the normal HTTP-proxy path
  // for non-default ports) or use an explicit proxy WebSocket upgrade. Both
  // are valid only when the proxy validated and pinned the public endpoint.
  const publicWsConnectAttempts = connectAttemptDetails
    .slice(connectAttemptsBeforePublicWs)
    .filter((attempt) => attempt.port === publicPort);
  const publicWsUpgradeAttempts = validatedWebSocketUpstreamAttempts - websocketUpstreamAttemptsBeforePublicWs;
  assert.ok(
    publicWsConnectAttempts.length > 0 || publicWsUpgradeAttempts > 0,
    'public ws:// traffic must create a proxy-validated CONNECT or WebSocket upstream; CONNECT=' +
      JSON.stringify(publicWsConnectAttempts) + ', upgradeCount=' + publicWsUpgradeAttempts,
  );
  assert.ok(
    publicWsConnectAttempts.every((attempt) => attempt.host === '93.184.216.34' && attempt.family === 4),
    'every Chromium WebSocket CONNECT must remain pinned to the validated public address',
  );
  const connectAttemptsAfterPublicWs = validatedConnectAttempts;
  const websocketUpstreamAttemptsAfterPublicWs = validatedWebSocketUpstreamAttempts;

  const privateWsResult = await websocketPage.evaluate((url) => new Promise((resolve) => {
    const socket = new WebSocket(url);
    const timer = setTimeout(() => resolve('timeout'), 5_000);
    socket.addEventListener('open', () => {
      clearTimeout(timer);
      resolve('open');
    }, { once: true });
    socket.addEventListener('error', () => {
      clearTimeout(timer);
      resolve('error');
    }, { once: true });
  }), 'ws://127.0.0.1:' + privateWebSocketPort + '/private');
  assert.equal(privateWsResult, 'error', 'private WebSocket destination must fail at the proxy');
  assert.equal(privateWebSocketHits, 0, 'loopback WebSocket listener must receive zero upgrade attempts');
  assert.equal(validatedConnectAttempts, connectAttemptsAfterPublicWs, 'a rejected private WebSocket must not create a proxy CONNECT');
  assert.equal(validatedWebSocketUpstreamAttempts, websocketUpstreamAttemptsAfterPublicWs, 'a rejected private WebSocket must not create an upstream upgrade socket');

  // WSS is a separate HTTPS CONNECT path followed by a WebSocket upgrade
  // inside TLS. Keep the ordinary HTTPS CONNECT assertions above unchanged.
  const connectAttemptsBeforeWss = validatedConnectAttempts;
  const websocketUpstreamAttemptsBeforeWss = validatedWebSocketUpstreamAttempts;
  const secureWsResult = await websocketPage.evaluate((url) => new Promise((resolve) => {
    const socket = new WebSocket(url);
    const timer = setTimeout(() => resolve('timeout'), 5_000);
    socket.addEventListener('message', (event) => {
      clearTimeout(timer);
      resolve(String(event.data));
    }, { once: true });
    socket.addEventListener('error', () => {
      clearTimeout(timer);
      resolve('error');
    }, { once: true });
  }), 'wss://tunnel.test:' + tunnelPort + '/ws');
  assert.equal(secureWsResult, 'secure-ws-ok', 'WSS must complete CONNECT, TLS and WebSocket handshake');
  assert.equal(secureWebSocketUpgrades, 1, 'the secure WebSocket TLS fixture must receive exactly one upgrade');
  const wssConnectAttempts = connectAttemptDetails.slice(connectAttemptsBeforeWss);
  assert.ok(
    wssConnectAttempts.some((attempt) => attempt.port === tunnelPort),
    'WSS must create a proxy-validated CONNECT to the TLS fixture; attempts=' + JSON.stringify(wssConnectAttempts),
  );
  assert.ok(
    wssConnectAttempts.every((attempt) => attempt.host === '93.184.216.34' && attempt.family === 4),
    'every WSS CONNECT must remain pinned to the validated public address',
  );
  assert.equal(
    validatedWebSocketUpstreamAttempts,
    websocketUpstreamAttemptsBeforeWss,
    'WSS upgrades occur inside TLS CONNECT and must not create a plain ws:// upstream socket',
  );
  assert.equal(tunnelConnections, 3, 'the HTTPS request, blocked-redirect source and WSS handshake must complete exactly three public TLS sessions');
  assert.equal(tunnelRequests, 2, 'the WSS handshake must not be confused with the two public HTTPS requests');

  // The primary context above intentionally ignores this self-signed fixture
  // certificate so the CONNECT/WSS routing assertions can reach the TLS
  // application layer. Use a second default-strict context to prove Chromium
  // still rejects an untrusted certificate; production launchers do not set
  // ignoreHTTPSErrors.
  const strictContext = await browser.newContext({
    proxy: { server: proxy.server, bypass: '<-loopback>' },
  });
  try {
    const strictPage = await strictContext.newPage();
    const connectsBeforeStrictTls = validatedConnectAttempts;
    await assert.rejects(
      () => strictPage.goto('https://tunnel.test:' + tunnelPort + '/', {
        waitUntil: 'domcontentloaded',
        timeout: 5_000,
      }),
      /ERR_CERT_AUTHORITY_INVALID/,
      'default Chromium TLS validation must reject the self-signed tunnel fixture certificate',
    );
    assert.equal(
      validatedConnectAttempts,
      connectsBeforeStrictTls + 1,
      'strict TLS validation must still traverse exactly one proxy CONNECT before rejecting the certificate',
    );
  } finally {
    await strictContext.close();
  }

  assert.deepEqual(
    await websocketPage.evaluate(() => {
      const names = ['RTCPeerConnection', 'webkitRTCPeerConnection'];
      return names.map((name) => {
        let target = Object.getPrototypeOf(window);
        while (target && target !== Object.prototype) {
          const descriptor = Object.getOwnPropertyDescriptor(target, name);
          if (descriptor && 'value' in descriptor && typeof descriptor.value !== 'undefined') return 'prototype-exposed';
          target = Object.getPrototypeOf(target);
        }
        return typeof window[name];
      });
    }),
    ['undefined', 'undefined'],
    'WebRTC peer-connection APIs are disabled on the global and prototype chain',
  );
  await websocketPage.evaluate(() => new Promise((resolve) => {
    const frame = document.createElement('iframe');
    frame.srcdoc = '<!doctype html><p>guarded child frame</p>';
    frame.addEventListener('load', () => resolve(true), { once: true });
    document.body.append(frame);
  }));
  const childFrame = websocketPage.frames().find((frame) => frame !== websocketPage.mainFrame());
  assert.ok(childFrame, 'child frame loaded');
  assert.deepEqual(
    await childFrame.evaluate(() => {
      const names = ['RTCPeerConnection', 'webkitRTCPeerConnection'];
      return names.map((name) => {
        let target = Object.getPrototypeOf(window);
        while (target && target !== Object.prototype) {
          const descriptor = Object.getOwnPropertyDescriptor(target, name);
          if (descriptor && 'value' in descriptor && typeof descriptor.value !== 'undefined') return 'prototype-exposed';
          target = Object.getPrototypeOf(target);
        }
        return typeof window[name];
      });
    }),
    ['undefined', 'undefined'],
    'WebRTC peer-connection APIs are disabled in child-frame global and prototype chains',
  );

  for (const target of [
    'http://127.0.0.1:' + privatePort + '/direct-ipv4',
    'http://localhost:' + privatePort + '/localhost',
    'http://[::1]:' + privateV6Port + '/direct-ipv6',
  ]) {
    const blocked = await websocketPage.goto(target, { waitUntil: 'domcontentloaded', timeout: 15_000 });
    assert.ok(blocked, 'Chromium must receive a proxy response for ' + target);
    assert.equal(blocked.status(), 403, 'proxy must reject direct loopback navigation: ' + target);
  }

  assert.equal(privateHits, 0, 'IPv4, IPv6 and localhost endpoints must receive zero requests');

  // Real Chromium DNS-rebinding case: the same hostname first resolves to a
  // controlled public address, then to loopback on the redirect hop. The
  // proxy must resolve again and reject before the second upstream is opened.
  const rebindResponse = await page.goto('http://rebind.test:' + publicPort + '/dns-rebind-start', {
    waitUntil: 'domcontentloaded',
    timeout: 5_000,
  });
  assert.ok(rebindResponse, 'DNS-rebinding navigation must return the proxy denial response');
  assert.equal(rebindResponse.status(), 403, 'the changed private DNS answer must be blocked before the redirect request');
  assert.equal(dnsRebindLookups, 2, 'the same hostname must be resolved independently for both redirect hops');
  assert.deepEqual(resolvedHosts.slice(-2), ['rebind.test', 'rebind.test']);
  assert.equal(dnsRebindPrivateHits, 0, 'the redirected loopback endpoint must receive zero requests');
  assert.equal(privateHits, 0, 'no private listener may receive a request during DNS rebinding');

  // Exercise a genuine redirect loop in real Chromium. Every served hop must
  // still traverse proxy-side DNS validation, and Chromium must terminate the
  // loop rather than leaving the navigation pending indefinitely.
  const loopLookupsBefore = resolvedHosts.length;
  const loopHitsBefore = redirectLoopHits;
  await assert.rejects(
    () => page.goto('http://public.test:' + publicPort + '/redirect-loop-a', {
      waitUntil: 'domcontentloaded',
      timeout: 15_000,
    }),
    /ERR_TOO_MANY_REDIRECTS/,
    'Chromium must terminate the controlled redirect loop',
  );
  const loopLookups = resolvedHosts.slice(loopLookupsBefore).filter((hostname) => hostname === 'public.test');
  const loopRequests = redirectLoopHits - loopHitsBefore;
  assert.ok(loopRequests >= 2, 'Chromium must follow multiple controlled loop hops');
  assert.ok(
    loopLookups.length >= loopRequests,
    'every redirect-loop request served by the fixture must have passed proxy DNS validation',
  );
  assert.equal(privateHits, 0, 'redirect-loop handling must not reach a private endpoint');
  assert.equal(dnsRebindPrivateHits, 0, 'the rejected DNS-rebinding redirect target must remain untouched');
});
