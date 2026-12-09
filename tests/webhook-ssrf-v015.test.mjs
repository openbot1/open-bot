/**
 * Tests cho v0.15 item 8 — chặn SSRF ở webhook + cảnh báo gửi không ký
 * mỗi lần gửi (M5 audit).
 * (packages/core/src/api/webhooks.ts)
 *
 * Không gọi mạng thật cho public targets: DNS và request transport được inject;
 * server
 * local chỉ dùng cho trường hợp opt-in `allowInternalUrls: true`.
 * Chạy sau khi build core:
 *   npm run build --workspace=@open-bot/core
 *   node --test tests/webhook-ssrf-v015.test.mjs
 */
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as http from 'node:http';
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

test('webhook ssrf: dispatch pins the validated DNS answer instead of resolving again', async () => {
  const dir = makeTempDir();
  let lookupCalls = 0;
  let pinnedAddresses;
  const d = new WebhookDispatcher({
    storePath: path.join(dir, 'webhooks.json'),
    hmacSecret: 'secret-test',
    lookupFn: async () => {
      lookupCalls += 1;
      return lookupCalls === 1
        ? [{ address: '93.184.216.34' }]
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
      return { ok: true, status: 200 };
    },
  });
  d.add('https://public.example/hook', ['run.done']);

  const results = await d.dispatch(EVENT);
  assert.equal(results.length, 1);
  assert.equal(results[0].ok, true);
  assert.equal(lookupCalls, 1, 'the hostname must be resolved once per delivery');
  assert.deepEqual(pinnedAddresses, [{ address: '93.184.216.34', family: 4 }]);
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
