/**
 * Deferred interactive renderer surfaces.
 *
 * Keep the primary chat shell eager and load opt-in panels/overlays only
 * after the user opens them. This protects startup from eagerly evaluating
 * secondary dialog and panel component trees.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(path.join(root, 'apps/desktop/src/renderer/App.tsx'), 'utf8');

const deferred = [
  'TaskPanel',
  'CheckpointPanel',
  'ApprovalTray',
  'ElicitationModal',
  'BotForm',
  'ModelPicker',
  'CommandPalette',
];

test('primary chat shell stays eager while secondary interaction surfaces are lazy', () => {
  assert.match(app, /import Sidebar from '\.\/components\/Sidebar'/);
  assert.match(app, /import ChatView,/);
  assert.match(app, /const ChatView|import ChatView,/);

  for (const name of deferred) {
    assert.match(
      app,
      new RegExp(`const ${name} = lazy\\(\\(\\) => import\\('\.\\/components\\/${name}'\\)\\);`),
      `${name} must be loaded through React.lazy`,
    );
    assert.doesNotMatch(
      app,
      new RegExp(`^import\\s+(?:\\w+\\s*,\\s*)?${name}\\s+from\\s+['"]\\.\\/components\\/${name}['"];?`, 'm'),
      `${name} must not be a static App import`,
    );
  }
});

test('interactive surfaces have an explicit conditional mount and accessible suspense fallback', () => {
  const conditionalSurfaces = [
    [/approvalTrayOpen && pendingTotal > 0 && \([\s\S]{0,700}<Suspense[\s\S]{0,700}<ApprovalTray/, 'ApprovalTray'],
    [/paletteOpen && \([\s\S]{0,700}<Suspense[\s\S]{0,700}<CommandPalette/, 'CommandPalette'],
    [/formOpen && \([\s\S]{0,700}<Suspense[\s\S]{0,700}<BotForm/, 'BotForm'],
    [/modelPickerOpen && selectedBot && \([\s\S]{0,1100}<Suspense[\s\S]{0,700}<ModelPicker/, 'ModelPicker'],
  ];

  for (const [pattern, name] of conditionalSurfaces) {
    assert.match(app, pattern, `${name} must mount only while requested`);
  }

  const suspenseFallbacks = [...app.matchAll(/<Suspense fallback=\{<div className="route-loading" role="status" aria-live="polite">\{t\('a2a\.loading'\)\}<\/div>\}>/g)];
  assert.ok(suspenseFallbacks.length >= 4, 'every deferred overlay outside the main route boundary needs an accessible loading status');
  assert.match(app, /<Suspense[\s\S]{0,12000}<ElicitationModal/, 'ElicitationModal must remain inside the main route Suspense boundary');
  assert.match(app, /<Suspense[\s\S]{0,16000}<CheckpointPanel[\s\S]{0,3000}<\/Suspense>/, 'CheckpointPanel must be covered by the main route boundary');
  assert.match(app, /<Suspense[\s\S]{0,16000}<TaskPanel/, 'TaskPanel must be covered by the main route boundary');
});
