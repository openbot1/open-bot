import { EventEmitter } from 'node:events';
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


test('browser SSRF proxy closes pending CONNECT and WebSocket upstream sockets when clients send EOF', async (t) => {
  async function assertPendingSocketClosesAfterEof(requestText, label) {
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

    const address = new URL(proxy.server);
    const client = net.connect(Number(address.port), address.hostname);
    await new Promise((resolve, reject) => {
      client.once('connect', resolve);
      client.once('error', reject);
    });
    const clientClosed = new Promise((resolve) => client.once('close', resolve));
    const finished = new Promise((resolve) => client.once('finish', resolve));
    client.write(requestText);
    await connectStarted;
    client.end();

    await waitForClose(finished, label + ': client FIN was not flushed');
    await waitForClose(clientClosed, label + ': proxy did not close the cancelled client socket');
    await waitForClose(upstreamClosed, label + ': pending upstream socket survived client EOF');
    assert.equal(pendingSocket.destroyed, true);
  }

  await assertPendingSocketClosesAfterEof(
    'CONNECT pending-fin.test:443 HTTP/1.1\r\nHost: pending-fin.test:443\r\n\r\n',
    'CONNECT',
  );
  await assertPendingSocketClosesAfterEof(
    'GET ws://pending-fin.test/socket HTTP/1.1\r\n' +
      'Host: pending-fin.test\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n',
    'WebSocket upgrade',
  );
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
  async function assertNoUpstreamAfterDnsClose(requestText, label, disconnectMode) {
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

    if (disconnectMode === 'eof') {
      const finished = new Promise((resolve) => client.once('finish', resolve));
      client.end();
      await waitForClose(finished, label + ': browser client did not send FIN');
      // The pending-EOF handler must close the client side while DNS is still held.
      await waitForClose(clientClosed, label + ': proxy did not close the cancelled EOF socket');
      releaseLookup();
      await new Promise((resolve) => setTimeout(resolve, 25));
    } else {
      client.destroy();
      await new Promise((resolve) => setTimeout(resolve, 25));
      releaseLookup();
      await new Promise((resolve) => setTimeout(resolve, 25));
    }

    await waitForClose(clientClosed, label + ': browser client did not close');
    assert.equal(connectCalls, 0, label + ': no upstream socket may be created after client EOF/close during DNS');
  }

  const requests = [
    [
      'CONNECT pending-dns.test:443 HTTP/1.1\r\nHost: pending-dns.test:443\r\n\r\n',
      'CONNECT',
    ],
    [
      'GET ws://pending-dns.test/socket HTTP/1.1\r\n' +
        'Host: pending-dns.test\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n',
      'WebSocket upgrade',
    ],
  ];
  for (const [requestText, label] of requests) {
    await assertNoUpstreamAfterDnsClose(requestText, label + ' EOF', 'eof');
    await assertNoUpstreamAfterDnsClose(requestText, label + ' destroy', 'destroy');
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

test('browser proxy enforces an absolute HTTP upstream deadline while response bytes keep arriving', async (t) => {
  let upstreamRequests = 0;
  let upstreamClosedResolve;
  const upstreamClosed = new Promise((resolve) => { upstreamClosedResolve = resolve; });
  const trickleServer = http.createServer((_request, response) => {
    upstreamRequests += 1;
    response.writeHead(200, { 'content-type': 'text/plain' });
    response.write('start');
    // Keep the socket active so the idle timeout alone cannot terminate it.
    const interval = setInterval(() => response.write('tick'), 10);
    response.once('close', () => {
      clearInterval(interval);
      upstreamClosedResolve();
    });
  });
  const tricklePort = await listen(trickleServer);
  t.after(() => closeServer(trickleServer));

  const proxy = await startBrowserEgressProxy({
    upstreamTimeoutMs: 400,
    connectTimeoutMs: 1_000,
    lookupFn: async (hostname) => {
      assert.equal(hostname, 'trickle-http.test');
      return [{ address: '93.184.216.34' }];
    },
    requestFn: (options) => http.request({
      ...options,
      hostname: '127.0.0.1',
      port: tricklePort,
    }),
  });
  t.after(() => proxy.close());

  const proxyUrl = new URL(proxy.server);
  const startedAt = Date.now();
  let responseStatus;
  let bodyBytes = 0;
  let responseAborted = false;
  const clientOutcome = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('absolute HTTP deadline did not close the trickling response')), 2_000);
    const finish = (outcome) => {
      clearTimeout(timer);
      resolve(outcome);
    };
    const client = http.request({
      hostname: proxyUrl.hostname,
      port: Number(proxyUrl.port),
      method: 'GET',
      path: 'http://trickle-http.test/resource',
      headers: { host: 'trickle-http.test', connection: 'close' },
    }, (response) => {
      responseStatus = response.statusCode;
      response.on('data', (chunk) => { bodyBytes += chunk.length; });
      response.once('aborted', () => {
        responseAborted = true;
        finish('aborted');
      });
      response.once('close', () => finish(response.complete ? 'complete-close' : 'premature-close'));
      response.once('end', () => finish('end'));
    });
    client.once('error', (error) => {
      if (responseStatus === undefined) {
        clearTimeout(timer);
        reject(error);
      } else {
        finish('request-error');
      }
    });
    client.end();
  });

  await waitForClose(upstreamClosed, 'trickling upstream remained open after absolute deadline');
  assert.equal(upstreamRequests, 1);
  assert.equal(responseStatus, 200);
  assert.ok(bodyBytes > 0, 'the client must receive streaming bytes before the absolute deadline');
  assert.ok(responseAborted || clientOutcome === 'premature-close' || clientOutcome === 'request-error');
  assert.ok(Date.now() - startedAt < 1_500, 'absolute deadline must bound a continuously active HTTP response');
});

test('browser SSRF proxy closes established CONNECT and WebSocket upstream tunnels when the client disconnects', async (t) => {
  const clientParserErrors = [];
  const proxy = await startBrowserEgressProxy({
    allowLocalUrls: true,
    onClientErrorForTests: (error) => clientParserErrors.push({
      name: error.name,
      code: error.code,
      message: error.message,
    }),
  });
  t.after(() => proxy.close());

  async function startTunnelTarget(kind) {
    let acceptedResolve;
    const accepted = new Promise((resolve) => { acceptedResolve = resolve; });
    let closedResolve;
    const closed = new Promise((resolve) => { closedResolve = resolve; });
    let sockets = 0;
    const activeSockets = new Set();
    const server = net.createServer((socket) => {
      sockets += 1;
      activeSockets.add(socket);
      acceptedResolve();
      socket.once('close', () => {
        activeSockets.delete(socket);
        closedResolve();
      });
      if (kind === 'websocket') {
        let handshakeSent = false;
        socket.on('data', (chunk) => {
          const text = chunk.toString('latin1');
          if (!handshakeSent && text.includes('Upgrade: websocket')) {
            handshakeSent = true;
            socket.write(
              'HTTP/1.1 101 Switching Protocols\r\n' +
              'Connection: Upgrade\r\n' +
              'Upgrade: websocket\r\n\r\n',
            );
          } else {
            socket.write(chunk);
          }
        });
      } else {
        socket.on('data', (chunk) => socket.write(chunk));
      }
    });
    const port = await listen(server);
    t.after(async () => {
      for (const socket of activeSockets) socket.destroy();
      await closeServer(server);
    });
    return { port, accepted, closed, get sockets() { return sockets; } };
  }

  async function waitForSocketText(socket, expected, label) {
    return new Promise((resolve, reject) => {
      let received = '';
      const cleanup = () => {
        clearTimeout(timer);
        socket.off('data', onData);
        socket.off('close', onClose);
      };
      const onData = (chunk) => {
        received += chunk.toString('latin1');
        if (received.includes(expected)) {
          cleanup();
          resolve(received);
        }
      };
      const onClose = () => {
        cleanup();
        reject(new Error(
          label + ': client socket closed before the expected response; received=' + JSON.stringify(received) +
            '; proxyClientParserErrors=' + JSON.stringify(clientParserErrors),
        ));
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error(
          label + ': timed out waiting for the expected response; received=' + JSON.stringify(received),
        ));
      }, 1_000);
      socket.on('data', onData);
      socket.once('close', onClose);
    });
  }

  async function connectProxyClient() {
    const address = new URL(proxy.server);
    const client = net.connect(Number(address.port), address.hostname);
    await new Promise((resolve, reject) => {
      client.once('connect', resolve);
      client.once('error', reject);
    });
    return client;
  }

  const connectTarget = await startTunnelTarget('connect');
  const connectClient = await connectProxyClient();
  const connectResponse = waitForSocketText(connectClient, 'HTTP/1.1 200 Connection Established', 'CONNECT');
  connectClient.write(
    'CONNECT 127.0.0.1:' + connectTarget.port + ' HTTP/1.1\r\n' +
    'Host: 127.0.0.1:' + connectTarget.port + '\r\n\r\n',
  );
  await connectResponse;
  await connectTarget.accepted;
  assert.equal(connectTarget.sockets, 1, 'the controlled CONNECT target accepted the established tunnel');
  connectClient.destroy();
  await waitForClose(connectTarget.closed, 'established CONNECT upstream socket survived browser disconnect');

  // A client may half-close its sending side after the tunnel is established
  // while still expecting the final upstream response. The proxy must not let
  // its pre-connect EOF cancellation handler destroy this established tunnel.
  const halfCloseConnectTarget = await startTunnelTarget('connect');
  const halfCloseConnectClient = await connectProxyClient();
  const halfCloseConnectResponse = waitForSocketText(
    halfCloseConnectClient,
    'HTTP/1.1 200 Connection Established',
    'CONNECT half-close',
  );
  halfCloseConnectClient.write(
    'CONNECT 127.0.0.1:' + halfCloseConnectTarget.port + ' HTTP/1.1\r\n' +
    'Host: 127.0.0.1:' + halfCloseConnectTarget.port + '\r\n\r\n',
  );
  await halfCloseConnectResponse;
  await halfCloseConnectTarget.accepted;
  const halfCloseConnectEcho = 'connect-half-close-echo';
  const halfCloseConnectResult = waitForSocketText(
    halfCloseConnectClient,
    halfCloseConnectEcho,
    'CONNECT half-close echo',
  );
  halfCloseConnectClient.end(halfCloseConnectEcho);
  assert.match(await halfCloseConnectResult, /connect-half-close-echo/);
  await waitForClose(halfCloseConnectTarget.closed, 'half-closed CONNECT upstream socket did not drain and close');

  const websocketTarget = await startTunnelTarget('websocket');
  const websocketClient = await connectProxyClient();
  const websocketResponse = waitForSocketText(websocketClient, 'HTTP/1.1 101 Switching Protocols', 'WebSocket');
  websocketClient.write(
    'GET ws://127.0.0.1:' + websocketTarget.port + '/socket HTTP/1.1\r\n' +
    'Host: 127.0.0.1:' + websocketTarget.port + '\r\n' +
    'Connection: Upgrade\r\nUpgrade: websocket\r\n\r\n',
  );
  await websocketResponse;
  await websocketTarget.accepted;
  assert.equal(websocketTarget.sockets, 1, 'the controlled WebSocket target accepted the upgraded tunnel');
  websocketClient.destroy();
  await waitForClose(websocketTarget.closed, 'established WebSocket upstream socket survived browser disconnect');

  const halfCloseWebSocketTarget = await startTunnelTarget('websocket');
  const halfCloseWebSocketClient = await connectProxyClient();
  const halfCloseWebSocketHandshake = waitForSocketText(
    halfCloseWebSocketClient,
    'HTTP/1.1 101 Switching Protocols',
    'WebSocket half-close handshake',
  );
  halfCloseWebSocketClient.write(
    'GET ws://127.0.0.1:' + halfCloseWebSocketTarget.port + '/socket HTTP/1.1\r\n' +
    'Host: 127.0.0.1:' + halfCloseWebSocketTarget.port + '\r\n' +
    'Connection: Upgrade\r\nUpgrade: websocket\r\n\r\n',
  );
  await halfCloseWebSocketHandshake;
  await halfCloseWebSocketTarget.accepted;
  const halfCloseWebSocketEcho = 'websocket-half-close-echo';
  const halfCloseWebSocketResult = waitForSocketText(
    halfCloseWebSocketClient,
    halfCloseWebSocketEcho,
    'WebSocket half-close echo',
  );
  halfCloseWebSocketClient.end(halfCloseWebSocketEcho);
  assert.match(await halfCloseWebSocketResult, /websocket-half-close-echo/);
  await waitForClose(halfCloseWebSocketTarget.closed, 'half-closed WebSocket upstream socket did not drain and close');
});


test('browser SSRF proxy closes an active HTTP response stream when the browser client disconnects', async (t) => {
  let requestSeenResolve;
  const requestSeen = new Promise((resolve) => { requestSeenResolve = resolve; });
  let upstreamClosedResolve;
  const upstreamClosed = new Promise((resolve) => { upstreamClosedResolve = resolve; });
  let requestCount = 0;
  const upstreamServer = http.createServer((_request, response) => {
    requestCount += 1;
    response.once('close', upstreamClosedResolve);
    response.writeHead(200, { 'content-type': 'text/plain' });
    response.write('stream-started');
    requestSeenResolve();
    // Intentionally keep the response open until the proxy propagates the client close.
  });
  const upstreamPort = await listen(upstreamServer);
  t.after(() => closeServer(upstreamServer));

  const proxy = await startBrowserEgressProxy({
    lookupFn: async (hostname) => {
      assert.equal(hostname, 'active-stream.test');
      return [{ address: '93.184.216.34' }];
    },
    requestFn: (options) => http.request({
      ...options,
      hostname: '127.0.0.1',
      port: upstreamPort,
    }),
  });
  t.after(() => proxy.close());

  const proxyAddress = new URL(proxy.server);
  const client = http.request({
    hostname: proxyAddress.hostname,
    port: Number(proxyAddress.port),
    method: 'GET',
    path: 'http://active-stream.test/resource',
    headers: { host: 'active-stream.test', connection: 'close' },
  });
  client.on('error', () => undefined);
  const firstChunk = new Promise((resolve, reject) => {
    client.once('response', (response) => {
      response.once('data', (chunk) => resolve(chunk.toString('utf8')));
      response.once('error', reject);
    });
  });
  client.end();
  await requestSeen;
  assert.equal(await firstChunk, 'stream-started', 'browser receives the beginning of the upstream response');
  assert.equal(requestCount, 1, 'only the controlled upstream endpoint receives the request');
  client.destroy();
  await waitForClose(upstreamClosed, 'active HTTP upstream response remained open after browser disconnect');
});


test('browser proxy bounds upstream TCP connection establishment for CONNECT and WebSocket', async (t) => {
  const pendingSockets = [];
  const proxy = await startBrowserEgressProxy({
    connectTimeoutMs: 25,
    lookupFn: async () => [{ address: '93.184.216.34' }],
    connectFn: () => {
      const socket = new net.Socket();
      pendingSockets.push(socket);
      return socket;
    },
  });
  t.after(() => proxy.close());

  async function responseWithinDeadline(requestText, label) {
    let timer;
    try {
      return await Promise.race([
        rawProxyRequest(proxy.server, requestText),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error(label + ' did not receive a bounded 502 response')), 1_000);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  const connect = await responseWithinDeadline(
    'CONNECT connect-timeout.test:443 HTTP/1.1\r\nHost: connect-timeout.test:443\r\n\r\n',
    'CONNECT',
  );
  assert.match(connect.headers, /^HTTP\/1\.1 502 Bad Gateway/);
  assert.equal(pendingSockets.length, 1);
  assert.equal(pendingSockets[0].destroyed, true, 'timed-out CONNECT upstream socket must be destroyed');
  connect.socket.destroy();

  const websocket = await responseWithinDeadline(
    'GET ws://websocket-timeout.test/socket HTTP/1.1\r\n' +
      'Host: websocket-timeout.test\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n',
    'WebSocket',
  );
  assert.match(websocket.headers, /^HTTP\/1\.1 502 Bad Gateway/);
  assert.equal(pendingSockets.length, 2);
  assert.equal(pendingSockets[1].destroyed, true, 'timed-out WebSocket upstream socket must be destroyed');
  websocket.socket.destroy();
});


test('browser proxy enforces the shorter TCP connect deadline for ordinary HTTP upstream requests', async (t) => {
  let pendingRequest;
  let pendingSocket;
  const proxy = await startBrowserEgressProxy({
    connectTimeoutMs: 25,
    upstreamTimeoutMs: 500,
    lookupFn: async () => [{ address: '93.184.216.34' }],
    requestFn: () => {
      pendingRequest = new (class extends EventEmitter {
        destroyed = false;
        setTimeout() {}
        write() { return true; }
        end() {}
        destroy(error) {
          if (this.destroyed) return this;
          this.destroyed = true;
          pendingSocket?.destroy();
          if (error) this.emit('error', error);
          this.emit('close');
          return this;
        }
      })();
      pendingSocket = new EventEmitter();
      pendingSocket.connecting = true;
      pendingSocket.destroyed = false;
      pendingSocket.destroy = () => {
        pendingSocket.destroyed = true;
        pendingSocket.emit('close');
      };
      setImmediate(() => pendingRequest.emit('socket', pendingSocket));
      return pendingRequest;
    },
  });
  t.after(() => proxy.close());

  const startedAt = Date.now();
  const response = await proxiedRequest(proxy.server, 'http://pending-http-connect.test/resource');
  assert.equal(response.status, 502);
  assert.equal(pendingRequest.destroyed, true, 'HTTP request must be destroyed at the connect deadline');
  assert.equal(pendingSocket.destroyed, true, 'stalled HTTP TCP socket must be destroyed');
  assert.ok(Date.now() - startedAt < 300, 'HTTP TCP connect budget must be shorter than the 500 ms upstream deadline');
});


test('browser SSRF proxy enforces the absolute HTTP deadline while a response body keeps making progress', async (t) => {
  let requestSeenResolve;
  const requestSeen = new Promise((resolve) => { requestSeenResolve = resolve; });
  let upstreamClosedResolve;
  const upstreamClosed = new Promise((resolve) => { upstreamClosedResolve = resolve; });
  let streamTimer;
  const streamingServer = http.createServer((_request, response) => {
    response.once('close', () => {
      clearInterval(streamTimer);
      upstreamClosedResolve();
    });
    response.writeHead(200, { 'content-type': 'text/plain' });
    response.write('stream-started');
    requestSeenResolve();
    // Keep the socket active with regular chunks. The absolute deadline must
    // still terminate the operation even though the idle timeout never fires.
    streamTimer = setInterval(() => {
      if (!response.destroyed) response.write('x');
    }, 10);
  });
  const upstreamPort = await listen(streamingServer);
  t.after(() => {
    clearInterval(streamTimer);
    return closeServer(streamingServer);
  });

  const proxy = await startBrowserEgressProxy({
    upstreamTimeoutMs: 100,
    lookupFn: async (hostname) => {
      assert.equal(hostname, 'streaming-http.test');
      return [{ address: '93.184.216.34' }];
    },
    requestFn: (options) => http.request({
      ...options,
      hostname: '127.0.0.1',
      port: upstreamPort,
    }),
  });
  t.after(() => proxy.close());

  const proxyAddress = new URL(proxy.server);
  const client = http.request({
    hostname: proxyAddress.hostname,
    port: Number(proxyAddress.port),
    method: 'GET',
    path: 'http://streaming-http.test/resource',
    headers: { host: 'streaming-http.test', connection: 'close' },
  });
  client.on('error', () => undefined);

  let responseComplete = true;
  let receivedBody = '';
  let responseClosedTimer;
  const responseClosed = new Promise((resolve, reject) => {
    client.once('response', (response) => {
      response.on('data', (chunk) => { receivedBody += chunk.toString('utf8'); });
      response.once('close', () => {
        responseComplete = response.complete;
        resolve();
      });
    });
    responseClosedTimer = setTimeout(
      () => reject(new Error('absolute HTTP deadline did not close the streaming response')),
      1_000,
    );
  });
  const startedAt = Date.now();
  client.end();
  let requestSeenTimer;
  try {
    await Promise.race([
      requestSeen,
      new Promise((_, reject) => {
        requestSeenTimer = setTimeout(
          () => reject(new Error('controlled upstream did not receive the HTTP request')),
          1_000,
        );
      }),
    ]);
  } finally {
    clearTimeout(requestSeenTimer);
  }
  await responseClosed;
  clearTimeout(responseClosedTimer);
  await waitForClose(upstreamClosed, 'upstream streaming response survived the absolute HTTP deadline');
  assert.equal(responseComplete, false, 'the proxy must abort the incomplete downstream response');
  assert.match(receivedBody, /stream-started/, 'the controlled stream must have started before the deadline');
  assert.ok(Date.now() - startedAt < 1_000, 'the active stream must be cut off within the bounded deadline');
});
