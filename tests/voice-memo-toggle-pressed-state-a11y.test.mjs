import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/ChatView.tsx', import.meta.url),
  'utf8',
);

test('voice memo record/stop button exposes its active toggle state', () => {
  const start = source.indexOf('<button\n          className="btn secondary"\n          onClick={() => void toggleMemo()}');
  const end = source.indexOf('</button>', start);
  assert.ok(start >= 0 && end > start, 'voice memo button exists');
  const button = source.slice(start, end);
  assert.ok(button.includes('aria-pressed={memoRecording}'));
  assert.ok(button.includes('onClick={() => void toggleMemo()}'));
  assert.ok(button.includes("disabled={status !== 'idle' || memoBusy}"));
  assert.ok(button.includes('memoRecording ? t(\'voice.memoStop\') : t(\'voice.memoRecord\')'));
});

test('voice memo toggle remains parallel to dictation pressed-state semantics', () => {
  const dictationStart = source.indexOf('data-testid="dictation-button"');
  const dictationEnd = source.indexOf('</button>', dictationStart);
  assert.ok(dictationStart >= 0 && dictationEnd > dictationStart);
  assert.ok(source.slice(dictationStart, dictationEnd).includes('aria-pressed={dictating}'));
  assert.ok(source.includes('toggleMemo'));
  assert.ok(source.includes('setMemoRecording(false)'));
});
