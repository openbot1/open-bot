/**
 * Tests cho v0.15 item 8 — chặn SSRF ở webhook + cảnh báo gửi không ký
 * mỗi lần gửi (M5 audit).
 * (packages/core/src/api/webhooks.ts)
 *
 * Không gọi public network: DNS public được inject; native Node HTTP(S) dùng
 * TLS/HTTP fixture loopback qua Agent chỉ dành cho test. Các case khác vẫn có
 * requestFn test seam; allowInternalUrls có fixture loopback riêng.
 * Chạy sau khi build core:
 *   npm run build --workspace=@open-bot/core
 *   node --test tests/webhook-ssrf-v015.test.mjs
 */
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as https from 'node:https';
import * as tls from 'node:tls';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  WebhookDispatcher,
  assertWebhookUrlPublic,
  isPrivateIp,
  verifyWebhookSignature,
} from '../packages/core/dist/api/webhooks.js';

const realWarn = console.warn;
afterEach(() => {
  console.warn = realWarn;
});

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-webhook-v015-'));
}

/** Bắt console.warn vào mảng, trả hàm khôi phục. */
function captureWarnings() {
  const warnings = [];
  console.warn = (...args) => { warnings.push(args.join(' ')); };
  return warnings;
}

const fakeLookup = (mapping) => async (hostname) => {
  if (!(hostname in mapping)) throw new Error(`ENOTFOUND ${hostname}`);
  return mapping[hostname].map((address) => ({ address }));
};

function makeNat64Address(prefixLength, ipv4) {
  const prefixGroups = [0x2001, 0x4860, 0x0100, 0, 0, 0, 0, 0];
  let value = prefixGroups.reduce((result, group) => (result << 16n) | BigInt(group), 0n);
  value &= ((1n << BigInt(prefixLength)) - 1n) << BigInt(128 - prefixLength);
  const octets = ipv4.split('.').map(Number);
  const v4 = octets.reduce((result, octet) => (result << 8n) | BigInt(octet), 0n);
  if (prefixLength === 96) value |= v4;
  else {
    const highBits = 64 - prefixLength;
    const lowBits = 32 - highBits;
    const high = v4 >> BigInt(lowBits);
    const lowMask = lowBits === 0 ? 0n : (1n << BigInt(lowBits)) - 1n;
    const low = v4 & lowMask;
    value |= high << 64n;
    if (lowBits > 0) value |= low << BigInt(128 - (72 + lowBits));
  }
  return Array.from({ length: 8 }, (_, index) =>
    ((value >> BigInt((7 - index) * 16)) & 0xffffn).toString(16),
  ).join(':');
}

function makeNat64Prefix(prefixLength) {
  return makeNat64Address(prefixLength, '0.0.0.0') + '/' + prefixLength;
}

const EVENT = {
  kind: 'run.done',
  at: '2026-11-09T00:00:00.000Z',
  data: { botId: 'bot-1', runId: 'r1', text: 'xong' },
};

// ---------------------------------------------------------------------------
// isPrivateIp (shared from packages/core/src/egress/policy.ts)
// ---------------------------------------------------------------------------

test('webhook ssrf: isPrivateIp chặn loopback/private/link-local/metadata, cho public qua', () => {
  for (const ip of [
    '127.0.0.1', '127.0.0.2', '10.0.0.5', '172.16.0.1', '172.31.255.255',
    '192.168.1.1', '169.254.169.254', '0.0.0.0', '100.64.0.1',
    '192.0.0.1', '192.0.0.8', '192.0.0.170', '192.0.0.171', '192.0.2.1', '192.88.99.1', '192.88.99.2', '198.18.0.1', '198.19.255.254', '198.51.100.2', '203.0.113.3', '224.0.0.1',
    '::1', '::', 'fe80::1', 'fd00::1', 'ff02::1',
    '::ffff:127.0.0.1', '::ffff:10.0.0.1', '::ffff:169.254.169.254',
    '::ffff:7f00:1', '0:0:0:0:0:ffff:7f00:1', '::ffff:a00:5',
    '64:ff9b::a00:1', '64:ff9b::a9fe:a9fe', '64:ff9b::169.254.169.254', '64:ff9b:1::a9fe:a9fe',
    '2002:a00:1::', '2002:a9fe:a9fe::', '2002:808:808::', '::a00:1',
     'fec0::1', '100::1', '2001::1', '2001:2:1::1', '2001:5::1', '2001:1f::1', '2001:40::1', '2001:db8::1', '3fff::1', '1000::1', '4000::1',
  ]) {
    assert.equal(isPrivateIp(ip), true, `${ip} phải bị chặn`);
  }
  for (const ip of [
    '192.0.0.9', '192.0.0.10', '8.8.8.8', '1.1.1.1', '93.184.216.34', '172.15.255.255', '172.32.0.1', '198.17.255.255', '198.20.0.1',
    '2001:4860:4860::8888', '2606:4700:4700::1111',
    '2001:1::1', '2001:1::2', '2001:1::3', '2001:3::1', '2001:4:112::1', '2001:20::1', '2001:2f:abcd::1', '2001:30::1', '2001:3f:abcd::1',
    '64:ff9b::808:808', '::ffff:808:808',
  ]) {
    assert.equal(isPrivateIp(ip), false, `${ip} là public, phải cho qua`);
  }
});

// ---------------------------------------------------------------------------
// assertWebhookUrlPublic (lookup inject fake)
// ---------------------------------------------------------------------------



test('webhook SSRF rejects root-dotted localhost names before registration or DNS resolution', async () => {
  const dir = makeTempDir();
  let lookupCalls = 0;
  try {
    const dispatcher = new WebhookDispatcher({ storePath: path.join(dir, 'webhooks.json') });
    for (const hostname of ['localhost.', 'sub.localhost.']) {
      const url = 'http://' + hostname + '/hook';
      assert.throws(() => dispatcher.add(url, ['run.done']), /host nội bộ.*localhost/i, hostname);
      await assert.rejects(
        assertWebhookUrlPublic(url, {
          lookupFn: async () => {
            lookupCalls += 1;
            return [{ address: '93.184.216.34' }];
          },
        }),
        /host nội bộ.*localhost/i,
        hostname,
      );
    }
    assert.deepEqual(dispatcher.list(), [], 'root-dotted localhost destinations must not be persisted');
    assert.equal(lookupCalls, 0, 'root-dotted localhost names must be rejected before DNS');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});


test('webhook ssrf: assertWebhookUrlPublic chặn IP literal nội bộ + localhost, cho public qua', async () => {
  for (const url of [
    'http://127.0.0.1:11434/api/tags',
    'http://127.0.0.1/v1/health',
    'http://169.254.169.254/latest/meta-data/',
    'http://10.0.0.5/admin',
    'http://192.168.1.1/',
    'http://[::1]/',
    'http://localhost:3000/',
    'http://foo.localhost/',
  ]) {
    await assert.rejects(() => assertWebhookUrlPublic(url), /Chặn SSRF/, `${url} phải bị chặn`);
  }
  const ok = await assertWebhookUrlPublic('https://93.184.216.34/page', {
    lookupFn: fakeLookup({}),
  });
  assert.equal(ok.hostname, '93.184.216.34');
});

test('webhook ssrf: assertWebhookUrlPublic chặn tên miền resolve ra IP nội bộ (kể cả chỉ 1 trong nhiều IP)', async () => {
  const lookup = fakeLookup({
    'internal.example': ['10.0.0.5'],
    'mixed.example': ['93.184.216.34', '192.168.1.1'],
    'public.example': ['93.184.216.34'],
  });
  await assert.rejects(
    () => assertWebhookUrlPublic('https://internal.example/hook', { lookupFn: lookup }),
    /Chặn SSRF.*10\.0\.0\.5/,
  );
  await assert.rejects(
    () => assertWebhookUrlPublic('https://mixed.example/hook', { lookupFn: lookup }),
    /Chặn SSRF.*192\.168\.1\.1/,
  );
  const ok = await assertWebhookUrlPublic('https://public.example/hook', { lookupFn: lookup });
  assert.equal(ok.hostname, 'public.example');
  // DNS resolve lỗi → chặn luôn (fail closed).
  await assert.rejects(
    () => assertWebhookUrlPublic('https://khong-co-that.example/hook', { lookupFn: lookup }),
    /Chặn SSRF.*không resolve được/,
  );
});

// ---------------------------------------------------------------------------
// add() — chặn lúc đăng ký
// ---------------------------------------------------------------------------

test('webhook ssrf: reject embedded URL credentials before persistence, DNS, or transport even with internal opt-in', async () => {
  const dir = makeTempDir();
  const storePath = path.join(dir, 'webhooks.json');
  const urls = [
    'https://user:password@93.184.216.34/hook',
    'https://user@93.184.216.34/hook',
    'https://:password@93.184.216.34/hook',
  ];
  let lookupCalls = 0;
  let requestCalls = 0;
  const options = {
    storePath,
    allowInternalUrls: true,
    lookupFn: async () => {
      lookupCalls += 1;
      return [{ address: '93.184.216.34' }];
    },
    requestFn: async () => {
      requestCalls += 1;
      return { ok: true, status: 204 };
    },
  };

  try {
    const dispatcher = new WebhookDispatcher(options);
    for (const url of urls) {
      assert.throws(() => dispatcher.add(url, ['run.done']), /embedded credentials/i);
      await assert.rejects(
        () => assertWebhookUrlPublic(url, { allowInternalUrls: true, lookupFn: options.lookupFn }),
        /embedded credentials/i,
      );
    }
    assert.deepEqual(dispatcher.list(), [], 'credentialed registrations must not be persisted');
    assert.equal(fs.existsSync(storePath), false);
    assert.equal(lookupCalls, 0, 'userinfo must be rejected before DNS resolution');

    // A legacy/manually edited store must not reactivate URL credentials either.
    fs.writeFileSync(storePath, JSON.stringify({
      version: 1,
      webhooks: urls.map((url, index) => ({ id: `credential-${index}`, url, events: ['run.done'] })),
    }), 'utf8');
    const restored = new WebhookDispatcher(options);
    assert.deepEqual(restored.list(), [], 'credentialed entries must be skipped during store loading');
    assert.deepEqual(await restored.dispatch(EVENT), [], 'credentialed legacy entries must never reach delivery');
    assert.equal(lookupCalls, 0);
    assert.equal(requestCalls, 0, 'no transport may be opened for an embedded credential URL');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
test('webhook ssrf: add() từ chối URL nội bộ mặc định, cho qua khi allowInternalUrls: true', () => {
  const dir = makeTempDir();
  const d = new WebhookDispatcher({ storePath: path.join(dir, 'webhooks.json') });
  assert.throws(() => d.add('http://127.0.0.1:9/hook', ['run.done']), /Chặn SSRF/);
  assert.throws(() => d.add('http://169.254.169.254/latest/', ['run.done']), /Chặn SSRF/);
  assert.throws(() => d.add('http://localhost:3000/hook', ['run.done']), /Chặn SSRF/);
  assert.throws(() => d.add('http://10.0.0.5/hook', ['run.done']), /Chặn SSRF/);
  assert.deepEqual(d.list(), [], 'không có webhook nội bộ nào được đăng ký');

  // URL public vẫn đăng ký được.
  const reg = d.add('https://93.184.216.34/hook', ['run.done']);
  assert.equal(reg.url, 'https://93.184.216.34/hook');

  // Opt-in: host biết receiver chạy local thì cho phép.
  const d2 = new WebhookDispatcher({
    storePath: path.join(dir, 'webhooks2.json'),
    allowInternalUrls: true,
  });
  const local = d2.add('http://127.0.0.1:9/hook', ['run.done']);
  assert.equal(local.url, 'http://127.0.0.1:9/hook');
});

test('webhook ssrf: loadStore bỏ entry nội bộ khi không opt-in, giữ lại khi opt-in', () => {
  const dir = makeTempDir();
  const storePath = path.join(dir, 'webhooks.json');
  fs.writeFileSync(storePath, JSON.stringify({
    version: 1,
    webhooks: [
      { id: 'w-local', url: 'http://127.0.0.1:9/hook', events: ['run.done'] },
      { id: 'w-public', url: 'https://93.184.216.34/hook', events: ['run.done'] },
    ],
  }), 'utf-8');
  assert.deepEqual(
    new WebhookDispatcher({ storePath }).list().map((w) => w.id),
    ['w-public'],
    'entry nội bộ trong store cũ bị bỏ khi nạp mà không opt-in',
  );
  assert.deepEqual(
    new WebhookDispatcher({ storePath, allowInternalUrls: true }).list().map((w) => w.id),
    ['w-local', 'w-public'],
    'opt-in thì giữ cả entry nội bộ',
  );
});

// ---------------------------------------------------------------------------
// dispatch() — chặn lúc gửi (DNS rebinding: tên miền đổi IP sau khi đăng ký)
// ---------------------------------------------------------------------------

test('webhook ssrf: reject a malformed DNS address before opening the request transport', async () => {
  const dir = makeTempDir();
  let requestCalls = 0;
  try {
    const dispatcher = new WebhookDispatcher({
      storePath: path.join(dir, 'webhooks.json'),
      hmacSecret: 'secret-test',
      lookupFn: async () => [{ address: 'not-an-ip-address' }],
      requestFn: async () => {
        requestCalls += 1;
        return { ok: true, status: 200 };
      },
    });
    dispatcher.add('https://malformed-dns.example/hook', ['run.done']);

    const results = await dispatcher.dispatch(EVENT);
    assert.equal(results.length, 1);
    assert.equal(results[0].ok, false);
    assert.match(results[0].error, /DNS answer không phải IP hợp lệ/);
    assert.equal(requestCalls, 0, 'invalid DNS answer must never reach the outbound transport');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('webhook ssrf: dispatch chặn tên miền resolve ra IP nội bộ, KHÔNG mở request', async () => {
  const warnings = captureWarnings();
  const dir = makeTempDir();
  let requestCalls = 0;
  const d = new WebhookDispatcher({
    storePath: path.join(dir, 'webhooks.json'),
    hmacSecret: 'secret-test',
    lookupFn: fakeLookup({ 'doi-ten.example': ['10.0.0.5'] }),
    requestFn: async () => {
      requestCalls += 1;
      return { ok: true, status: 200 };
    },
  });
  d.add('https://doi-ten.example/hook', ['run.done']);

  const results = await d.dispatch(EVENT);
  assert.equal(results.length, 1);
  assert.equal(results[0].ok, false);
  assert.match(results[0].error, /Chặn SSRF.*10\.0\.0\.5/);
  assert.equal(requestCalls, 0, 'bị chặn thì không được mở request');
  assert.ok(
    warnings.some((w) => w.includes('Chặn SSRF') && w.includes('doi-ten.example')),
    'phải log rõ lý do chặn',
  );
});



test('webhook ssrf: public URL helper rejects malformed operator NAT64 configuration', async () => {
  await assert.rejects(
    assertWebhookUrlPublic('https://public.example/hook', { nat64Prefixes: ['bad-prefix/96'] }),
    /Invalid operator NAT64 prefix/,
  );
});

test('webhook ssrf: dispatcher rejects malformed and unsupported operator NAT64 prefixes', () => {
  const dir = makeTempDir();
  for (const nat64Prefix of ['not-an-ip/96', '2001:db8::/128', '2001:db8::']) {
    assert.throws(
      () => new WebhookDispatcher({
        storePath: path.join(dir, 'webhooks.json'),
        nat64Prefixes: [nat64Prefix],
      }),
      /Invalid operator NAT64 prefix/,
      `reject malformed NAT64 prefix ${nat64Prefix}`,
    );
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

test('webhook ssrf: operator NAT64 prefixes block embedded private IPv4 before dispatch and at registration', async () => {
  const dir = makeTempDir();
  let requestCalls = 0;
  const d = new WebhookDispatcher({
    storePath: path.join(dir, 'webhooks.json'),
    hmacSecret: 'secret-test',
    nat64Prefixes: ['2001:4860:100::/96'],
    lookupFn: fakeLookup({ 'nat64.example': ['2001:4860:100::a9fe:a9fe'] }),
    requestFn: async () => {
      requestCalls += 1;
      return { ok: true, status: 200 };
    },
  });
  d.add('https://nat64.example/hook', ['run.done']);
  const results = await d.dispatch(EVENT);
  assert.equal(results.length, 1);
  assert.equal(results[0].ok, false);
  assert.match(results[0].error, /Chặn SSRF/);
  assert.equal(requestCalls, 0);
  assert.throws(
    () => d.add('https://[2001:4860:100::a9fe:a9fe]/hook', ['run.done']),
    /Chặn SSRF/,
  );
});

test('webhook internal opt-in still validates DNS answers and pins the actual socket lookup', async () => {
  const dir = makeTempDir();
  let lookupCalls = 0;
  let requestCalls = 0;
  let pinnedAnswers = [];
  try {
    const dispatcher = new WebhookDispatcher({
      storePath: path.join(dir, 'webhooks.json'),
      allowInternalUrls: true,
      lookupFn: async (hostname) => {
        lookupCalls += 1;
        assert.equal(hostname, 'internal.service.local');
        // The explicit opt-in permits this private answer, but must not skip
        // validation or allow the transport to perform a second DNS lookup.
        return [{ address: '10.0.0.5' }];
      },
      requestFn: async (url, options) => {
        requestCalls += 1;
        assert.equal(url.hostname, 'internal.service.local');
        assert.equal(typeof options.lookup, 'function', 'opt-in must still pin the transport lookup');
        pinnedAnswers = await new Promise((resolve, reject) => {
          options.lookup(url.hostname, { all: true }, (error, addresses) => {
            if (error) reject(error);
            else resolve(addresses);
          });
        });
        return { ok: true, status: 204 };
      },
    });
    dispatcher.add('http://internal.service.local/hook', ['run.done']);

    const results = await dispatcher.dispatch(EVENT);
    assert.equal(results.length, 1);
    assert.equal(results[0].ok, true);
    assert.equal(results[0].status, 204);
    assert.equal(lookupCalls, 1, 'DNS must be resolved exactly once for the delivery');
    assert.equal(requestCalls, 1);
    assert.deepEqual(pinnedAnswers, [{ address: '10.0.0.5', family: 4 }]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('webhook internal opt-in still rejects malformed DNS answers before opening transport', async () => {
  const dir = makeTempDir();
  let requestCalls = 0;
  try {
    const dispatcher = new WebhookDispatcher({
      storePath: path.join(dir, 'webhooks.json'),
      allowInternalUrls: true,
      lookupFn: async () => [{ address: 'not-an-ip-address' }],
      requestFn: async () => {
        requestCalls += 1;
        return { ok: true, status: 204 };
      },
    });
    dispatcher.add('https://internal-opt-in.example/hook', ['run.done']);

    const results = await dispatcher.dispatch(EVENT);
    assert.equal(results.length, 1);
    assert.equal(results[0].ok, false);
    assert.match(results[0].error, /DNS answer không phải IP hợp lệ/);
    assert.equal(requestCalls, 0, 'malformed DNS answers must never reach the transport');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('webhook ssrf: dispatch pins every validated DNS answer for dual-stack fallback without resolving again', async () => {
  const dir = makeTempDir();
  let lookupCalls = 0;
  let pinnedAddresses;
  let pinnedIPv4;
  let pinnedIPv6;
  const d = new WebhookDispatcher({
    storePath: path.join(dir, 'webhooks.json'),
    hmacSecret: 'secret-test',
    lookupFn: async () => {
      lookupCalls += 1;
      return lookupCalls === 1
        ? [{ address: '93.184.216.34' }, { address: '2606:4700:4700::1111' }]
        : [{ address: '10.0.0.5' }];
    },
    requestFn: async (url, options) => {
      assert.equal(url.hostname, 'public.example');
      assert.equal(options.agent, false, 'each delivery must use a fresh socket, not a pooled pre-validation connection');
      assert.equal(typeof options.lookup, 'function', 'validated DNS answers must pin the socket lookup');
      pinnedAddresses = await new Promise((resolve, reject) => {
        options.lookup(url.hostname, { all: true }, (error, addresses) => {
          if (error) reject(error);
          else resolve(addresses);
        });
      });
      pinnedIPv4 = await new Promise((resolve, reject) => {
        options.lookup(url.hostname, { family: 4 }, (error, address, family) => {
          if (error) reject(error);
          else resolve({ address, family });
        });
      });
      pinnedIPv6 = await new Promise((resolve, reject) => {
        options.lookup(url.hostname, { family: 6 }, (error, address, family) => {
          if (error) reject(error);
          else resolve({ address, family });
        });
      });
      return { ok: true, status: 200 };
    },
  });
  d.add('https://public.example/hook', ['run.done']);

  const results = await d.dispatch(EVENT);
  assert.equal(results.length, 1);
  assert.equal(results[0].ok, true);
  assert.equal(lookupCalls, 1, 'the hostname must be resolved once per delivery; later DNS answers must not be consulted');
  assert.deepEqual(pinnedAddresses, [
    { address: '93.184.216.34', family: 4 },
    { address: '2606:4700:4700::1111', family: 6 },
  ]);
  assert.deepEqual(pinnedIPv4, { address: '93.184.216.34', family: 4 });
  assert.deepEqual(pinnedIPv6, { address: '2606:4700:4700::1111', family: 6 });
});

test('webhook ssrf: dispatch tới tên miền public vẫn gửi được (lookup fake)', async () => {
  const dir = makeTempDir();
  let requestCalls = 0;
  const d = new WebhookDispatcher({
    storePath: path.join(dir, 'webhooks.json'),
    hmacSecret: 'secret-test',
    lookupFn: fakeLookup({ 'public.example': ['93.184.216.34'] }),
    requestFn: async () => {
      requestCalls += 1;
      return { ok: true, status: 200 };
    },
  });
  d.add('https://public.example/hook', ['run.done']);
  const results = await d.dispatch(EVENT);
  assert.equal(results[0].ok, true);
  assert.equal(requestCalls, 1);
});

test('webhook ssrf: dispatch does not follow a redirect to a private destination', async () => {
  let redirectRequests = 0;
  let privateRequests = 0;
  const privateTarget = http.createServer((_req, res) => {
    privateRequests += 1;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{}');
  });
  await new Promise((resolve) => privateTarget.listen(0, '127.0.0.1', resolve));
  const privatePort = privateTarget.address().port;

  const publicEndpoint = http.createServer((_req, res) => {
    redirectRequests += 1;
    res.writeHead(302, {
      Location: `http://127.0.0.1:${privatePort}/metadata`,
    });
    res.end('redirect');
  });
  await new Promise((resolve) => publicEndpoint.listen(0, '127.0.0.1', resolve));
  const publicPort = publicEndpoint.address().port;

  try {
    const dir = makeTempDir();
    // This test opts into loopback only for the initial local test server.
    // The production behavior under test is that Fetch must not follow its
    // redirect to the second (private) server.
    const d = new WebhookDispatcher({
      storePath: path.join(dir, 'webhooks.json'),
      hmacSecret: 'secret-test',
      allowInternalUrls: true,
    });
    d.add(`http://127.0.0.1:${publicPort}/hook`, ['run.done']);

    const results = await d.dispatch(EVENT);
    assert.equal(results.length, 1);
    assert.equal(results[0].ok, false, 'a redirect response is not a successful delivery');
    assert.equal(results[0].status, 302, 'report the redirect status without following it');
    assert.equal(redirectRequests, 1, 'the registered endpoint receives the POST once');
    assert.equal(privateRequests, 0, 'the private redirect target must never receive a request');
  } finally {
    await new Promise((resolve) => publicEndpoint.close(resolve));
    await new Promise((resolve) => privateTarget.close(resolve));
  }
});

// ---------------------------------------------------------------------------
// Opt-in allowInternalUrls: webhook local vẫn chạy như cũ
// ---------------------------------------------------------------------------

test('webhook ssrf: allowInternalUrls: true — dispatch tới mock server local vẫn chạy như cũ', async () => {
  const received = [];
  const mock = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      received.push(JSON.parse(body));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{}');
    });
  });
  await new Promise((r) => mock.listen(0, '127.0.0.1', r));
  const port = mock.address().port;
  try {
    const dir = makeTempDir();
    const d = new WebhookDispatcher({
      storePath: path.join(dir, 'webhooks.json'),
      hmacSecret: 'secret-test',
      allowInternalUrls: true,
    });
    d.add(`http://127.0.0.1:${port}/hook`, ['run.done']);
    const results = await d.dispatch(EVENT);
    assert.equal(results[0].ok, true);
    assert.equal(results[0].status, 200);
    assert.equal(received.length, 1);
    assert.deepEqual(received[0], EVENT, 'payload không đổi shape');
  } finally {
    await new Promise((r) => mock.close(r));
  }
});

// ---------------------------------------------------------------------------
// (b) Gửi không ký: cảnh báo MỖI lần gửi, payload không đổi shape
// ---------------------------------------------------------------------------

test('webhook unsigned: mỗi lần gửi không ký đều cảnh báo rõ URL, payload không thêm field signed', async () => {
  const warnings = captureWarnings();
  const received = [];
  const mock = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      received.push({ signature: req.headers['x-open-bot-signature'], body: JSON.parse(body) });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{}');
    });
  });
  await new Promise((r) => mock.listen(0, '127.0.0.1', r));
  const port = mock.address().port;
  try {
    const dir = makeTempDir();
    const d = new WebhookDispatcher({
      storePath: path.join(dir, 'webhooks.json'),
      allowInternalUrls: true,
    });
    assert.equal(d.isSigning, false);
    const url = `http://127.0.0.1:${port}/hook`;
    d.add(url, ['run.done']);

    const results = await Promise.all([d.dispatch(EVENT), d.dispatch(EVENT)]);
    assert.ok(results.flat().every((r) => r.ok), 'thiếu secret vẫn gửi được (không crash, không bắt buộc ký)');
    assert.equal(received.length, 2);
    assert.equal(received[0].signature, undefined);
    assert.equal(received[1].signature, undefined);
    // Payload giữ nguyên shape cũ — không thêm field `signed`.
    assert.deepEqual(received[0].body, EVENT);
    assert.deepEqual(received[1].body, EVENT);
    // Cảnh báo MỖI lần gửi (không còn "một lần rồi thôi"), ghi rõ URL.
    const unsignedWarnings = warnings.filter((w) => w.includes('KHÔNG ký HMAC'));
    assert.equal(unsignedWarnings.length, 2, `phải cảnh báo 2 lần (mỗi lần gửi), thấy ${unsignedWarnings.length}`);
    assert.ok(unsignedWarnings.every((w) => w.includes(url)), 'cảnh báo phải ghi rõ URL webhook');
    assert.ok(unsignedWarnings.every((w) => w.includes('giả mạo')), 'cảnh báo phải nói rõ nguy cơ giả mạo');
  } finally {
    await new Promise((r) => mock.close(r));
  }
});

test('webhook unsigned: có secret thì gửi có ký và KHÔNG cảnh báo unsigned', async () => {
  const warnings = captureWarnings();
  const received = [];
  const mock = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      received.push({ signature: req.headers['x-open-bot-signature'], body });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{}');
    });
  });
  await new Promise((r) => mock.listen(0, '127.0.0.1', r));
  const port = mock.address().port;
  try {
    const dir = makeTempDir();
    const d = new WebhookDispatcher({
      storePath: path.join(dir, 'webhooks.json'),
      hmacSecret: 'secret-test',
      allowInternalUrls: true,
    });
    d.add(`http://127.0.0.1:${port}/hook`, ['run.done']);
    const results = await d.dispatch(EVENT);
    assert.equal(results[0].ok, true);
    assert.match(received[0].signature, /^sha256=[0-9a-f]{64}$/);
    assert.equal(
      warnings.filter((w) => w.includes('KHÔNG ký HMAC')).length,
      0,
      'gửi có ký thì không cảnh báo unsigned',
    );
  } finally {
    await new Promise((r) => mock.close(r));
  }
});

// ---------------------------------------------------------------------------
// approval.needed data minimization (M5)
// ---------------------------------------------------------------------------

test('webhook approval.needed: omits tool arguments before sending and signs the minimized body', async () => {
  const received = [];
  const dir = makeTempDir();
  const d = new WebhookDispatcher({
    storePath: path.join(dir, 'webhooks.json'),
    hmacSecret: 'secret-test',
    allowInternalUrls: true,
    requestFn: async (_url, options) => {
      received.push({
        body: options.body,
        signature: options.headers['X-Open-Bot-Signature'],
        timestamp: options.headers['X-Open-Bot-Timestamp'],
      });
      return { ok: true, status: 200 };
    },
  });
  d.add('http://127.0.0.1:8080/hook', ['approval.needed']);

  const sensitiveArgs = {
    path: '/workspace/private.txt',
    content: 'DO_NOT_SEND_FILE_CONTENT_7d9a',
    apiKey: 'DO_NOT_SEND_TOKEN_31c2',
  };
  const event = {
    kind: 'approval.needed',
    at: '2026-11-22T01:00:00.000Z',
    data: {
      botId: 'bot-1',
      callId: 'call-1',
      call: {
        id: 'call-1',
        name: 'write_file',
        args: sensitiveArgs,
        input: 'DO_NOT_SEND_RAW_INPUT_91af',
      },
      argsSummary: 'DO_NOT_SEND_SUMMARY_8be1',
      extra: 'DO_NOT_SEND_EXTRA_2f10',
    },
    privateMetadata: 'DO_NOT_SEND_TOP_LEVEL_5f71',
  };

  const results = await d.dispatch(event);
  assert.equal(results.length, 1);
  assert.equal(results[0].ok, true);
  assert.equal(received.length, 1);

  const sent = JSON.parse(received[0].body);
  assert.deepEqual(sent, {
    kind: 'approval.needed',
    at: event.at,
    data: {
      botId: 'bot-1',
      callId: 'call-1',
      call: { name: 'write_file' },
    },
  });
  for (const secret of [
    'DO_NOT_SEND_FILE_CONTENT_7d9a',
    'DO_NOT_SEND_TOKEN_31c2',
    'DO_NOT_SEND_RAW_INPUT_91af',
    'DO_NOT_SEND_SUMMARY_8be1',
    'DO_NOT_SEND_EXTRA_2f10',
    'DO_NOT_SEND_TOP_LEVEL_5f71',
    '/workspace/private.txt',
  ]) {
    assert.equal(received[0].body.includes(secret), false, `outbound body leaked ${secret}`);
  }

  assert.equal(event.data.call.args, sensitiveArgs, 'internal event must not be mutated');
  assert.equal(event.data.call.args.content, 'DO_NOT_SEND_FILE_CONTENT_7d9a');
  assert.ok(
    verifyWebhookSignature(
      'secret-test',
      Number(received[0].timestamp),
      received[0].body,
      received[0].signature,
    ),
    'HMAC must authenticate the exact minimized body sent over the wire',
  );

  // Even a malformed array payload must not fall back to raw serialization.
  const malformed = {
    kind: 'approval.needed',
    at: event.at,
    data: ['DO_NOT_SEND_ARRAY_DATA_0ad4'],
  };
  const malformedResults = await d.dispatch(malformed);
  assert.equal(malformedResults.length, 1);
  assert.equal(malformedResults[0].ok, true);
  assert.deepEqual(JSON.parse(received[1].body), {
    kind: 'approval.needed',
    at: event.at,
    data: {},
  });
  assert.equal(received[1].body.includes('DO_NOT_SEND_ARRAY_DATA_0ad4'), false);
});



test('webhook SSRF loads operator NAT64 prefixes from environment by default', async () => {
  const original = process.env.OPEN_BOT_NAT64_PREFIXES;
  const dir = makeTempDir();
  try {
    process.env.OPEN_BOT_NAT64_PREFIXES = '2001:4860:100::/96';
    const dispatcher = new WebhookDispatcher({ storePath: path.join(dir, 'webhooks.json'), nat64Prefixes: [] });
    assert.throws(
      () => dispatcher.add('https://[2001:4860:100::a9fe:a9fe]/hook', ['run.done']),
      /Chặn SSRF/,
      'registration must reject an embedded metadata IPv4 without per-instance NAT64 options',
    );
    await assert.rejects(
      assertWebhookUrlPublic('https://nat64.example/hook', {
        nat64Prefixes: [],
        lookupFn: fakeLookup({ 'nat64.example': ['2001:4860:100::a9fe:a9fe'] }),
      }),
      /Chặn SSRF/,
      'DNS validation must reject an embedded metadata IPv4 without per-call NAT64 options',
    );
    assert.equal(isPrivateIp('2001:4860:100::5db8:d822'), false, 'a public embedded IPv4 remains public');
    process.env.OPEN_BOT_NAT64_PREFIXES = 'malformed';
    assert.throws(
      () => new WebhookDispatcher({ storePath: path.join(dir, 'invalid.json') }),
      /Invalid OPEN_BOT_NAT64_PREFIXES/,
      'malformed global NAT64 config must fail closed at dispatcher construction',
    );
  } finally {
    if (original === undefined) delete process.env.OPEN_BOT_NAT64_PREFIXES;
    else process.env.OPEN_BOT_NAT64_PREFIXES = original;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});


test('webhook ssrf: shared RFC 6052 NAT64 policy is enforced at registration and delivery for all allowed prefix lengths', async () => {
  for (const prefixLength of [32, 40, 48, 56, 64, 96]) {
    const prefix = makeNat64Prefix(prefixLength);
    const metadataAddress = makeNat64Address(prefixLength, '169.254.169.254');
    const publicAddress = makeNat64Address(prefixLength, '8.8.8.8');
    const dir = makeTempDir();
    let requestCalls = 0;
    try {
      const dispatcher = new WebhookDispatcher({
        storePath: path.join(dir, 'webhooks.json'),
        hmacSecret: 'secret-test',
        nat64Prefixes: [prefix],
        lookupFn: async (hostname) => {
          assert.equal(hostname, 'nat64-' + prefixLength + '.example');
          return [{ address: metadataAddress }];
        },
        requestFn: async () => {
          requestCalls += 1;
          return { ok: true, status: 200 };
        },
      });
      dispatcher.add('https://nat64-' + prefixLength + '.example/hook', ['run.done']);
      const results = await dispatcher.dispatch(EVENT);
      assert.equal(results.length, 1, prefix);
      assert.equal(results[0].ok, false, prefix + ' metadata destination must be rejected at delivery');
      assert.match(results[0].error, /Chặn SSRF/, prefix);
      assert.equal(requestCalls, 0, prefix + ' must not reach the HTTP transport');
      assert.throws(
        () => dispatcher.add('https://[' + metadataAddress + ']/hook', ['run.done']),
        /Chặn SSRF/,
        prefix + ' metadata literal must be rejected at registration',
      );
      await assertWebhookUrlPublic(
        'https://[' + publicAddress + ']/hook',
        { nat64Prefixes: [prefix] },
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});


test('webhook DNS lookup shares the delivery deadline and cannot start a late transport', async () => {
  const dir = makeTempDir();
  let releaseLookup;
  const lookupGate = new Promise((resolve) => { releaseLookup = resolve; });
  let requestCalls = 0;
  try {
    const dispatcher = new WebhookDispatcher({
      storePath: path.join(dir, 'webhooks.json'),
      hmacSecret: 'secret-test',
      timeoutMs: 25,
      lookupFn: () => lookupGate,
      requestFn: async () => {
        requestCalls += 1;
        return { ok: true, status: 200 };
      },
    });
    dispatcher.add('https://stalled-dns.example/hook', ['run.done']);

    const startedAt = Date.now();
    const results = await dispatcher.dispatch(EVENT);
    assert.equal(results.length, 1);
    assert.equal(results[0].ok, false);
    assert.match(results[0].error, /Webhook delivery timed out after 25 ms/);
    assert.ok(Date.now() - startedAt < 1_000, 'DNS wait must obey the delivery deadline');

    releaseLookup([{ address: '93.184.216.34' }]);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(requestCalls, 0, 'a late DNS answer must not start an HTTP transport');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('webhook SSRF: exported URL helper bounds stalled DNS and ignores a late resolver result', async () => {
  let releaseLookup;
  const lookupGate = new Promise((resolve) => { releaseLookup = resolve; });
  const startedAt = Date.now();

  await assert.rejects(
    assertWebhookUrlPublic('https://stalled-helper.example/hook', {
      dnsTimeoutMs: 25,
      lookupFn: () => lookupGate,
    }),
    /DNS lookup "stalled-helper.example" timed out after 25 ms/,
  );
  assert.ok(Date.now() - startedAt < 1_000, 'the exported helper must not wait indefinitely for DNS');

  // The resolver itself may not be cancellable; a late answer must not
  // change the already-rejected validation result or trigger a transport.
  releaseLookup([{ address: '93.184.216.34' }]);
  await new Promise((resolve) => setImmediate(resolve));
});


test('webhook native HTTP transport aborts a stalled response at the delivery deadline', { timeout: 5_000 }, async () => {
  let requestReceivedResolve;
  const requestReceived = new Promise((resolve) => { requestReceivedResolve = resolve; });
  let responseClosedResolve;
  const responseClosed = new Promise((resolve) => { responseClosedResolve = resolve; });
  let requestCount = 0;
  const server = http.createServer((_request, response) => {
    requestCount += 1;
    response.once('close', responseClosedResolve);
    requestReceivedResolve();
    // Deliberately never send response headers: the production HTTP client
    // must abort this in-flight socket when its shared delivery deadline ends.
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  const dir = makeTempDir();
  try {
    const port = server.address().port;
    const dispatcher = new WebhookDispatcher({
      storePath: path.join(dir, 'webhooks.json'),
      hmacSecret: 'secret-test',
      allowInternalUrls: true,
      timeoutMs: 100,
    });
    dispatcher.add('http://127.0.0.1:' + port + '/stalled', ['run.done']);

    const startedAt = Date.now();
    const dispatchPromise = dispatcher.dispatch(EVENT);
    await requestReceived;
    const results = await dispatchPromise;

    assert.equal(results.length, 1);
    assert.equal(results[0].ok, false);
    assert.match(results[0].error, /Webhook delivery timed out after 100 ms/);
    assert.equal(requestCount, 1, 'the real Node HTTP transport reached the local endpoint once');
    assert.ok(Date.now() - startedAt < 1_500, 'delivery must return within its deadline plus scheduling margin');

    let closeTimer;
    try {
      await Promise.race([
        responseClosed,
        new Promise((_, reject) => {
          closeTimer = setTimeout(() => reject(new Error('HTTP server did not observe client abort.')), 1_000);
        }),
      ]);
    } finally {
      clearTimeout(closeTimer);
    }
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(() => resolve()));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});



const WEBHOOK_TLS_CERT = "-----BEGIN CERTIFICATE-----\nMIIDJTCCAg2gAwIBAgIUa8QmRqdEgHAUclX+605pqoKtS88wDQYJKoZIhvcNAQEL\nBQAwFjEUMBIGA1UEAwwLdHVubmVsLnRlc3QwHhcNMjYxMjA5MDk0NjQzWhcNMzYx\nMjA2MDk0NjQzWjAWMRQwEgYDVQQDDAt0dW5uZWwudGVzdDCCASIwDQYJKoZIhvcN\nAQEBBQADggEPADCCAQoCggEBAL3V5VytVkny3iLTQjGGrBF5Ff/Y29QOKGRPNngH\nHL4pw/+sHqrK0cFQmN73Dx2gqhFS0pWZ1BPn6XhKc7Z83ixbY1AdrkmTp5TLbv72\nwGy5kvK/Ps/l8IU2MzsJAP4UIwBoMBzKFS+vULaH1oy6oItCHOg3CjfLUY6gzK7H\nU7NrGvNsY5TBmRDUCBkFkJA1uXHxNDtqD7TOqRrX7YWQxDHuZMwVj6vgBiWpfXjb\nh4gF6cyM2qMDo8c+MKRB0xsDSWM+FztPVsKm3Cqi3T9Uuj4D5muHv/bAXx0Aobn5\ndp6Yz3tzTvlcjaNCp+roOp7ZDNioJIxkzlHH0LyJ9t7c24sCAwEAAaNrMGkwHQYD\nVR0OBBYEFO9Ybp42fOMqHwvLiuS4myI9a+WFMB8GA1UdIwQYMBaAFO9Ybp42fOMq\nHwvLiuS4myI9a+WFMA8GA1UdEwEB/wQFMAMBAf8wFgYDVR0RBA8wDYILdHVubmVs\nLnRlc3QwDQYJKoZIhvcNAQELBQADggEBABHc0W3Kxyfg9PVVLcJTrF8SOKcomeT4\nP/BQjNAdoEE88iHZMU4vQq0CRKnA2PbIr6X0VrEQWq54PAPBOdnu2NbBLTy77Fy4\nZ7PYIal98Y/3y9Pn870NQUdkgE3KZUq3gpm+d1fozyqjHVk+O+MBO5j1fbctZZzg\nxhev/7VNMFiUgb7GDaH4BcIXA2dCLQQ6pP1NPPsOZAGbq8JKWk6L7vb6BiTXsUYW\nWC0/OBv+jSPnJZlLfkX6yd89zF9YVpoZ721rKXQE2eboIt18YjMp5xloYHGVaq10\n8gzn9Oh43U+vwoCEwYYj/9Vl4GERnv6K3YVB94IObcjq5huM00/Cl4E=\n-----END CERTIFICATE-----";
const WEBHOOK_TLS_KEY = "-----BEGIN PRIVATE KEY-----\nMIIEvAIBADANBgkqhkiG9w0BAQEFAASCBKYwggSiAgEAAoIBAQC91eVcrVZJ8t4i\n00IxhqwReRX/2NvUDihkTzZ4Bxy+KcP/rB6qytHBUJje9w8doKoRUtKVmdQT5+l4\nSnO2fN4sW2NQHa5Jk6eUy27+9sBsuZLyvz7P5fCFNjM7CQD+FCMAaDAcyhUvr1C2\nh9aMuqCLQhzoNwo3y1GOoMyux1OzaxrzbGOUwZkQ1AgZBZCQNblx8TQ7ag+0zqka\n1+2FkMQx7mTMFY+r4AYlqX1424eIBenMjNqjA6PHPjCkQdMbA0ljPhc7T1bCptwq\not0/VLo+A+Zrh7/2wF8dAKG5+XaemM97c075XI2jQqfq6Dqe2QzYqCSMZM5Rx9C8\nifbe3NuLAgMBAAECggEAR6gPtdXwNmWol/iqictN9CKCvVp8UCUv9f04kEIPBXD6\nfO3ZfZqlZpUnvzH+0K4uw+9BchroxMLLjA5+cynbK18rs7gga8GChlXsBe3aYLAD\n2gF6kjs3ePEmkWgqqb2sIKEzWAqnyKIik2PfBqwDoc1I4Ba2kqz6kh38ZRT0cUqb\ntYPx2sXmselQN5AQE0ijvGbMQjISKXSzTrfB2wqwrU8qPU2zmthw/TJ1MClVvjVE\ns1qpoc3JKdP9FmQkBgWOX3BSJrp+xEdbcMuWW1Tq4+hwn/ZgYJzSccx1ICv0nn6F\nAgGB6je9lyxQGMxeV6LPm0fdngYXqtQb6jqmgLb94QKBgQDtZifA5NFxJwXGS7xb\nEhOUCYzBTP8k/57SALy/CWpv2lP6xZ5G2zaht8xtXyRtYRG4PoHtvwg8GiXLKrb5\nluyR7CrOnRiN3i0aVqOieaUsqizMdHSz6oZtRWP7Szk+PSxLvleV9+3Ga8tWZ28P\nzlq8NMzPd5Tha6mcabjJ4Bt5IwKBgQDMtbFXl2owu2yBFX6cV6aDUc547FLnm63q\n+h5SUt/cAqorTwz0fYBE7qU3+hsMagWnANrgrK+aWJ6LU1K8b2VsQ1Ntd+W4Xkva\ntEdYq3MYV3lr9kxab/kXIbKO/0luudmXqhUfBgKji+PHGhRxvh+Sib4j8q+e50eB\n+YultL+eeQKBgErd+JOAlfyVTeDnaZNe9AWvrVAYtC463x9jVCL7GTIFLI7dW7kE\n0QnXKQUlCBvmjOwJ6nfL0xEBPgIAiovT6O9sB2P5bxDujFLOF/TZYBnh4RbpcxR6\nVcKIK6vIYVkbeai5cm29LqNww0OQgxn8/eh0zlJvZ+hfR7IoNTqVDpT5AoGACC1x\n6ifYTB4QlY+AQUqXEkPgVaBLJ4lmhy56q5s36hgJKDW+NL4Ws6o822GYVwSdOTCl\njbgYQ7gqjTJE6dYhXRPLb2IMwTKzIQd2miovLNfBt/hc0HgMoUntUh0Ml+nAsXhP\n469fx5y8+qUmD+0iYb4y5Ei7j0N57c1EMNhplzECgYA2f8wXyqGLZxyjO85hFU/0\nv9h9/uC8Mmo8rdTJiUrldZMf/OyxAV0QAOB2Gj9AbREu/yD74Wli51UFtY9qKJtO\nF4nVotCGkJVCQRZ98cigOGKvgzmaMSV+UjdV5m5BTtKyX/IVRN+gB5S7X2jSLDPL\nWz+m19/yjYGbAhetu80Eyg==\n-----END PRIVATE KEY-----";

test('webhook native HTTPS transport pins DNS while preserving SNI and strict CA/SAN validation', async () => {
  const serverNames = [];
  const requestHosts = [];
  const webhookTlsContext = tls.createSecureContext({ key: WEBHOOK_TLS_KEY, cert: WEBHOOK_TLS_CERT });
  let privateRedirectHits = 0;
  const privateServer = http.createServer((_request, response) => {
    privateRedirectHits += 1;
    response.writeHead(200, { connection: 'close' });
    response.end('private redirect target must not be reached');
  });
  await new Promise((resolve, reject) => {
    privateServer.once('error', reject);
    privateServer.listen(0, '127.0.0.1', resolve);
  });
  const privatePort = privateServer.address().port;
  const server = https.createServer(
    {
      key: WEBHOOK_TLS_KEY,
      cert: WEBHOOK_TLS_CERT,
      SNICallback: (servername, callback) => {
        serverNames.push(servername);
        callback(null, webhookTlsContext);
      },
    },
    (request, response) => {
      requestHosts.push(request.headers.host);
      if (request.url === '/redirect') {
        response.writeHead(302, {
          location: 'http://127.0.0.1:' + privatePort + '/private',
          connection: 'close',
        });
        response.end('redirecting');
        return;
      }
      response.writeHead(204, { connection: 'close' });
      response.end();
    },
  );
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  const dir = makeTempDir();
  const port = server.address().port;
  const approvedAddress = '93.184.216.34';
  let totalLookupCalls = 0;
  let totalPinnedLookupCalls = 0;
  const pinnedAnswers = [];

  const agents = [];
  function makeDispatcher(hostname, ca, fileName) {
    // Use the production sendWebhookRequest() / https.request path. This
    // per-request Agent only routes the socket to the local TLS fixture after
    // invoking the dispatcher's pinned lookup and recording its approved IP.
    const agent = new https.Agent({
      keepAlive: false,
      ...(ca ? { ca } : {}),
    });
    agents.push(agent);
    const originalCreateConnection = agent.createConnection.bind(agent);
    agent.createConnection = (options, callback) => {
      assert.equal(options.host, hostname, 'Node HTTPS Agent retains the URL hostname');
      assert.equal(typeof options.lookup, 'function', 'production transport must receive the pinned socket lookup');
      const pinnedLookup = options.lookup;
      const localFixtureLookup = (requestedHost, lookupOptions, lookupCallback) => {
        totalPinnedLookupCalls += 1;
        assert.equal(requestedHost, hostname, 'socket lookup retains the original TLS hostname');
        pinnedLookup(requestedHost, lookupOptions, (error, address, family) => {
          if (error) {
            lookupCallback(error);
            return;
          }
          if (Array.isArray(address)) {
            for (const item of address) pinnedAnswers.push({ address: item.address, family: item.family });
            // Keep the validated lookup result observable, then route only this
            // isolated test socket to the controlled local TLS fixture.
            lookupCallback(null, address.map(() => ({ address: '127.0.0.1', family: 4 })));
            return;
          }
          pinnedAnswers.push({ address, family });
          lookupCallback(null, '127.0.0.1', 4);
        });
      };
      return originalCreateConnection({
        ...options,
        lookup: localFixtureLookup,
      }, callback);
    };

    return new WebhookDispatcher({
      storePath: path.join(dir, fileName + '.json'),
      hmacSecret: 'native-https-test-secret',
      lookupFn: async (requestedHost) => {
        totalLookupCalls += 1;
        assert.equal(requestedHost, hostname, 'DNS validation uses the original URL hostname');
        return [{ address: approvedAddress }];
      },
      agent,
    });
  }

  try {
    const trusted = makeDispatcher('tunnel.test', WEBHOOK_TLS_CERT, 'trusted');
    trusted.add('https://tunnel.test:' + port + '/hook', ['run.done']);
    const trustedResult = await trusted.dispatch(EVENT);
    assert.equal(trustedResult.length, 1);
    assert.equal(trustedResult[0].ok, true, 'trusted CA plus matching DNS SAN must allow HTTPS delivery');
    assert.equal(trustedResult[0].status, 204);

    const wrongName = makeDispatcher('wrong-host.test', WEBHOOK_TLS_CERT, 'wrong-name');
    wrongName.add('https://wrong-host.test:' + port + '/hook', ['run.done']);
    const wrongNameResult = await wrongName.dispatch(EVENT);
    assert.equal(wrongNameResult.length, 1);
    assert.equal(wrongNameResult[0].ok, false, 'trusted CA must not bypass a DNS SAN mismatch');
    assert.match(wrongNameResult[0].error, /certificate|hostname|altnames|match/i);

    const untrusted = makeDispatcher('tunnel.test', undefined, 'untrusted');
    untrusted.add('https://tunnel.test:' + port + '/hook', ['run.done']);
    const untrustedResult = await untrusted.dispatch(EVENT);
    assert.equal(untrustedResult.length, 1);
    assert.equal(untrustedResult[0].ok, false, 'a matching SAN must not bypass an untrusted CA');
    assert.match(untrustedResult[0].error, /certificate|self.signed|issuer|authority/i);

    const redirect = makeDispatcher('tunnel.test', WEBHOOK_TLS_CERT, 'redirect');
    redirect.add('https://tunnel.test:' + port + '/redirect', ['run.done']);
    const redirectResult = await redirect.dispatch(EVENT);
    assert.equal(redirectResult.length, 1);
    assert.equal(redirectResult[0].ok, false);
    assert.equal(redirectResult[0].status, 302, 'the native HTTP(S) transport must return the redirect rather than follow it');
    assert.equal(privateRedirectHits, 0, 'a public webhook HTTPS response must not cause an automatic private-target follow-up request');

    assert.equal(totalLookupCalls, 4, 'each hostname is resolved once per delivery');
    assert.equal(totalPinnedLookupCalls, 4, 'each native HTTPS socket uses the supplied pinned lookup');
    assert.deepEqual(
      pinnedAnswers,
      [
        { address: approvedAddress, family: 4 },
        { address: approvedAddress, family: 4 },
        { address: approvedAddress, family: 4 },
        { address: approvedAddress, family: 4 },
      ],
      'the socket lookup must see only the address set that passed SSRF validation',
    );
    assert.deepEqual(
      serverNames,
      ['tunnel.test', 'wrong-host.test', 'tunnel.test', 'tunnel.test'],
      'TLS SNI must remain bound to the original URL hostname, not the routed fixture address',
    );
    assert.deepEqual(
      requestHosts,
      ['tunnel.test:' + port, 'tunnel.test:' + port],
      'only trusted/matching and redirect-response HTTPS requests reach the public TLS fixture',
    );
  } finally {
    for (const agent of agents) agent.destroy();
    privateServer.closeAllConnections?.();
    await new Promise((resolve) => privateServer.close(resolve));
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('webhook pinned DNS lookup returns a complete callback error when no approved address matches the requested family', async () => {
  const dir = makeTempDir();
  let transportCalls = 0;
  try {
    const dispatcher = new WebhookDispatcher({
      storePath: path.join(dir, 'webhooks.json'),
      hmacSecret: 'pinned-lookup-family-test',
      lookupFn: async (hostname) => {
        assert.equal(hostname, 'family-mismatch.example');
        return [{ address: '93.184.216.34' }];
      },
      requestFn: async (_url, options) => {
        transportCalls += 1;
        assert.equal(typeof options.lookup, 'function');
        const lookupResult = await new Promise((resolve) => {
          options.lookup('family-mismatch.example', 6, (error, address, family) => {
            resolve({ error, address, family });
          });
        });
        assert.ok(lookupResult.error instanceof Error);
        assert.match(lookupResult.error.message, /No validated webhook DNS address is available for family 6/);
        assert.equal(lookupResult.address, '');
        assert.equal(lookupResult.family, 0);
        return { ok: false, status: 0 };
      },
    });
    dispatcher.add('https://family-mismatch.example/hook', ['run.done']);

    const result = await dispatcher.dispatch(EVENT);

    assert.equal(result.length, 1);
    assert.equal(result[0].ok, false);
    assert.equal(result[0].status, 0);
    assert.equal(transportCalls, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('webhook diagnostics and delivery results redact credential query values without changing the request URL', async () => {
  const dir = makeTempDir();
  const warnings = captureWarnings();
  let transportedUrl;
  const token = 'QUERY_TOKEN_MUST_NOT_LEAK';
  const apiKey = 'QUERY_API_KEY_MUST_NOT_LEAK';
  try {
    const dispatcher = new WebhookDispatcher({
      storePath: path.join(dir, 'webhooks.json'),
      lookupFn: fakeLookup({ 'public.example': ['93.184.216.34'] }),
      requestFn: async (url) => {
        transportedUrl = url;
        return { ok: true, status: 204 };
      },
    });
    dispatcher.add(
      'https://public.example/hook?token=' + token + '&api_key=' + apiKey + '&trace=visible',
      ['run.done'],
    );
    const results = await dispatcher.dispatch(EVENT);

    assert.equal(results.length, 1);
    assert.equal(results[0].ok, true);
    assert.equal(transportedUrl.searchParams.get('token'), token, 'transport must retain the configured token');
    assert.equal(transportedUrl.searchParams.get('api_key'), apiKey, 'transport must retain the configured API key');
    assert.equal(transportedUrl.searchParams.get('trace'), 'visible');
    assert.match(results[0].url, /token=%5BREDACTED%5D/);
    assert.match(results[0].url, /api_key=%5BREDACTED%5D/);
    assert.match(results[0].url, /trace=visible/);
    for (const secret of [token, apiKey]) {
      assert.ok(!results[0].url.includes(secret), 'dispatch result must not disclose query credentials');
      assert.ok(!warnings.join('\n').includes(secret), 'HMAC warning must not disclose query credentials');
    }
    assert.equal(warnings.length, 1, 'unsigned delivery warning remains visible');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('invalid webhook URL errors never echo malformed credential-bearing input', async () => {
  const dir = makeTempDir();
  const dispatcher = new WebhookDispatcher({ storePath: path.join(dir, 'webhooks.json') });
  const malformed = 'https://user:INVALID_URL_SECRET@[::1/hook?token=QUERY_SECRET';
  try {
    assert.throws(
      () => dispatcher.add(malformed, ['run.done']),
      (error) => {
        assert.ok(error instanceof Error);
        assert.doesNotMatch(error.message, /INVALID_URL_SECRET|QUERY_SECRET/);
        return true;
      },
    );
    await assert.rejects(
      assertWebhookUrlPublic(malformed),
      (error) => {
        assert.ok(error instanceof Error);
        assert.doesNotMatch(error.message, /INVALID_URL_SECRET|QUERY_SECRET/);
        return true;
      },
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});



test('webhook SSRF: every delivery re-resolves the hostname and rejects a later private DNS answer', async () => {
  const dir = makeTempDir();
  let lookupCalls = 0;
  let requestCalls = 0;
  try {
    const dispatcher = new WebhookDispatcher({
      storePath: path.join(dir, 'webhooks.json'),
      hmacSecret: 'secret-test',
      lookupFn: async (hostname) => {
        assert.equal(hostname, 'rebinding.example');
        lookupCalls += 1;
        return lookupCalls === 1
          ? [{ address: '93.184.216.34' }]
          : [{ address: '10.0.0.5' }];
      },
      requestFn: async (_url, options) => {
        requestCalls += 1;
        assert.equal(typeof options.lookup, 'function', 'the first delivery must pin its validated answer');
        const pinned = await new Promise((resolve, reject) => {
          options.lookup('rebinding.example', { all: true }, (error, addresses) => {
            if (error) reject(error);
            else resolve(addresses);
          });
        });
        assert.deepEqual(pinned, [{ address: '93.184.216.34', family: 4 }]);
        return { ok: true, status: 204 };
      },
    });
    dispatcher.add('https://rebinding.example/hook', ['run.done']);

    const first = await dispatcher.dispatch(EVENT);
    assert.equal(first.length, 1);
    assert.equal(first[0].ok, true);
    assert.equal(requestCalls, 1);

    const second = await dispatcher.dispatch(EVENT);
    assert.equal(second.length, 1);
    assert.equal(second[0].ok, false, 'a later private DNS answer must be reclassified and blocked');
    assert.ok(second[0].error.includes('10.0.0.5'));
    assert.equal(lookupCalls, 2, 'DNS must be re-resolved for each delivery, not cached across events');
    assert.equal(requestCalls, 1, 'the second delivery must be rejected before transport');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
