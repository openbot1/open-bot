import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const v1 = readFileSync(new URL('../packages/tools/src/browserAutomation.ts', import.meta.url), 'utf8');
const v2 = readFileSync(new URL('../packages/tools/src/browserV2/driverV2.ts', import.meta.url), 'utf8');
const proxy = readFileSync(new URL('../packages/tools/src/browserNetworkProxy.ts', import.meta.url), 'utf8');
const chromiumAcceptance = readFileSync(new URL('../scripts/ci/browser-ssrf-chromium.mjs', import.meta.url), 'utf8');

test('Browser v1 and v2 launch Chromium only through the mandatory SSRF proxy', () => {
  for (const [name, source] of [['v1', v1], ['v2', v2]]) {
    assert.match(source, /startBrowserEgressProxy/);
    assert.ok(source.includes('disablePageWebRtc(page)'), name + ' must disable WebRTC before page scripts execute');
    assert.match(source, /context\s*=\s*await browser\.newContext\(\{\s*proxy:\s*\{\s*server:\s*egressProxy\.server,\s*bypass:\s*'<-loopback>'\s*\},?\s*\}\s*\);?/, name + ' must set the mandatory proxy on the isolated BrowserContext');
    assert.match(source, /--disable-quic/);
    // Chromium applies host-resolver-rules to proxy CONNECT endpoint hosts too.
    // MAP * ~NOTFOUND blocks legitimate HTTPS CONNECT targets (for example tunnel.test)
    // before the mandatory egress proxy can validate and pin them. The proxy owns DNS.
    assert.doesNotMatch(source, /--host-resolver-rules/);
    assert.match(source, /--force-webrtc-ip-handling-policy=disable_non_proxied_udp/);
    assert.match(source, /allowLocalUrls:\s*(?:opts|this\.opts)\.allowLocalUrls/);
    assert.match(source, /nat64Prefixes:\s*getEffectiveNat64Prefixes\((?:opts|this\.opts)\.nat64Prefixes\)/);
    assert.match(source, /egressProxy\.close\(\)/);
  }
});


test('WebRTC browser guard disables both peer-connection APIs', () => {
  assert.match(proxy, /RTCPeerConnection/);
  assert.match(proxy, /webkitRTCPeerConnection/);
  assert.match(proxy, /configurable: false/);
  assert.match(proxy, /writable: false/);
});

test('default Browser v1 and v2 sessions load operator NAT64 prefixes', () => {
  assert.ok(v1.includes('nat64Prefixes: getEffectiveNat64Prefixes(opts.nat64Prefixes)'));
  assert.ok(v2.includes('nat64Prefixes: getEffectiveNat64Prefixes(opts.nat64Prefixes)'));
});

test('real Chromium egress acceptance covers ws, wss and zero private WebSocket hits', () => {
  assert.match(chromiumAcceptance, /new WebSocket\(url\)/);
  assert.match(chromiumAcceptance, /ws:\/\/public\.test:/);
  assert.match(chromiumAcceptance, /ws:\/\/127\.0\.0\.1:/);
  assert.match(chromiumAcceptance, /wss:\/\/tunnel\.test:/);
  assert.match(chromiumAcceptance, /publicWebSocketHits, 1/);
  assert.match(chromiumAcceptance, /privateWebSocketHits, 0/);
  assert.match(chromiumAcceptance, /secureWebSocketUpgrades, 1/);
  assert.match(proxy, /purpose: 'connect'/);
  assert.match(proxy, /purpose: 'websocket'/);
  assert.match(chromiumAcceptance, /validatedConnectAttempts >= 1/);
  assert.match(chromiumAcceptance, /validatedConnectAttempts > connectAttemptsBeforePrivateRedirect/);
  assert.match(chromiumAcceptance, /publicWsConnectAttempts\.length > 0 \|\| publicWsUpgradeAttempts > 0/);
  assert.match(
    chromiumAcceptance,
    /validatedWebSocketUpstreamAttempts,\s*websocketUpstreamAttemptsBeforeWss/,
  );
});

test('WebRTC init helper uses a structural Playwright-compatible contract', () => {
  assert.match(
    proxy,
    /export interface WebRtcInitPage\s*\{\s*addInitScript\(script: \(\) => void\): Promise<unknown>;\s*\}/,
  );
  assert.match(proxy, /disablePageWebRtc\(page: WebRtcInitPage\)/);
  assert.doesNotMatch(proxy, /import type \{ Page \} from 'playwright'/);
});
