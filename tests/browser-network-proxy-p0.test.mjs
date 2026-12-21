import test from 'node:test';
import assert from 'node:assert/strict';
import * as http from 'node:http';
import * as net from 'node:net';

import { startBrowserEgressProxy } from '../packages/tools/dist/browserNetworkProxy.js';
import { assertPublicUrl } from '../packages/tools/dist/ssrf.js';

async function listen(server) {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  return address.port;
}

// TCP peers deliberately reset by disconnect/timeout fixtures report ECONNRESET.
// Keep that expected peer-side event handled without masking any other socket error.
function observeExpectedPeerReset(socket) {
  socket.on('error', (error) => {
    assert.equal(error?.code, 'ECONNRESET', 'controlled peer should only observe the expected TCP reset');
  });
}

async function closeServer(server) {
  if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
  if (server.listening) await new Promise((resolve) => server.close(resolve));
}

function waitForSocketClose(socket, timeoutMs = 1000) {
  if (!socket || socket.destroyed) return Promise.resolve(true);
  return new Promise((resolve) => {
    let settled = false;
    let timer;
    const finish = (closed) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.off('close', onClose);
      resolve(closed);
    };
    const onClose = () => finish(true);
    timer = setTimeout(() => finish(false), timeoutMs);
    socket.once('close', onClose);
  });
}

function proxiedRequest(proxyUrl, targetUrl, method = 'GET') {
  const proxy = new URL(proxyUrl);
  const target = new URL(targetUrl);
  return new Promise((resolve, reject) => {
    const request = http.request({
      hostname: proxy.hostname,
      port: Number(proxy.port),
      method,
      path: target.href,
      headers: { host: target.host, connection: 'close' },
    }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => resolve({
        status: response.statusCode,
        headers: response.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      }));
    });
    request.once('error', reject);
    request.end();
  });
}

function rawProxyRequest(proxyUrl, requestText, timeoutMs = 10_000) {
  const proxy = new URL(proxyUrl);
  return new Promise((resolve, reject) => {
    const socket = net.connect(Number(proxy.port), proxy.hostname);
    let received = Buffer.alloc(0);
    let settled = false;

    const cleanup = () => {
      clearTimeout(timer);
      socket.off('data', onData);
    };
    const fail = (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      socket.destroy();
      reject(error);
    };
    const onData = (chunk) => {
      received = Buffer.concat([received, chunk]);
      const end = received.indexOf('\r\n\r\n');
      if (end >= 0) {
        settled = true;
        cleanup();
        resolve({ socket, headers: received.subarray(0, end + 4).toString('latin1'), extra: received.subarray(end + 4) });
      }
    };
    const timer = setTimeout(() => {
      fail(new Error(`Timed out waiting for proxy response headers from ${proxy.host}.`));
    }, timeoutMs);

    socket.on('error', fail);
    socket.on('close', () => {
      fail(new Error(`Proxy connection closed before response headers from ${proxy.host}.`));
    });
    socket.once('connect', () => socket.write(requestText));
    socket.on('data', onData);
  });
}

test('raw proxy test helper rejects a stalled response instead of waiting forever', { timeout: 3000 }, async (t) => {
  const silentServer = net.createServer((socket) => {
    observeExpectedPeerReset(socket);
    socket.on('data', () => {});
  });
  const port = await listen(silentServer);
  t.after(() => closeServer(silentServer));

  await assert.rejects(
    rawProxyRequest(
      'http://127.0.0.1:' + port,
      'GET http://silent.test/ HTTP/1.1\r\nHost: silent.test\r\n\r\n',
      250,
    ),
    /Timed out waiting for proxy response headers/,
  );
});

test('browser SSRF proxy rejects malformed and unsupported operator NAT64 prefixes before binding', async () => {
  for (const nat64Prefix of ['not-an-ip/96', '2001:db8::/128', '2001:db8::']) {
    await assert.rejects(
      startBrowserEgressProxy({ nat64Prefixes: [nat64Prefix] }),
      /Invalid operator NAT64 prefix/,
      `reject malformed NAT64 prefix ${nat64Prefix}`,
    );
  }
});

test('browser SSRF proxy blocks public redirect to loopback before the private server sees a request', async (t) => {
  let privateHits = 0;
  const privateServer = http.createServer((_req, res) => {
    privateHits += 1;
    res.end('private');
  });
  const privatePort = await listen(privateServer);
  t.after(() => closeServer(privateServer));

  let publicHits = 0;
  const publicServer = http.createServer((req, res) => {
    publicHits += 1;
    if (req.url === '/loop') {
      res.writeHead(302, { location: '/loop' });
      res.end();
      return;
    }
    res.writeHead(302, { location: 'http://127.0.0.1:' + privatePort + '/metadata' });
    res.end();
  });
  const publicPort = await listen(publicServer);
  t.after(() => closeServer(publicServer));

  const outboundPinnedHosts = [];
  const proxy = await startBrowserEgressProxy({
    lookupFn: async (hostname) => {
      assert.equal(hostname, 'public.test');
      return [{ address: '93.184.216.34' }];
    },
    requestFn: (options) => {
      outboundPinnedHosts.push(options.hostname);
      assert.equal(options.hostname, '93.184.216.34', 'proxy must pass validated IP, not original hostname');
      return http.request({ ...options, hostname: '127.0.0.1' });
    },
  });
  t.after(() => proxy.close());

  const entry = await proxiedRequest(proxy.server, 'http://public.test:' + publicPort + '/redirect');
  assert.equal(entry.status, 302);
  const deniedHop = await proxiedRequest(proxy.server, entry.headers.location);
  assert.equal(deniedHop.status, 403);
  assert.equal(privateHits, 0, 'loopback endpoint must receive zero requests');
  assert.deepEqual(outboundPinnedHosts, ['93.184.216.34']);
  assert.equal(publicHits, 1);
});

test('browser SSRF proxy validates every subsequent redirect and does not follow proxy bypasses', async (t) => {
  let loopHits = 0;
  const server = http.createServer((_req, res) => {
    loopHits += 1;
    res.writeHead(302, { location: '/loop?count=' + loopHits });
    res.end();
  });
  const port = await listen(server);
  t.after(() => closeServer(server));

  let lookups = 0;
  const proxy = await startBrowserEgressProxy({
    lookupFn: async (hostname) => {
      assert.equal(hostname, 'public.test');
      lookups += 1;
      return [{ address: '93.184.216.34' }];
    },
    requestFn: (options) => http.request({ ...options, hostname: '127.0.0.1' }),
  });
  t.after(() => proxy.close());

  const first = await proxiedRequest(proxy.server, 'http://public.test:' + port + '/loop');
  assert.equal(first.status, 302);
  const second = await proxiedRequest(proxy.server, 'http://public.test:' + port + first.headers.location);
  assert.equal(second.status, 302);
  assert.equal(loopHits, 2);
  assert.equal(lookups, 2, 'each hop must independently pass through proxy DNS validation');
});

test('browser SSRF proxy blocks a changed DNS answer before the formerly public hostname reaches loopback', async (t) => {
  let dnsLookups = 0;
  let publicHits = 0;
  let privateHits = 0;
  const server = http.createServer((req, res) => {
    if (req.url === '/private-after-rebind') {
      privateHits += 1;
      res.end('must not be reached after DNS rebinding');
      return;
    }
    publicHits += 1;
    res.end('public response');
  });
  const port = await listen(server);
  t.after(() => closeServer(server));

  const outboundHosts = [];
  const proxy = await startBrowserEgressProxy({
    lookupFn: async (hostname) => {
      assert.equal(hostname, 'rebind.test');
      dnsLookups += 1;
      return [{ address: dnsLookups === 1 ? '93.184.216.34' : '127.0.0.1' }];
    },
    requestFn: (options) => {
      outboundHosts.push(options.hostname);
      return http.request({ ...options, hostname: '127.0.0.1' });
    },
  });
  t.after(() => proxy.close());

  const first = await proxiedRequest(proxy.server, 'http://rebind.test:' + port + '/public');
  assert.equal(first.status, 200, 'the initial public DNS answer may reach the controlled public fixture');

  const rebound = await proxiedRequest(proxy.server, 'http://rebind.test:' + port + '/private-after-rebind');
  assert.equal(rebound.status, 403, 'a later private DNS answer must be rejected before upstream creation');
  assert.equal(dnsLookups, 2, 'the same hostname must be resolved again for the later request');
  assert.deepEqual(outboundHosts, ['93.184.216.34'], 'only the validated public IP may reach the upstream connector');
  assert.equal(publicHits, 1);
  assert.equal(privateHits, 0, 'the loopback endpoint must receive zero requests after the answer changes');
});

test('browser SSRF proxy rejects mixed public/private DNS answers and DNS failures before connecting', async (t) => {
  let outboundCalls = 0;
  const proxy = await startBrowserEgressProxy({
    lookupFn: async (hostname) => {
      if (hostname === 'mixed.test') {
        return [{ address: '93.184.216.34' }, { address: '10.0.0.8' }];
      }
      if (hostname === 'broken.test') throw new Error('DNS unavailable');
      throw new Error('Unexpected hostname: ' + hostname);
    },
    requestFn: () => {
      outboundCalls += 1;
      throw new Error('Outbound request must not be created for a rejected DNS answer.');
    },
  });
  t.after(() => proxy.close());

  const mixed = await proxiedRequest(proxy.server, 'http://mixed.test/resource');
  const broken = await proxiedRequest(proxy.server, 'http://broken.test/resource');
  assert.equal(mixed.status, 403);
  assert.equal(broken.status, 403);
  assert.equal(outboundCalls, 0);
});

test('browser SSRF proxy denies private subresources, WebSocket upgrades, and HTTPS CONNECT before opening sockets', async (t) => {
  let tcpConnections = 0;
  const privateTcpServer = net.createServer((socket) => {
    tcpConnections += 1;
    socket.end('unexpected');
  });
  const privatePort = await listen(privateTcpServer);
  t.after(() => closeServer(privateTcpServer));

  const proxy = await startBrowserEgressProxy();
  t.after(() => proxy.close());

  const subresource = await proxiedRequest(proxy.server, 'http://127.0.0.1:' + privatePort + '/image.png');
  assert.equal(subresource.status, 403);

  const websocket = await rawProxyRequest(
    proxy.server,
    'GET ws://127.0.0.1:' + privatePort + '/socket HTTP/1.1\r\n' +
      'Host: 127.0.0.1:' + privatePort + '\r\n' +
      'Connection: Upgrade\r\nUpgrade: websocket\r\n\r\n',
  );
  assert.match(websocket.headers, /^HTTP\/1\.1 403 Forbidden/);
  websocket.socket.destroy();

  const connect = await rawProxyRequest(
    proxy.server,
    'CONNECT 127.0.0.1:' + privatePort + ' HTTP/1.1\r\n' +
      'Host: 127.0.0.1:' + privatePort + '\r\n\r\n',
  );
  assert.match(connect.headers, /^HTTP\/1\.1 403 Forbidden/);
  connect.socket.destroy();
  assert.equal(tcpConnections, 0, 'private endpoint must receive no TCP connection');
});

test('browser SSRF proxy keeps private LAN, link-local and metadata blocked even when localhost opt-in is enabled', async (t) => {
  let outboundCalls = 0;
  const proxy = await startBrowserEgressProxy({
    allowLocalUrls: true,
    lookupFn: async (hostname) => {
      if (hostname === 'lan.test') return [{ address: '10.0.0.8' }];
      if (hostname === 'loopback.test') return [{ address: '127.0.0.1' }];
      if (hostname === 'metadata.test' || hostname === 'localhost') return [{ address: '169.254.169.254' }];
      if (hostname === 'public.localhost' || hostname === 'public.localhost.') return [{ address: '93.184.216.34' }];
      throw new Error('Unexpected hostname: ' + hostname);
    },
    requestFn: () => {
      outboundCalls += 1;
      throw new Error('Private destinations must never reach the upstream transport.');
    },
  });
  t.after(() => proxy.close());
  for (const target of ['http://lan.test/resource', 'http://loopback.test/resource', 'http://metadata.test/latest/meta-data/', 'http://localhost/latest/meta-data/', 'http://public.localhost/resource', 'http://public.localhost./resource']) {
    const response = await proxiedRequest(proxy.server, target);
    assert.equal(response.status, 403, target);
  }
  assert.equal(outboundCalls, 0);
});

test('browser SSRF proxy applies configured network-specific NAT64 prefixes before opening an upstream connection', async (t) => {
  let outboundCalls = 0;
  const proxy = await startBrowserEgressProxy({
    nat64Prefixes: ['2001:4860:100::/96'],
    lookupFn: async (hostname) => {
      assert.equal(hostname, 'nat64.test');
      return [{ address: '2001:4860:100::a9fe:a9fe' }];
    },
    requestFn: () => {
      outboundCalls += 1;
      throw new Error('NAT64-embedded metadata destinations must not reach the upstream transport.');
    },
  });
  t.after(() => proxy.close());
  const response = await proxiedRequest(proxy.server, 'http://nat64.test/metadata');
  assert.equal(response.status, 403);
  assert.equal(outboundCalls, 0);
});

test('browser SSRF proxy preserves explicit localhost opt-in', async (t) => {
  const server = http.createServer((_req, res) => res.end('local development server'));
  const port = await listen(server);
  t.after(() => closeServer(server));

  const proxy = await startBrowserEgressProxy({ allowLocalUrls: true });
  t.after(() => proxy.close());

  const result = await proxiedRequest(proxy.server, 'http://127.0.0.1:' + port + '/');
  assert.equal(result.status, 200);
  assert.equal(result.body, 'local development server');
});

test('browser SSRF proxy pins the HTTPS CONNECT endpoint before opening the tunnel', async (t) => {
  let targetConnections = 0;
  const target = net.createServer((socket) => {
    observeExpectedPeerReset(socket);
    targetConnections += 1;
    socket.pipe(socket);
  });
  const targetPort = await listen(target);
  t.after(() => closeServer(target));

  const proxy = await startBrowserEgressProxy({
    lookupFn: async (hostname) => {
      assert.equal(hostname, 'tunnel.test');
      return [{ address: '93.184.216.34' }];
    },
    connectFn: ({ host, port, family }) => {
      assert.equal(host, '93.184.216.34', 'CONNECT must use the validated public address');
      assert.equal(family, 4);
      // Test seam only: connect the validated public endpoint to the local echo fixture.
      return net.connect({ host: '127.0.0.1', port });
    },
  });
  t.after(() => proxy.close());

  const tunnel = await rawProxyRequest(
    proxy.server,
    'CONNECT tunnel.test:' + targetPort + ' HTTP/1.1\r\n' +
      'Host: tunnel.test:' + targetPort + '\r\n\r\n',
  );
  assert.match(tunnel.headers, /^HTTP\/1\.1 200 Connection Established/);
  const echoedPromise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for tunneled bytes.')), 2_000);
    tunnel.socket.once('data', (chunk) => {
      clearTimeout(timer);
      resolve(chunk.toString('utf8'));
    });
  });
  tunnel.socket.write('tunnel-check');
  const echoed = await echoedPromise;
  assert.equal(echoed, 'tunnel-check');
  assert.equal(targetConnections, 1);
  tunnel.socket.destroy();
});


test('browser SSRF proxy loads operator NAT64 prefixes from environment by default', async () => {
  const original = process.env.OPEN_BOT_NAT64_PREFIXES;
  try {
    process.env.OPEN_BOT_NAT64_PREFIXES = '2001:4860:100::/96';
    let outboundCalls = 0;
    const proxy = await startBrowserEgressProxy({
      nat64Prefixes: [],
      lookupFn: async (hostname) => {
        assert.equal(hostname, 'nat64-env.test');
        return [{ address: '2001:4860:100::a9fe:a9fe' }];
      },
      requestFn: () => {
        outboundCalls += 1;
        throw new Error('NAT64-embedded metadata must not reach transport.');
      },
    });
    try {
      const response = await proxiedRequest(proxy.server, 'http://nat64-env.test/metadata');
      assert.equal(response.status, 403, 'explicit empty caller prefixes must not disable operator NAT64 policy');
      assert.equal(outboundCalls, 0);
    } finally {
      await proxy.close();
    }

    process.env.OPEN_BOT_NAT64_PREFIXES = 'malformed';
    await assert.rejects(startBrowserEgressProxy(), /Invalid OPEN_BOT_NAT64_PREFIXES/);
  } finally {
    if (original === undefined) delete process.env.OPEN_BOT_NAT64_PREFIXES;
    else process.env.OPEN_BOT_NAT64_PREFIXES = original;
  }
});


test('browser SSRF validation bounds DNS lookup before navigation can continue', async () => {
  await assert.rejects(
    assertPublicUrl('https://stalled-navigation.test/', {
      dnsTimeoutMs: 25,
      lookupFn: () => new Promise(() => {}),
    }),
    /DNS lookup "stalled-navigation.test" timed out after 25 ms/,
  );
});

test('browser proxy bounds DNS lookup and never opens a late upstream after timeout', async (t) => {
  let releaseLookup;
  const lookupGate = new Promise((resolve) => { releaseLookup = resolve; });
  let upstreamCalls = 0;
  const proxy = await startBrowserEgressProxy({
    dnsTimeoutMs: 25,
    lookupFn: async () => {
      await lookupGate;
      return [{ address: '93.184.216.34' }];
    },
    requestFn: () => {
      upstreamCalls += 1;
      throw new Error('timed-out DNS must never reach HTTP transport');
    },
  });
  t.after(() => proxy.close());

  const response = await proxiedRequest(proxy.server, 'http://stalled-proxy.test/private');
  assert.equal(response.status, 403);
  assert.equal(upstreamCalls, 0);

  releaseLookup();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(upstreamCalls, 0, 'late DNS completion must not start an outbound request');
});


test('browser proxy expires an HTTP upstream whose TCP connection never completes', async (t) => {
  const proxy = await startBrowserEgressProxy({
    httpUpstreamTimeoutMs: 25,
    lookupFn: async () => [{ address: '93.184.216.34' }],
    requestFn: (options) => http.request({
      ...options,
      createConnection: () => new net.Socket(),
    }),
  });
  t.after(() => proxy.close());

  const response = await proxiedRequest(proxy.server, 'http://held-connect.test/resource');
  assert.equal(response.status, 504);
  assert.equal(response.body, 'Browser HTTP upstream timed out.');
});

test('browser proxy expires an HTTP upstream that accepts a request but never sends response headers', async (t) => {
  const stalledServer = http.createServer(() => {
    // Deliberately keep the accepted request open without writing headers.
  });
  const stalledPort = await listen(stalledServer);
  t.after(() => closeServer(stalledServer));

  const proxy = await startBrowserEgressProxy({
    httpUpstreamTimeoutMs: 25,
    lookupFn: async () => [{ address: '93.184.216.34' }],
    requestFn: (options) => http.request({
      ...options,
      hostname: '127.0.0.1',
      port: stalledPort,
    }),
  });
  t.after(() => proxy.close());

  const response = await proxiedRequest(proxy.server, 'http://held-response.test/resource');
  assert.equal(response.status, 504);
  assert.equal(response.body, 'Browser HTTP upstream timed out.');
});

test('browser proxy validates the HTTP upstream idle timeout range before binding', async () => {
  for (const httpUpstreamTimeoutMs of [0, -1, 120_001, 1.5, Number.NaN]) {
    await assert.rejects(
      startBrowserEgressProxy({ httpUpstreamTimeoutMs }),
      /Invalid browser HTTP upstream timeout/,
      `reject invalid HTTP upstream timeout ${String(httpUpstreamTimeoutMs)}`,
    );
  }
});

test('browser proxy bounds a stalled HTTPS CONNECT socket and closes the upstream', async (t) => {
  let upstreamSocket;
  const proxy = await startBrowserEgressProxy({
    socketConnectTimeoutMs: 25,
    lookupFn: async () => [{ address: '93.184.216.34' }],
    connectFn: () => {
      upstreamSocket = new net.Socket();
      return upstreamSocket;
    },
  });
  t.after(() => proxy.close());

  const response = await rawProxyRequest(
    proxy.server,
    'CONNECT stalled-connect.test:443 HTTP/1.1\r\n' +
      'Host: stalled-connect.test:443\r\n\r\n',
  );
  assert.match(response.headers, /^HTTP\/1\.1 504 Gateway Timeout/);
  assert.ok(upstreamSocket?.destroyed, 'timed-out CONNECT upstream socket must be destroyed');
});

test('browser proxy bounds a stalled WebSocket upgrade socket and closes the upstream', async (t) => {
  let upstreamSocket;
  const proxy = await startBrowserEgressProxy({
    socketConnectTimeoutMs: 25,
    lookupFn: async () => [{ address: '93.184.216.34' }],
    connectFn: () => {
      upstreamSocket = new net.Socket();
      return upstreamSocket;
    },
  });
  t.after(() => proxy.close());

  const response = await rawProxyRequest(
    proxy.server,
    'GET ws://stalled-websocket.test/socket HTTP/1.1\r\n' +
      'Host: stalled-websocket.test\r\n' +
      'Connection: Upgrade\r\nUpgrade: websocket\r\n\r\n',
  );
  assert.match(response.headers, /^HTTP\/1\.1 504 Gateway Timeout/);
  assert.ok(upstreamSocket?.destroyed, 'timed-out WebSocket upstream socket must be destroyed');
});

test('browser proxy aborts pending DNS and does not create an HTTP upstream after client RST', { timeout: 5000 }, async (t) => {
  let releaseLookup;
  let markLookupStarted;
  let markClientAbort;
  const lookupGate = new Promise((resolve) => { releaseLookup = resolve; });
  const lookupStarted = new Promise((resolve) => { markLookupStarted = resolve; });
  const clientAbort = new Promise((resolve) => { markClientAbort = resolve; });
  let outboundCalls = 0;
  const proxy = await startBrowserEgressProxy({
    lookupFn: async (_hostname, lookupOptions) => {
      markLookupStarted();
      const signal = lookupOptions?.signal;
      await new Promise((resolve) => {
        if (signal?.aborted) {
          markClientAbort();
          resolve(undefined);
          return;
        }
        signal?.addEventListener('abort', () => {
          markClientAbort();
          resolve(undefined);
        }, { once: true });
      });
      await lookupGate;
      return [{ address: '93.184.216.34' }];
    },
    requestFn: (options) => {
      outboundCalls += 1;
      return http.request(options);
    },
  });
  t.after(() => proxy.close());

  const socket = net.connect(Number(new URL(proxy.server).port), '127.0.0.1');
  await new Promise((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('error', reject);
  });
  socket.write(
    'GET http://abandoned-http-dns.test/resource HTTP/1.1\r\n' +
      'Host: abandoned-http-dns.test\r\nConnection: close\r\n\r\n',
  );
  await lookupStarted;
  // Simulate an abrupt client abort (RST), not a valid HTTP half-close.
  socket.resetAndDestroy();
  await clientAbort;

  releaseLookup();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(outboundCalls, 0, 'an aborted DNS lookup must not create a late upstream request');
});
test('browser proxy does not open an upstream after the client disconnects during DNS resolution', async (t) => {
  let releaseLookup;
  const lookupGate = new Promise((resolve) => { releaseLookup = resolve; });
  let outboundCalls = 0;
  const proxy = await startBrowserEgressProxy({
    lookupFn: async () => {
      await lookupGate;
      return [{ address: '93.184.216.34' }];
    },
    connectFn: () => {
      outboundCalls += 1;
      return new net.Socket();
    },
  });
  t.after(() => proxy.close());

  const socket = net.connect(Number(new URL(proxy.server).port), '127.0.0.1');
  await new Promise((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('error', reject);
  });
  socket.write(
    'CONNECT abandoned-dns.test:443 HTTP/1.1\r\n' +
      'Host: abandoned-dns.test:443\r\n\r\n',
  );
  socket.destroy();

  releaseLookup();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(outboundCalls, 0, 'an abandoned client must not create a late upstream socket');
});

test('browser proxy validates the raw socket connect timeout before binding', async () => {
  for (const socketConnectTimeoutMs of [0, -1, 120_001, 1.5, Number.NaN]) {
    await assert.rejects(
      startBrowserEgressProxy({ socketConnectTimeoutMs }),
      /Invalid browser socket connect timeout/,
      `reject invalid raw socket connect timeout ${String(socketConnectTimeoutMs)}`,
    );
  }
});

test('browser proxy destroys an established HTTPS CONNECT upstream when the client disconnects', { timeout: 5000 }, async (t) => {
  let upstreamPeer;
  let outboundSocket;
  let clientSocket;
  const upstreamServer = net.createServer({ allowHalfOpen: true }, (socket) => {
    observeExpectedPeerReset(socket);
    upstreamPeer = socket;
    // Keep the peer open after a half-close so the proxy must destroy it.
    socket.on('end', () => {});
  });
  const upstreamPort = await listen(upstreamServer);
  let proxy;
  t.after(async () => {
    // The assertion runs before cleanup; force-close fixtures only after it fails.
    clientSocket?.destroy();
    outboundSocket?.destroy();
    upstreamPeer?.destroy();
    if (proxy) await proxy.close();
    await closeServer(upstreamServer);
  }, { timeout: 3000 });

  proxy = await startBrowserEgressProxy({
    socketConnectTimeoutMs: 1000,
    lookupFn: async () => [{ address: '93.184.216.34' }],
    connectFn: () => {
      outboundSocket = net.connect(upstreamPort, '127.0.0.1');
      return outboundSocket;
    },
  });

  const response = await rawProxyRequest(
    proxy.server,
    'CONNECT established-close.test:443 HTTP/1.1\r\n' +
      'Host: established-close.test:443\r\n\r\n',
  );
  clientSocket = response.socket;
  assert.match(response.headers, /^HTTP\/1.1 200 Connection Established/);
  assert.ok(upstreamPeer, 'the controlled upstream must have accepted the tunnel');

  clientSocket.destroy();
  const closed = await waitForSocketClose(upstreamPeer, 1000);
  assert.equal(closed, true, 'proxy must close the remote upstream peer promptly after client disconnect');
  assert.ok(outboundSocket?.destroyed, 'the proxy-side upstream must be destroyed after client close');
});


test('browser proxy destroys an established WebSocket upstream when the client disconnects', { timeout: 5000 }, async (t) => {
  let upstreamPeer;
  let outboundSocket;
  let clientSocket;
  const upstreamServer = net.createServer({ allowHalfOpen: true }, (socket) => {
    observeExpectedPeerReset(socket);
    upstreamPeer = socket;
    socket.on('data', () => {
      socket.write(
        'HTTP/1.1 101 Switching Protocols\r\n' +
        'Connection: Upgrade\r\nUpgrade: websocket\r\n\r\n',
      );
    });
    // Keep the peer open after a half-close so the proxy must destroy it.
    socket.on('end', () => {});
  });
  const upstreamPort = await listen(upstreamServer);
  let proxy;
  t.after(async () => {
    clientSocket?.destroy();
    outboundSocket?.destroy();
    upstreamPeer?.destroy();
    if (proxy) await proxy.close();
    await closeServer(upstreamServer);
  }, { timeout: 3000 });

  proxy = await startBrowserEgressProxy({
    socketConnectTimeoutMs: 1000,
    lookupFn: async () => [{ address: '93.184.216.34' }],
    connectFn: () => {
      outboundSocket = net.connect(upstreamPort, '127.0.0.1');
      return outboundSocket;
    },
  });

  const response = await rawProxyRequest(
    proxy.server,
    'GET ws://established-close.test/socket HTTP/1.1\r\n' +
      'Host: established-close.test\r\n' +
      'Connection: Upgrade\r\nUpgrade: websocket\r\n\r\n',
  );
  clientSocket = response.socket;
  assert.match(response.headers, /^HTTP\/1.1 101 Switching Protocols/);
  assert.ok(upstreamPeer, 'the controlled upstream must have accepted the WebSocket');

  clientSocket.destroy();
  const closed = await waitForSocketClose(upstreamPeer, 1000);
  assert.equal(closed, true, 'proxy must close the remote WebSocket peer promptly after client disconnect');
  assert.ok(outboundSocket?.destroyed, 'the proxy-side WebSocket upstream must be destroyed after client close');
});
