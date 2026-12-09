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

async function closeServer(server) {
  if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
  if (server.listening) await new Promise((resolve) => server.close(resolve));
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

function rawProxyRequest(proxyUrl, requestText) {
  const proxy = new URL(proxyUrl);
  return new Promise((resolve, reject) => {
    const socket = net.connect(Number(proxy.port), proxy.hostname);
    let received = Buffer.alloc(0);
    const onData = (chunk) => {
      received = Buffer.concat([received, chunk]);
      const end = received.indexOf('\r\n\r\n');
      if (end >= 0) {
        socket.off('data', onData);
        resolve({ socket, headers: received.subarray(0, end + 4).toString('latin1'), extra: received.subarray(end + 4) });
      }
    };
    socket.once('error', reject);
    socket.once('connect', () => socket.write(requestText));
    socket.on('data', onData);
  });
}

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
      throw new Error('Unexpected hostname: ' + hostname);
    },
    requestFn: () => {
      outboundCalls += 1;
      throw new Error('Private destinations must never reach the upstream transport.');
    },
  });
  t.after(() => proxy.close());
  for (const target of ['http://lan.test/resource', 'http://loopback.test/resource', 'http://metadata.test/latest/meta-data/', 'http://localhost/latest/meta-data/']) {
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


test('browser SSRF proxy does not create an HTTP upstream request after the client aborts during DNS', async (t) => {
  let releaseLookup;
  let lookupStartedResolve;
  const lookupStarted = new Promise((resolve) => { lookupStartedResolve = resolve; });
  const lookupGate = new Promise((resolve) => { releaseLookup = resolve; });
  let outboundCalls = 0;
  const proxy = await startBrowserEgressProxy({
    lookupFn: async () => {
      lookupStartedResolve();
      await lookupGate;
      return [{ address: '93.184.216.34' }];
    },
    requestFn: () => {
      outboundCalls += 1;
      throw new Error('An aborted browser request must not open an upstream transport.');
    },
  });
  t.after(() => proxy.close());

  const proxyUrl = new URL(proxy.server);
  const client = http.request({
    hostname: proxyUrl.hostname,
    port: Number(proxyUrl.port),
    method: 'GET',
    path: 'http://abort-during-dns.test/resource',
    headers: { host: 'abort-during-dns.test', connection: 'close' },
  });
  client.on('error', () => undefined);
  const clientClosed = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('HTTP proxy client did not close after destroy.')), 1_000);
    client.once('close', () => {
      clearTimeout(timer);
      resolve();
    });
  });
  client.end();
  await lookupStarted;
  client.destroy();
  await clientClosed;
  // Let the server-side response close handler observe the socket loss before
  // releasing DNS, so this regression does not depend on event-loop timing.
  await new Promise((resolve) => setTimeout(resolve, 25));
  releaseLookup();
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(outboundCalls, 0, 'DNS completion after client abort must not create an upstream request');
});

async function waitForClose(promise, label) {
  let timer;
  try {
    await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(label)), 1_000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

test('browser SSRF proxy closes pending CONNECT and WebSocket upstream sockets when their clients close', async (t) => {
  let connectStartedResolve;
  const connectStarted = new Promise((resolve) => { connectStartedResolve = resolve; });
  let upstreamCloseResolve;
  const upstreamClosed = new Promise((resolve) => { upstreamCloseResolve = resolve; });
  let pendingSocket;
  const proxy = await startBrowserEgressProxy({
    lookupFn: async () => [{ address: '93.184.216.34' }],
    connectFn: () => {
      pendingSocket = new net.Socket();
      pendingSocket.once('close', upstreamCloseResolve);
      connectStartedResolve();
      return pendingSocket;
    },
  });
  t.after(() => proxy.close());

  const proxyAddress = new URL(proxy.server);
  const client = net.connect(Number(proxyAddress.port), proxyAddress.hostname);
  await new Promise((resolve, reject) => {
    client.once('connect', resolve);
    client.once('error', reject);
  });
  client.write('CONNECT pending-connect.test:443 HTTP/1.1\r\nHost: pending-connect.test:443\r\n\r\n');
  await connectStarted;
  client.destroy();
  await waitForClose(upstreamClosed, 'pending CONNECT socket was not closed after client close');
  assert.equal(pendingSocket.destroyed, true);

  let upgradeStartedResolve;
  const upgradeStarted = new Promise((resolve) => { upgradeStartedResolve = resolve; });
  let upgradeCloseResolve;
  const upgradeClosed = new Promise((resolve) => { upgradeCloseResolve = resolve; });
  let pendingUpgradeSocket;
  const upgradeProxy = await startBrowserEgressProxy({
    lookupFn: async () => [{ address: '93.184.216.34' }],
    connectFn: () => {
      pendingUpgradeSocket = new net.Socket();
      pendingUpgradeSocket.once('close', upgradeCloseResolve);
      upgradeStartedResolve();
      return pendingUpgradeSocket;
    },
  });
  t.after(() => upgradeProxy.close());

  const upgradeProxyAddress = new URL(upgradeProxy.server);
  const upgradeClient = net.connect(Number(upgradeProxyAddress.port), upgradeProxyAddress.hostname);
  await new Promise((resolve, reject) => {
    upgradeClient.once('connect', resolve);
    upgradeClient.once('error', reject);
  });
  upgradeClient.write(
    'GET ws://pending-upgrade.test/socket HTTP/1.1\r\n' +
    'Host: pending-upgrade.test\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n',
  );
  await upgradeStarted;
  upgradeClient.destroy();
  await waitForClose(upgradeClosed, 'pending WebSocket socket was not closed after client close');
  assert.equal(pendingUpgradeSocket.destroyed, true);
});


test('browser SSRF proxy returns 502 when the upstream socket closes before CONNECT is established', async (t) => {
  let upstream;
  const proxy = await startBrowserEgressProxy({
    lookupFn: async () => [{ address: '93.184.216.34' }],
    connectFn: () => {
      upstream = new net.Socket();
      process.nextTick(() => upstream.destroy());
      return upstream;
    },
  });
  t.after(() => proxy.close());

  const response = await rawProxyRequest(
    proxy.server,
    'CONNECT early-close.test:443 HTTP/1.1\r\nHost: early-close.test:443\r\n\r\n',
  );
  assert.match(response.headers, /^HTTP\/1\.1 502 Bad Gateway/);
  assert.equal(upstream.destroyed, true);
  response.socket.destroy();
});

test('browser SSRF proxy does not open CONNECT or WebSocket upstream sockets after clients close during DNS', async (t) => {
  async function assertNoUpstreamAfterDnsClose(requestText, label) {
    let releaseLookup;
    let lookupStartedResolve;
    const lookupStarted = new Promise((resolve) => { lookupStartedResolve = resolve; });
    const lookupGate = new Promise((resolve) => { releaseLookup = resolve; });
    let connectCalls = 0;
    const proxy = await startBrowserEgressProxy({
      lookupFn: async () => {
        lookupStartedResolve();
        await lookupGate;
        return [{ address: '93.184.216.34' }];
      },
      connectFn: () => {
        connectCalls += 1;
        return new net.Socket();
      },
    });
    t.after(() => proxy.close());

    const address = new URL(proxy.server);
    const client = net.connect(Number(address.port), address.hostname);
    await new Promise((resolve, reject) => {
      client.once('connect', resolve);
      client.once('error', reject);
    });
    const clientClosed = new Promise((resolve) => client.once('close', resolve));
    client.write(requestText);
    await lookupStarted;
    client.destroy();
    await waitForClose(clientClosed, label + ': browser client did not close');
    // Ensure the proxy-side close listener has run before DNS is released.
    await new Promise((resolve) => setTimeout(resolve, 25));
    releaseLookup();
    await new Promise((resolve) => setTimeout(resolve, 25));
    assert.equal(connectCalls, 0, label + ': no upstream socket may be created after client close during DNS');
  }

  await assertNoUpstreamAfterDnsClose(
    'CONNECT pending-dns.test:443 HTTP/1.1\r\nHost: pending-dns.test:443\r\n\r\n',
    'CONNECT',
  );
  await assertNoUpstreamAfterDnsClose(
    'GET ws://pending-dns.test/socket HTTP/1.1\r\n' +
      'Host: pending-dns.test\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n',
    'WebSocket upgrade',
  );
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


test('browser SSRF proxy returns 502 when an HTTP upstream never sends response headers', async (t) => {
  let upstreamRequests = 0;
  const stalledServer = http.createServer(() => {
    upstreamRequests += 1;
    // Deliberately never send headers or a response body.
  });
  const stalledPort = await listen(stalledServer);
  t.after(() => closeServer(stalledServer));

  const proxy = await startBrowserEgressProxy({
    upstreamTimeoutMs: 25,
    lookupFn: async (hostname) => {
      assert.equal(hostname, 'stalled-http.test');
      return [{ address: '93.184.216.34' }];
    },
    requestFn: (options) => http.request({
      ...options,
      hostname: '127.0.0.1',
      port: stalledPort,
    }),
  });
  t.after(() => proxy.close());

  const startedAt = Date.now();
  const response = await proxiedRequest(proxy.server, 'http://stalled-http.test/resource');
  assert.equal(response.status, 502);
  assert.equal(upstreamRequests, 1);
  assert.ok(Date.now() - startedAt < 1_000, 'stalled HTTP upstream must fail within the configured deadline');
});
