import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const v1 = readFileSync(new URL('../packages/tools/src/browserAutomation.ts', import.meta.url), 'utf8');
const v2 = readFileSync(new URL('../packages/tools/src/browserV2/driverV2.ts', import.meta.url), 'utf8');
const proxy = readFileSync(new URL('../packages/tools/src/browserNetworkProxy.ts', import.meta.url), 'utf8');

test('Browser v1 and v2 launch Chromium only through the mandatory SSRF proxy', () => {
  for (const [name, source] of [['v1', v1], ['v2', v2]]) {
    assert.match(source, /startBrowserEgressProxy/);
    assert.ok(source.includes('disablePageWebRtc(page)'), name + ' must disable WebRTC before page scripts execute');
    assert.match(source, /proxy:\s*\{\s*server:\s*egressProxy\.server,\s*bypass:\s*'<-loopback>'\s*\}/);
    assert.match(source, /--disable-quic/);
    assert.match(source, /--host-resolver-rules=MAP \* ~NOTFOUND,EXCLUDE 127\.0\.0\.1/);
    assert.match(source, /--force-webrtc-ip-handling-policy=disable_non_proxied_udp/);
    assert.match(source, /allowLocalUrls:\s*(?:opts|this\.opts)\.allowLocalUrls/);
    assert.match(source, /nat64Prefixes:\s*(?:opts|this\.opts)\.nat64Prefixes/);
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
  assert.match(v1, /nat64Prefixes: opts\.nat64Prefixes \?\? getConfiguredNat64Prefixes\(\)/);
  assert.match(v2, /nat64Prefixes: opts\.nat64Prefixes \?\? getConfiguredNat64Prefixes\(\)/);
});
