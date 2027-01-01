import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../apps/desktop/src/renderer/App.tsx', import.meta.url), 'utf8');

test('thread history failures are surfaced only for the current bot and latest request', () => {
  const start = app.indexOf('const loadHistory = useCallback(async (botId: string, threadId?: string) => {');
  const end = app.indexOf('\n  /**\n   * v0.59 (UI-5): load the bot\'s threads', start);
  assert.ok(start >= 0 && end > start, 'loadHistory callback is present');
  const handler = app.slice(start, end);
  assert.match(handler, /historyLoadSeq\.current !== seq \|\| selectedBotIdRef\.current !== botId\) return;/);
  assert.match(handler, /if \(sendInFlightRef\.current\?\.botId === botId\) return;/);
  assert.match(handler, /setLoadError\(''\);\\s*setMessages\(rows\)/, 'a successful current history load clears the prior failure banner');
  assert.match(handler, /catch \{[\s\S]*?setMessages\(\[\]\);\s*setLoadError\(translateRef\.current\('thread\.loadError'\)\);/);
  assert.doesNotMatch(handler, /catch \(e\)|e instanceof Error|e\.message/, 'untrusted raw exception text is not surfaced');
});

test('the existing application error banner exposes the localized history failure', () => {
  assert.match(app, /\{loadError && \([\s\S]*?<AppErrorBanner message=\{loadError\} onDismiss=\{\(\) => setLoadError\(''\)\} \/>/);
  assert.match(app, /setLoadError\(translateRef\.current\('thread\.loadError'\)\)/);
});
