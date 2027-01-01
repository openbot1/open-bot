import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import test from 'node:test';

const helperPath = new URL('../apps/desktop/src/renderer/components/settingsAuthLoad.ts', import.meta.url);
const built = await build({
  entryPoints: [helperPath.pathname],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  write: false,
});
const helperUrl = `data:text/javascript;base64,${Buffer.from(built.outputFiles[0].contents).toString('base64')}`;
const { runSettingsAuthLoad } = await import(helperUrl);
const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/SettingsView.tsx', import.meta.url),
  'utf8',
);

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function createHarness() {
  let request = 0;
  let mounted = true;
  const state = { profile: null, profileName: '', identities: [], providers: [], error: '', loading: false, loaded: false };
  const calls = [];
  const begin = (showLoading = true) => {
    const id = ++request;
    return runSettingsAuthLoad({
      callOpenBot: (channel, camel) => {
        const pending = deferred();
        calls.push({ id, channel, camel, ...pending });
        return pending.promise;
      },
      isCurrent: () => mounted && request === id,
      showLoading,
      authLoadError: 'Could not load auth',
      setAuthLoading: value => { state.loading = value; },
      setAuthError: value => { state.error = value; },
      setProfile: value => { state.profile = value; },
      setProfileName: value => { state.profileName = value; },
      setIdentities: value => { state.identities = value; },
      setOAuthProviders: value => { state.providers = value; },
      onIdentitiesLoaded: () => { state.loaded = true; },
    });
  };
  return { state, calls, begin, unmount: () => { mounted = false; request += 1; } };
}

test('SettingsView delegates auth state commits to the request-owned loader', () => {
  assert.match(source, /runSettingsAuthLoad\(/);
  assert.match(source, /const requestId = \+\+authRequestRef\.current/);
  assert.match(source, /authMountedRef\.current = false;\s*authRequestRef\.current \+= 1;/);
});

test('reverse-order overlapping reloads keep profile, identities, providers and loading with newest request', async () => {
  const h = createHarness();
  const older = h.begin();
  h.calls[0].resolve({ userId: 'old', displayName: 'Old', createdAt: 1 });
  await Promise.resolve();
  const newer = h.begin();
  h.calls[2].resolve({ userId: 'new', displayName: 'New', createdAt: 2 });
  await Promise.resolve();
  h.calls[1].resolve([{ providerId: 'old-provider', identity: { id: 'old-id' } }]);
  await older;
  assert.equal(h.state.profile.userId, 'new');
  assert.equal(h.state.identities.length, 0);
  assert.equal(h.state.loading, true, 'older finally cannot clear the newer request loading state');
  h.calls[3].resolve([{ providerId: 'new-provider', identity: { id: 'new-id' } }]);
  await Promise.resolve();
  h.calls[4].resolve([{ id: 'new-oauth', label: 'New OAuth' }]);
  await newer;
  assert.equal(h.state.loading, false);
  assert.equal(h.state.profile.userId, 'new');
  assert.equal(h.state.profileName, 'New');
  assert.equal(h.state.identities[0].providerId, 'new-provider');
  assert.equal(h.state.providers[0].id, 'new-oauth');
});

test('a newer identities failure remains authoritative when an older request completes late', async () => {
  const h = createHarness();
  const older = h.begin();
  h.calls[0].resolve({ userId: 'old', displayName: 'Old', createdAt: 1 });
  await Promise.resolve();
  const newer = h.begin();
  h.calls[2].resolve({ userId: 'new', displayName: 'New', createdAt: 2 });
  await Promise.resolve();
  h.calls[3].reject(new Error('identities unavailable'));
  await Promise.resolve();
  h.calls[4].resolve([{ id: 'new-oauth', label: 'New OAuth' }]);
  await newer;
  assert.equal(h.state.error, 'Could not load auth');
  assert.equal(h.state.loading, false);
  h.calls[1].resolve([{ providerId: 'old-provider', identity: null }]);
  await older;
  assert.equal(h.state.error, 'Could not load auth');
  assert.equal(h.state.identities.length, 0);
});

test('an unmounted Settings view ignores pending identities and provider completions', async () => {
  const h = createHarness();
  const pending = h.begin();
  h.calls[0].resolve({ userId: 'before-unmount', displayName: 'Before', createdAt: 3 });
  await Promise.resolve();
  h.unmount();
  h.calls[1].resolve([{ providerId: 'late', identity: null }]);
  await pending;
  assert.equal(h.state.identities.length, 0);
  assert.equal(h.state.providers.length, 0);
  assert.equal(h.state.loading, true);
  assert.equal(h.calls.length, 2);
});
