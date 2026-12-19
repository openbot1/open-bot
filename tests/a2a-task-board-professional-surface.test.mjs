import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('A2A task board uses responsive theme-aware task cards and semantic state controls', () => {
  const source = read('apps/desktop/src/renderer/components/A2aTaskBoardV29Panel.tsx');
  const styles = read('apps/desktop/src/renderer/components/A2aTaskBoardV29Panel.css');

  assert.ok(source.includes('className="a2a-task-board__metrics"'));
  assert.ok(source.includes('className="a2a-task-board__task" data-state={task.state}'));
  assert.ok(source.includes('t(`fleet.v29.state.${state}`)'));
  assert.ok(source.includes('t(`fleet.v29.state.${task.state}`)'));
  assert.ok(!source.includes("'fleet.v29.state.' +"));
  assert.ok(source.includes('aria-expanded={isOpen}'));
  assert.ok(source.includes('aria-controls={detailsId}'));
  assert.ok(source.includes('role="meter"'));
  assert.ok(styles.includes('var(--bg-panel)'));
  assert.ok(styles.includes('@media (max-width: 760px)'));
  assert.ok(styles.includes('@media (max-width: 520px)'));
});

test('A2A task progress is bounded before being exposed to assistive technology', () => {
  const source = read('apps/desktop/src/renderer/components/A2aTaskBoardV29Panel.tsx');

  assert.ok(source.includes('Math.max(0, Math.min(100, Math.round(fraction * 100)))'));
  assert.ok(source.includes('aria-valuenow={progress}'));
  assert.ok(source.includes('aria-valuemax={100}'));
  assert.ok(source.includes("style={{ width: progress + '%' }}"));
});

test('A2A input drafts are isolated per task and empty answers cannot be submitted', () => {
  const source = read('apps/desktop/src/renderer/components/A2aTaskBoardV29Panel.tsx');

  assert.ok(source.includes('useState<Record<string, string>>({})'));
  assert.ok(source.includes('value={taskAnswer}'));
  assert.ok(source.includes('setAnswers((previous) => ({ ...previous, [task.taskId]: e.target.value }))'));
  assert.ok(source.includes('disabled={!taskAnswer.trim()}'));
  assert.ok(!source.includes('const [answer, setAnswer] = useState'));
});

test('A2A task board retains keyboard focus, forced-colors and reduced-motion support', () => {
  const styles = read('apps/desktop/src/renderer/components/A2aTaskBoardV29Panel.css');

  assert.ok(styles.includes(':focus-visible'));
  assert.ok(styles.includes('@media (forced-colors: active)'));
  assert.ok(styles.includes('@media (prefers-reduced-motion: reduce)'));
});

test('unwired task board fails closed instead of fabricating sample tasks', () => {
  const source = read('apps/desktop/src/renderer/components/A2aTaskBoardV29Panel.tsx');
  assert.ok(source.includes('if (!panel)'));
  assert.ok(source.includes("t('fleet.v29.hostNotConnectedDetail')"));
  assert.ok(source.includes("t('fleet.v29.hostNotConnected')"));
  assert.ok(!source.includes('demoA2aTaskBoardV29Panel'));
  assert.ok(!source.includes('task-demo-1'));
  assert.ok(source.includes('const peers = useMemo(() => (panel ?'));
});


test('trusted A2A client view loads and refreshes the live remote task board', () => {
  const client = read('apps/desktop/src/renderer/components/A2aClientView.tsx');

  assert.ok(client.includes("window.openBot.listA2aRemoteTasks()"));
  assert.ok(client.includes("import A2aTaskBoardV29Panel from './A2aTaskBoardV29Panel'"));
  assert.ok(client.includes('panel={remoteTaskBoard}'));
  assert.ok(client.includes('data-testid="a2a-task-board-refresh"'));
  assert.ok(client.includes('role="status"'));
  assert.ok(client.includes('role="alert"'));
});

test('remote task board does not misreport unavailable cost as zero', () => {
  const source = read('apps/desktop/src/renderer/components/A2aTaskBoardV29Panel.tsx');

  assert.ok(source.includes('costUsd: number | null;'));
  assert.ok(source.includes("totalCost === null ? '—'"));
  assert.ok(source.includes("task.costUsd === null ? '—'"));
});


test('renderer OpenBotApi mirrors the trusted A2A remote task board IPC contract', () => {
  const api = read('apps/desktop/src/renderer/global.d.ts');
  const types = read('apps/desktop/src/renderer/types.ts');

  assert.ok(api.includes('A2aRemoteTaskBoardView'));
  assert.ok(api.includes('listA2aRemoteTasks(): Promise<A2aRemoteTaskBoardView>'));
  assert.ok(types.includes('export interface A2aRemoteTaskBoardView'));
  assert.ok(types.includes('costUsd: number | null;'));
});
