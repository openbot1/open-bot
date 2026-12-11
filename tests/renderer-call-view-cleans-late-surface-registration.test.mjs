import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VIEW = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/CallView.tsx'),
  'utf8',
);
const registrationEffect = VIEW.slice(
  VIEW.indexOf('useEffect(() => {', VIEW.indexOf('surfaceIdRef')),
  VIEW.indexOf('  }, [botId, surface]);') + '  }, [botId, surface]);'.length,
);

test('CallView unregisters a successful surface registration that resolves after cleanup', () => {
  assert.match(registrationEffect, /let alive = true/);
  assert.match(registrationEffect, /if \(!alive\) \{[\s\S]*?unregister\(r\.surfaceId\);[\s\S]*?return;/);
  assert.match(
    registrationEffect,
    /if \(!alive\)[\s\S]*?unregister\(r\.surfaceId\);[\s\S]*?surfaceIdRef\.current = r\.surfaceId;/,
  );
});

test('CallView cleanup unregisters an already acquired surface and clears its owner', () => {
  assert.match(
    registrationEffect,
    /return \(\) => \{\s*alive = false;\s*const id = surfaceIdRef\.current;\s*surfaceIdRef\.current = null;\s*if \(id\) unregister\(id\);/,
  );
});

test('CallView registration and best-effort unregister failures do not become unhandled rejections', () => {
  assert.match(registrationEffect, /voiceSurfaceRegister\(botId, surface, 'call'\)[\s\S]*?\.catch\(\(\) => \{/);
  assert.match(registrationEffect, /voiceSurfaceUnregister\(surfaceId\)\.catch\(\(\) => \{/);
});
