import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/voiceSurfaceRegistration.ts'),
  'utf8',
);
const compiled = ts.transpileModule(SOURCE, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const moduleUrl = 'data:text/javascript;base64,' + Buffer.from(compiled).toString('base64');
const { registerVoiceSurfaceLifecycle } = await import(moduleUrl);

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

test('a late successful registration is unregistered after effect cleanup wins the race', async () => {
  const pending = deferred();
  const unregistered = [];
  const cleanup = registerVoiceSurfaceLifecycle({
    register: () => pending.promise,
    unregister: (surfaceId) => { unregistered.push(surfaceId); },
  });

  cleanup();
  pending.resolve({ ok: true, surfaceId: 'late-surface' });
  await flush();

  assert.deepEqual(unregistered, ['late-surface']);
});

test('a normally registered surface is unregistered once on cleanup', async () => {
  const unregistered = [];
  const cleanup = registerVoiceSurfaceLifecycle({
    register: () => Promise.resolve({ ok: true, surfaceId: 'owned-surface' }),
    unregister: (surfaceId) => { unregistered.push(surfaceId); },
  });
  await flush();

  cleanup();
  cleanup();
  await flush();

  assert.deepEqual(unregistered, ['owned-surface']);
});

test('failed, empty and rejected registrations do not create a surface to release', async () => {
  const unregistered = [];
  const failed = registerVoiceSurfaceLifecycle({
    register: () => Promise.resolve({ ok: false, surfaceId: 'rejected-surface' }),
    unregister: (surfaceId) => { unregistered.push(surfaceId); },
  });
  const empty = registerVoiceSurfaceLifecycle({
    register: () => Promise.resolve({ ok: true, surfaceId: '' }),
    unregister: (surfaceId) => { unregistered.push(surfaceId); },
  });
  const rejected = registerVoiceSurfaceLifecycle({
    register: () => Promise.reject(new Error('registration failed')),
    unregister: (surfaceId) => { unregistered.push(surfaceId); },
  });
  await flush();
  failed(); empty(); rejected();
  await flush();

  assert.deepEqual(unregistered, []);
});

test('synchronous and asynchronous unregister failures are contained during cleanup', async () => {
  const syncCleanup = registerVoiceSurfaceLifecycle({
    register: () => Promise.resolve({ ok: true, surfaceId: 'sync-failure' }),
    unregister: () => { throw new Error('sync unregister failure'); },
  });
  const asyncCleanup = registerVoiceSurfaceLifecycle({
    register: () => Promise.resolve({ ok: true, surfaceId: 'async-failure' }),
    unregister: () => Promise.reject(new Error('async unregister failure')),
  });
  await flush();

  assert.doesNotThrow(syncCleanup);
  assert.doesNotThrow(asyncCleanup);
  await flush();
});
