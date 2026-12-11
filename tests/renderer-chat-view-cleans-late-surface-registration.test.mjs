import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VIEW = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/ChatView.tsx'),
  'utf8',
);
const registrationEffect = VIEW.slice(
  VIEW.indexOf('useEffect(() => {', VIEW.indexOf('const voiceSurfaceIdRef')),
  VIEW.indexOf('  }, [bot?.id, voiceSurface]);') + '  }, [bot?.id, voiceSurface]);'.length,
);

test('ChatView unregisters a successful surface registration that resolves after cleanup', () => {
  assert.match(registrationEffect, /if \(!bot\) return/);
  assert.match(registrationEffect, /let alive = true/);
  assert.match(registrationEffect, /if \(!alive\) \{[\s\S]*?unregister\(r\.surfaceId\);[\s\S]*?return;/);
  assert.match(
    registrationEffect,
    /if \(!alive\)[\s\S]*?unregister\(r\.surfaceId\);[\s\S]*?voiceSurfaceIdRef\.current = r\.surfaceId;/,
  );
});

test('ChatView cleanup clears and unregisters an already acquired surface', () => {
  assert.match(
    registrationEffect,
    /return \(\) => \{\s*alive = false;\s*const id = voiceSurfaceIdRef\.current;\s*voiceSurfaceIdRef\.current = null;\s*if \(id\) unregister\(id\);/,
  );
});

test('ChatView contains registration and unregister promise rejections', () => {
  assert.match(registrationEffect, /voiceSurfaceRegister\(bot\.id, voiceSurface, 'chat'\)[\s\S]*?\.catch\(\(\) => \{/);
  assert.match(registrationEffect, /voiceSurfaceUnregister\(surfaceId\)\.catch\(\(\) => \{/);
});
