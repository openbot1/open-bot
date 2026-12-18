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
  assert.ok(source.includes('Live task data and actions are unavailable.'));
  assert.ok(source.includes('No sample tasks are shown as real work.'));
  assert.ok(!source.includes('demoA2aTaskBoardV29Panel'));
  assert.ok(!source.includes('task-demo-1'));
  assert.ok(source.includes('const peers = useMemo(() => (panel ?'));
});
