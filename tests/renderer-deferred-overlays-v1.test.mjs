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
const taskPanel = readFileSync(path.join(root, 'apps/desktop/src/renderer/components/TaskPanel.tsx'), 'utf8');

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
  assert.match(app, /<Suspense[\s\S]{0,22000}<ElicitationModal/, 'ElicitationModal must remain inside the main route Suspense boundary');
  assert.match(app, /<Suspense[\s\S]{0,16000}<CheckpointPanel[\s\S]{0,3000}<\/Suspense>/, 'CheckpointPanel must be covered by the main route Suspense boundary');
  assert.match(app, /<Suspense[\s\S]{0,22000}<TaskPanel/, 'TaskPanel must be covered by the main route Suspense boundary');
});

test('lazy ModelPicker retries initial focus after Suspense mount and reads its live dialog ref', () => {
  const start = app.indexOf('Keep keyboard focus inside the Model Picker');
  const end = app.indexOf('Load bots on first render.', start);
  assert.ok(start >= 0 && end > start, 'Model Picker focus lifecycle must remain explicit in App');
  const focusLifecycle = app.slice(start, end);

  assert.match(focusLifecycle, /requestAnimationFrame/, 'initial focus must retry after the lazy dialog can mount');
  assert.match(focusLifecycle, /cancelAnimationFrame/, 'a pending focus retry must be cancelled during cleanup');
  assert.match(focusLifecycle, /modelPickerDialogRef\.current/, 'keyboard containment must read the current dialog ref');
  assert.match(focusLifecycle, /modelPickerOpenRef\.current/, 'focus restoration must distinguish close from async bot refresh');
  assert.match(focusLifecycle, /queueMicrotask/, 'focus restoration must run after the closed dialog unmounts');
});

test('Task Panel announces refresh progress and marks its results busy', () => {
  assert.match(
    taskPanel,
    /<span\s+className="hint"\s+role="status"\s+aria-live="polite"\s+aria-atomic="true"\s+data-testid="task-panel-loading"\s*>\s*\{loading \? t\('task\.loading'\) : ''\}\s*<\/span>/,
    'a persistent polite live region announces the loading transition',
  );
  assert.match(taskPanel, /<ul className="task-list" aria-busy=\{loading\}>/);
  assert.match(
    taskPanel,
    /<button className="btn secondary" onClick=\{onRefresh\} disabled=\{loading\}>\s*\{t\('task\.refresh'\)\}/,
    'refresh remains disabled while loading and has a stable action label',
  );
});

test('Task Panel withholds the empty state until loading settles and announces the result', () => {
  const emptyState = taskPanel.match(
    /\{!loading && tasks\.length === 0 && \([\s\S]*?data-testid="task-panel-empty"[\s\S]*?<\/p>\s*\)\}/,
  )?.[0];

  assert.ok(emptyState, 'empty-state copy is only mounted after loading settles');
  assert.match(emptyState, /role="status"/);
  assert.match(emptyState, /aria-live="polite"/);
  assert.match(emptyState, /aria-atomic="true"/);
  assert.match(emptyState, /t\('task\.emptyLine1'\)/);
  assert.match(emptyState, /t\('task\.emptyLine2'\)/);
});
