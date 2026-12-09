import test from 'node:test';
import assert from 'node:assert/strict';
import * as http from 'node:http';

import { chromium } from 'playwright';
import { startBrowserEgressProxy } from '../../packages/tools/dist/browserNetworkProxy.js';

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

test('real Chromium sends a public-to-loopback redirect through the proxy and private endpoint sees zero requests', async (t) => {
  let privateHits = 0;
  const privateServer = http.createServer((_req, res) => {
    privateHits += 1;
    res.end('private metadata must not be returned');
  });
  const privatePort = await listen(privateServer);

  let publicHits = 0;
  const publicServer = http.createServer((_req, res) => {
    publicHits += 1;
    res.writeHead(302, {
      location: 'http://127.0.0.1:' + privatePort + '/metadata',
      connection: 'close',
    });
    res.end('redirecting');
  });
  const publicPort = await listen(publicServer);

  let browser;
  let proxy;
  t.after(async () => {
    if (browser) await browser.close().catch(() => undefined);
    if (proxy) await proxy.close().catch(() => undefined);
    await closeServer(publicServer);
    await closeServer(privateServer);
  });

  const resolvedHosts = [];
  proxy = await startBrowserEgressProxy({
    lookupFn: async (hostname) => {
      resolvedHosts.push(hostname);
      assert.equal(hostname, 'public.test');
      return [{ address: '93.184.216.34' }];
    },
    requestFn: (options) => http.request({ ...options, hostname: '127.0.0.1' }),
  });

  browser = await chromium.launch({
    headless: true,
    args: [
      '--disable-quic',
      '--host-resolver-rules=MAP * ~NOTFOUND',
      '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
    ],
    // Chromium implicitly bypasses proxies for loopback unless this explicit
    // exception is present. The regression is designed to fail without it.
    proxy: { server: proxy.server, bypass: '<-loopback>' },
  });

  const page = await browser.newPage();
  const response = await page.goto('http://public.test:' + publicPort + '/redirect', {
    waitUntil: 'domcontentloaded',
    timeout: 15_000,
  });

  assert.ok(response, 'navigation must return the proxy response');
  assert.equal(response.status(), 403, 'proxy must reject the redirect destination');
  assert.equal(publicHits, 1, 'only the controlled public endpoint may receive a request');
  assert.equal(privateHits, 0, 'loopback/private endpoint must receive zero requests');
  assert.deepEqual(resolvedHosts, ['public.test'], 'Chromium must not resolve or open the private redirect target');
});
