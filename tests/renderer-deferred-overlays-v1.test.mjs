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
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(path.join(root, 'apps/desktop/src/renderer/App.tsx'), 'utf8');
const checkpointPanel = readFileSync(path.join(root, 'apps/desktop/src/renderer/components/CheckpointPanel.tsx'), 'utf8');
const redactionHelper = readFileSync(path.join(root, 'apps/desktop/src/renderer/components/toolEventRedaction.ts'), 'utf8');
const redactionHelperBuild = await build({
  entryPoints: [path.join(root, 'apps/desktop/src/renderer/components/toolEventRedaction.ts')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  write: false,
});
const redactionHelperUrl = `data:text/javascript;base64,${Buffer.from(redactionHelperBuild.outputFiles[0].contents).toString('base64')}`;
const { redactToolEventValue, REDACTED_TOOL_EVENT_VALUE } = await import(redactionHelperUrl);

const deferred = [
  'TaskPanel',
  'CheckpointPanel',
  'ApprovalTray',
  'ElicitationModal',
  'BotForm',
  'ModelPicker',
  'CommandPalette',
];

test('primary chat shell keeps checkpoint/task and shared interaction panels wired into App', () => {
  for (const [name, source] of [
    ['ChatView', "import ChatView, { type ChatMessageWithVision, type ChatStatus, type ToolEvent } from './components/ChatView';"],
    ['TaskPanel', "import TaskPanel from './components/TaskPanel';"],
    ['CheckpointPanel', "import CheckpointPanel from './components/CheckpointPanel';"],
    ['ApprovalTray', "import ApprovalTray from './components/ApprovalTray';"],
    ['CommandPalette', "import CommandPalette from './components/CommandPalette';"],
    ['BotForm', "import BotForm from './components/BotForm';"],
    ['ModelPicker', "import ModelPicker from './components/ModelPicker';"],
  ]) {
    assert.ok(app.includes(source), name + ' stays wired to the current App renderer');
  }
});

test('interactive panels mount only while their corresponding App state is active', () => {
  assert.match(app, /\{showCheckpoints && selectedBot && \(\s*<CheckpointPanel/);
  assert.match(app, /\{showTasks && selectedBot && \([\s\S]{0,500}<TaskPanel/);
  assert.match(app, /\{approvalTrayOpen && pendingTotal > 0 && \(\s*<ApprovalTray/);
  assert.match(app, /\{paletteOpen && \(\s*<CommandPalette/);
  assert.match(app, /\{formOpen && <BotForm/);
  assert.match(app, /\{modelPickerOpen && selectedBot && \(\s*<div[\s\S]{0,700}<ModelPicker/);
});

test('ModelPicker uses a committed dialog ref for synchronous focus and keyboard containment', () => {
  const start = app.indexOf('Keep keyboard focus inside the Model Picker');
  const end = app.indexOf('Load bots on first render.', start);
  assert.ok(start >= 0 && end > start, 'Model Picker focus lifecycle must remain explicit in App');
  const focusLifecycle = app.slice(start, end);

  assert.match(focusLifecycle, /useLayoutEffect\(\(\) =>/);
  assert.match(focusLifecycle, /modelPickerDialogRef\.current\?\.focus\(\)/);
  assert.match(focusLifecycle, /modelPickerDialogRef\.current\?\.contains\(document\.activeElement\)/);
  assert.match(focusLifecycle, /const getFocusable = \(\): HTMLElement\[\] =>/);
  assert.match(focusLifecycle, /window\.addEventListener\('keydown', onKeyDown, true\)/);
  assert.match(focusLifecycle, /queueMicrotask\(\(\) => \{/);
  assert.match(focusLifecycle, /if \(modelPickerOpenRef\.current\) return;/);
  assert.doesNotMatch(focusLifecycle, /requestAnimationFrame|cancelAnimationFrame/);
});

test('Checkpoint Panel displays only the current bot and latest checkpoint-list result', () => {
  assert.match(checkpointPanel, /const botIdRef = useRef\(botId\)/);
  assert.match(checkpointPanel, /botIdRef\.current = botId/);
  assert.match(checkpointPanel, /const botChanged = runsForBotId !== botId/);
  assert.match(checkpointPanel, /const isLoading = loading \|\| botChanged/);
  assert.match(checkpointPanel, /const visibleError = botChanged \? '' : error/);
  assert.match(checkpointPanel, /const visibleRuns = botChanged \? \[\] : runs/);
  assert.match(checkpointPanel, /disabled=\{isLoading\}/);
  assert.match(checkpointPanel, /\{visibleError && <p className="error" role="alert" aria-atomic="true">\{visibleError\}<\/p>\}/);
  assert.match(checkpointPanel, /\{isLoading \? t\('checkpoint\.loading'\) : ''\}/);
  assert.match(checkpointPanel, /\{!isLoading && visibleRuns\.length === 0/);

  const start = checkpointPanel.indexOf('  const load = useCallback');
  const end = checkpointPanel.indexOf('\n  useEffect(() => {', start);
  const load = checkpointPanel.slice(start, end);

  assert.match(load, /const requestedBotId = botId/);
  assert.match(load, /const requestId = \+\+loadRequestRef\.current/);
  assert.match(load, /window\.openBot\.listBotCheckpoints\(requestedBotId\)/);
  assert.match(load, /botIdRef\.current === requestedBotId/);
  assert.match(load, /loadRequestRef\.current === requestId/);
  assert.match(load, /if \(!isCurrent\(\)\) return;/);
  assert.match(load, /if \(isCurrent\(\)\) setLoading\(false\)/);
});

test('Checkpoint Panel invalidates pending reads and replay work on unmount', () => {
  assert.match(checkpointPanel, /const mountedRef = useRef\(false\)/);
  assert.match(
    checkpointPanel,
    /return \(\) => \{\s*mountedRef\.current = false;\s*loadRequestRef\.current \+= 1;\s*replayRequestRef\.current \+= 1;/,
  );
  assert.match(checkpointPanel, /mountedRef\.current = true/);
});

test('a late replay cannot append a previous bot result into the current chat', () => {
  const start = checkpointPanel.indexOf('  const replay = async');
  const end = checkpointPanel.indexOf('\n  return (', start);
  const replay = checkpointPanel.slice(start, end);

  assert.match(replay, /const requestedBotId = botId/);
  assert.match(replay, /const requestId = \+\+replayRequestRef\.current/);
  assert.match(replay, /window\.openBot\.replayRun\(requestedBotId, runId, stepIndex\)/);
  assert.match(replay, /replayRequestRef\.current === requestId/);
  assert.match(replay, /if \(!isCurrent\(\)\) return;\s*onReplayedRef\.current\(res\.text\)/);
  assert.doesNotMatch(replay, /void load\(\)/, 'successful replay must not launch a follow-up IPC read after the parent closes the panel');
  assert.match(replay, /if \(isCurrent\(\)\) setReplaying\(''\)/);
});

test('changing bots invalidates a pending replay and clears the prior busy/error state', () => {
  assert.match(
    checkpointPanel,
    /useEffect\(\(\) => \{\s*replayRequestRef\.current \+= 1;\s*setReplaying\(''\);\s*setError\(''\);\s*void load\(\);\s*\}, \[load\]\)/,
  );
});

test('Checkpoint Panel redacts errors and exposes them as accessible alerts', () => {
  assert.ok(checkpointPanel.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.ok(checkpointPanel.includes("setError(String(redactToolEventValue(e instanceof Error ? e.message : t('checkpoint.loadError'))));"));
  assert.ok(checkpointPanel.includes("setError(String(redactToolEventValue(e instanceof Error ? e.message : t('checkpoint.replayError'))));"));
  assert.doesNotMatch(checkpointPanel, /setError\(e instanceof Error \? e\.message/);
  assert.match(checkpointPanel, /className="error" role="alert" aria-atomic="true"/);
});

test('Checkpoint Panel display redaction hides common credential shapes but preserves ordinary errors', () => {
  const secrets = [
    'Checkpoint load failed: Bearer INLINE_CHECKPOINT_TOKEN',
    'Replay failed api_key=INLINE_CHECKPOINT_KEY',
    'https://user:INLINE_CHECKPOINT_PASSWORD@checkpoint.example/replay',
    'AWS credential AKIAABCDEFGHIJKLMNOP',
    'private key: -----BEGIN PRIVATE KEY-----\nINLINE_CHECKPOINT_PRIVATE_KEY\n-----END PRIVATE KEY-----',
  ];

  for (const secret of secrets) {
    assert.equal(redactToolEventValue(secret), REDACTED_TOOL_EVENT_VALUE, secret);
  }

  const ordinary = 'The checkpoint could not be loaded. Please try again.';
  assert.equal(redactToolEventValue(ordinary), ordinary);
});


test('Checkpoint Panel announces loading changes through a persistent polite status region', () => {
  assert.match(
    checkpointPanel,
    /<span className="hint" role="status" aria-live="polite" aria-atomic="true">\{isLoading \? t\('checkpoint\.loading'\) : ''\}<\/span>/,
  );
});
