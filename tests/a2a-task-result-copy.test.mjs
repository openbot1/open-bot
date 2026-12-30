import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const view = read('apps/desktop/src/renderer/components/A2aClientView.tsx');
const clipboard = read('apps/desktop/src/renderer/components/clipboard.ts');
const styles = read('apps/desktop/src/renderer/components/A2aClientView.css');

test('A2A copy action receives exactly the text rendered in the task-result panel', () => {
  assert.ok(view.includes("const displayedTaskResult = result ? result.text || t('a2a.emptyResult') : '';"));
  assert.ok(view.includes("onClick={() => void copyTaskResult(result.taskId, displayedTaskResult)}"));
  assert.ok(view.includes('<pre className="a2a-task-result__content">{displayedTaskResult}</pre>'));
  assert.ok(view.includes('data-testid="a2a-copy-task-result"'));
});

test('task-result copy status is polite and is scoped to the matching task and text', () => {
  assert.ok(view.includes('taskResultRequestRef = useRef(0)'));
  assert.ok(view.includes('if (requestId !== taskResultRequestRef.current) return'));
  assert.ok(view.includes('taskResultCopyState?.taskId === result.taskId'));
  assert.ok(view.includes('taskResultCopyState.text === displayedTaskResult'));
  assert.match(view, /role="status"\s+aria-live="polite"\s+aria-atomic="true"/);
  assert.ok(view.includes('data-testid="a2a-copy-task-result-status"'));
});

test('starting a new A2A send invalidates in-flight copy feedback and ignores stale send responses', () => {
  const sendStart = view.indexOf('const sendTest = async');
  const sendEnd = view.indexOf('const openTrial =', sendStart);
  assert.ok(sendStart >= 0 && sendEnd > sendStart, 'send handler exists');
  const sendHandler = view.slice(sendStart, sendEnd);
  assert.ok(sendHandler.includes('const requestId = ++taskResultRequestRef.current;'));
  assert.ok(sendHandler.includes('if (requestId !== taskResultRequestRef.current) return;'));
  assert.ok(sendHandler.includes('if (requestId === taskResultRequestRef.current) setSending(false);'));
  assert.ok(sendHandler.includes('setTaskResultCopyState(null);'));
});

test('switching A2A trial agents clears the old result and invalidates pending copy/send completions', () => {
  const start = view.indexOf('const openTrial =');
  const end = view.indexOf('const copyTaskResult =', start);
  assert.ok(start >= 0 && end > start, 'trial selector lifecycle exists');
  const handler = view.slice(start, end);
  assert.ok(handler.includes('taskResultRequestRef.current += 1;'));
  assert.ok(handler.includes('selectedUrlRef.current = baseUrl;'));
  assert.ok(handler.includes('setSending(false);'));
  assert.ok(handler.includes('setResult(null);'));
  assert.ok(handler.includes('setTaskResultCopyState(null);'));
  assert.ok(view.includes('data-agent-url={agent.baseUrl} onClick={() => openTrial(agent.baseUrl)}'));
});

test('unmount invalidates pending clipboard/send completion state updates', () => {
  assert.ok(view.includes('useEffect(() => () => {\n    taskResultRequestRef.current += 1;\n  }, []);'));
});

test('clipboard helper has a selection fallback and restores the prior keyboard focus', () => {
  assert.ok(clipboard.includes('navigator.clipboard?.writeText'));
  assert.ok(clipboard.includes("document.execCommand('copy')"));
  assert.ok(clipboard.includes('activeBeforeFallback.focus({ preventScroll: true })'));
  assert.ok(clipboard.includes('return false'));
});

test('copy control remains responsive, focus-visible and forced-colors friendly', () => {
  assert.match(styles, /\.a2a-task-result__header\s*\{[^}]*display: flex/s);
  assert.match(styles, /\.a2a-task-result__copy:focus-visible\s*\{[^}]*outline: 2px solid var\(--accent\)/s);
  assert.ok(styles.includes('@media (max-width: 520px)'));
  assert.ok(styles.includes('@media (forced-colors: active)'));
});

test('task-result copy labels exist in every supported desktop locale', () => {
  for (const locale of ['en', 'es', 'fr', 'ja', 'vi', 'zh']) {
    const messages = JSON.parse(read('apps/desktop/src/renderer/i18n/locales/' + locale + '.json'));
    for (const key of ['a2a.copyResult', 'a2a.copiedResult', 'a2a.copyFailed']) {
      assert.equal(typeof messages[key], 'string', locale + ' ' + key);
      assert.ok(messages[key].length > 0, locale + ' ' + key + ' must not be empty');
    }
  }
});
