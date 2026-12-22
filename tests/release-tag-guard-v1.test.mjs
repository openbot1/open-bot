import test from 'node:test';
import assert from 'node:assert/strict';
import { assertReleaseTagPinned, isSupportedReleaseTag } from '../scripts/release-tag-guard.mjs';

const SOURCE = '53a07e1425bd78d802fb4d93458702030e37bfd6';
const OTHER = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const VERSION = '0.2.0';
const REPOSITORY = 'openbot1/open-bot';

function response(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

function fakeFetch(routes, calls = []) {
  return async (url, init) => {
    calls.push({ url, init });
    const pathname = new URL(url).pathname;
    if (!(pathname in routes)) return response({ message: 'not found' }, 404);
    const value = routes[pathname];
    return typeof value === 'function' ? value(url, init) : response(value);
  };
}

function options(overrides = {}) {
  return {
    repository: REPOSITORY,
    tag: 'v0.2.0',
    sourceSha: SOURCE,
    token: 'test-token',
    version: VERSION,
    fetchImpl: fakeFetch({
      '/repos/openbot1/open-bot/git/ref/tags/v0.2.0': {
        object: { type: 'commit', sha: SOURCE },
      },
    }),
    ...overrides,
  };
}

test('release-tag guard accepts a lightweight tag only when it matches root version and source SHA', async () => {
  assert.equal(isSupportedReleaseTag('v0.2.0', VERSION), true);
  assert.equal(isSupportedReleaseTag('v0.2.0-nightly.4', VERSION), true);
  assert.equal(isSupportedReleaseTag('v0.2.1', VERSION), false);
  assert.equal(isSupportedReleaseTag('v0.2.0-evil', VERSION), false);
  const result = await assertReleaseTagPinned(options());
  assert.deepEqual(result, { repository: REPOSITORY, tag: 'v0.2.0', sourceSha: SOURCE });
});

test('release-tag guard dereferences annotated tags before comparing the commit SHA', async () => {
  const calls = [];
  const fetchImpl = fakeFetch({
    '/repos/openbot1/open-bot/git/ref/tags/v0.2.0': { object: { type: 'tag', sha: 'tag-object-1' } },
    '/repos/openbot1/open-bot/git/tags/tag-object-1': { object: { type: 'tag', sha: 'tag-object-2' } },
    '/repos/openbot1/open-bot/git/tags/tag-object-2': { object: { type: 'commit', sha: SOURCE } },
  }, calls);
  await assertReleaseTagPinned(options({ fetchImpl }));
  assert.equal(calls.length, 3);
  assert.ok(calls.every((call) => call.init.headers.Authorization === 'Bearer test-token'));
});

test('release-tag guard rejects a moved tag even when its name/version is valid', async () => {
  const fetchImpl = fakeFetch({
    '/repos/openbot1/open-bot/git/ref/tags/v0.2.0': { object: { type: 'commit', sha: OTHER } },
  });
  await assert.rejects(assertReleaseTagPinned(options({ fetchImpl })), /not the approved source SHA/);
});

test('release-tag guard rejects invalid tags before making any GitHub API request', async () => {
  let calls = 0;
  const fetchImpl = async () => { calls += 1; return response({ object: { type: 'commit', sha: SOURCE } }); };
  await assert.rejects(assertReleaseTagPinned(options({ tag: 'v0.2.1', fetchImpl })), /does not match root version/);
  assert.equal(calls, 0);
});

test('release-tag guard rejects non-commit targets and excessive annotated-tag depth', async () => {
  const fetchImpl = fakeFetch({
    '/repos/openbot1/open-bot/git/ref/tags/v0.2.0': { object: { type: 'tag', sha: 'tag-0' } },
    '/repos/openbot1/open-bot/git/tags/tag-0': { object: { type: 'tag', sha: 'tag-1' } },
    '/repos/openbot1/open-bot/git/tags/tag-1': { object: { type: 'tag', sha: 'tag-2' } },
    '/repos/openbot1/open-bot/git/tags/tag-2': { object: { type: 'tag', sha: 'tag-3' } },
    '/repos/openbot1/open-bot/git/tags/tag-3': { object: { type: 'tag', sha: 'tag-4' } },
    '/repos/openbot1/open-bot/git/tags/tag-4': { object: { type: 'tag', sha: 'tag-5' } },
    '/repos/openbot1/open-bot/git/tags/tag-5': { object: { type: 'commit', sha: SOURCE } },
  });
  await assert.rejects(assertReleaseTagPinned(options({ fetchImpl })), /within five annotated-tag levels/);
});

test('release-tag guard fails closed on GitHub API errors and missing credentials', async () => {
  await assert.rejects(assertReleaseTagPinned(options({
    fetchImpl: async () => response({ message: 'server error' }, 503),
  })), /HTTP 503/);
  await assert.rejects(assertReleaseTagPinned(options({ token: '' })), /Missing GitHub token/);
});
