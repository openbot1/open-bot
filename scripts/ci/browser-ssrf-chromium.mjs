import test from 'node:test';
import assert from 'node:assert/strict';
import * as http from 'node:http';

import { chromium } from 'playwright';
import { disablePageWebRtc, startBrowserEgressProxy } from '../../packages/tools/dist/browserNetworkProxy.js';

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
  const privateV6Server = http.createServer((_req, res) => {
    privateHits += 1;
    res.end('private IPv6 endpoint must not be reached');
  });
  const privateV6Port = await listen(privateV6Server, '::1');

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
    await closeServer(privateV6Server);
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
      '--host-resolver-rules=MAP * ~NOTFOUND,EXCLUDE 127.0.0.1',
      '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
    ],
    // Chromium implicitly bypasses proxies for loopback unless this explicit
    // exception is present. The regression is designed to fail without it.
    proxy: { server: proxy.server, bypass: '<-loopback>' },
  });

  const unguardedPage = await browser.newPage();
  assert.equal(await unguardedPage.evaluate(() => typeof window.RTCPeerConnection), 'function', 'native WebRTC is available before the guard');
  await unguardedPage.close();

  const page = await browser.newPage();
  await disablePageWebRtc(page);
  const response = await page.goto('http://public.test:' + publicPort + '/redirect', {
    waitUntil: 'domcontentloaded',
    timeout: 15_000,
  });

  assert.ok(response, 'navigation must return the proxy response');
  assert.equal(response.status(), 403, 'proxy must reject the redirect destination');
  assert.equal(publicHits, 1, 'only the controlled public endpoint may receive a request');
  assert.equal(privateHits, 0, 'loopback/private endpoint must receive zero requests');
  assert.deepEqual(resolvedHosts, ['public.test'], 'Chromium must not resolve or open the private redirect target');
  assert.deepEqual(
    await page.evaluate(() => {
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
  await page.evaluate(() => new Promise((resolve) => {
    const frame = document.createElement('iframe');
    frame.srcdoc = '<!doctype html><p>guarded child frame</p>';
    frame.addEventListener('load', () => resolve(true), { once: true });
    document.body.append(frame);
  }));
  const childFrame = page.frames().find((frame) => frame !== page.mainFrame());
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
    const blocked = await page.goto(target, { waitUntil: 'domcontentloaded', timeout: 15_000 });
    assert.ok(blocked, 'Chromium must receive a proxy response for ' + target);
    assert.equal(blocked.status(), 403, 'proxy must reject direct loopback navigation: ' + target);
  }

  assert.equal(privateHits, 0, 'IPv4, IPv6 and localhost endpoints must receive zero requests');
});
