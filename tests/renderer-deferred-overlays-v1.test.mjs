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
const taskPanel = readFileSync(path.join(root, 'apps/desktop/src/renderer/components/TaskPanel.tsx'), 'utf8');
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

test('Task Panel keeps one persistent polite status node for loading and settled-empty announcements', () => {
  const liveStart = taskPanel.indexOf('<span\n          className="task-panel__live-status"');
  const liveEnd = taskPanel.indexOf('</span>', liveStart);
  const emptyStart = taskPanel.indexOf('{!loading && tasks.length === 0 && (');
  assert.ok(liveStart >= 0 && liveEnd > liveStart && emptyStart > liveEnd);
  const liveRegion = taskPanel.slice(liveStart, liveEnd);
  assert.match(liveRegion, /role="status"/);
  assert.match(liveRegion, /aria-live="polite"/);
  assert.match(liveRegion, /aria-atomic="true"/);
  assert.match(liveRegion, /t\('task\.loading'\)/);
  assert.match(liveRegion, /t\('task\.emptyLine1'\)/);
  assert.match(liveRegion, /t\('task\.emptyLine2'\)/);
  assert.equal((taskPanel.match(/role="status"/g) ?? []).length, 1);
  assert.match(taskPanel, /<ul className="task-list" aria-busy=\{loading\}>/);
  assert.match(
    taskPanel,
    /<button className="btn secondary[^"]*" onClick=\{onRefresh\} disabled=\{loading\}>\s*\{t\('task\.refresh'\)\}/,
    'refresh stays disabled during loading and keeps its accessible name stable',
  );
});

test('Task Panel reveals the visible empty message only after loading settles', () => {
  const emptyStart = taskPanel.indexOf('{!loading && tasks.length === 0 && (');
  const emptyEnd = taskPanel.indexOf('</p>', emptyStart);
  assert.ok(emptyStart >= 0 && emptyEnd > emptyStart, 'the visible empty message is conditionally mounted after loading');
  const emptyState = taskPanel.slice(emptyStart, emptyEnd);
  assert.match(emptyState, /className="empty"/);
  assert.match(emptyState, /t\('task\.emptyLine1'\)/);
  assert.match(emptyState, /t\('task\.emptyLine2'\)/);
  assert.doesNotMatch(emptyState, /role=|aria-live=/, 'the permanent live region, not the conditional paragraph, owns announcements');
});

test('Checkpoint Panel displays only the current bot and latest checkpoint-list result', () => {
  assert.match(checkpointPanel, /const botIdRef = useRef\(botId\)/);
  assert.match(checkpointPanel, /botIdRef\.current = botId/);
  assert.match(checkpointPanel, /const visibleRuns = runsForBotId === botId \? runs : \[\]/);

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
