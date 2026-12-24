import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APP = readFileSync(path.join(REPO, 'apps/desktop/src/renderer/App.tsx'), 'utf8');

test('bot-scoped history, thread list, search and task reads reject stale bot responses', () => {
  for (const marker of [
    'const threadsLoadSeq = useRef(0);',
    'const tasksLoadSeq = useRef(0);',
    'const threadSearchSeq = useRef(0);',
    'threadsLoadSeq.current += 1;',
    'tasksLoadSeq.current += 1;',
    'threadSearchSeq.current += 1;',
  ]) {
    assert.ok(APP.includes(marker), 'missing bot-scoped request generation: ' + marker);
  }

  const historyStart = APP.indexOf('const loadHistory = useCallback(async (botId: string, threadId?: string) => {');
  const historyEnd = APP.indexOf('\n  }, []);', historyStart);
  assert.ok(historyStart >= 0 && historyEnd > historyStart, 'history loader exists');
  const history = APP.slice(historyStart, historyEnd);
  assert.match(history, /historyLoadSeq\.current !== seq \|\| selectedBotIdRef\.current !== botId/);

  const threadsStart = APP.indexOf('const loadThreads = useCallback(async (botId: string, selectId?: string)');
  const threadsEnd = APP.indexOf('\n  }, \[t\]);', threadsStart);
  assert.ok(threadsStart >= 0 && threadsEnd > threadsStart, 'thread loader exists');
  const threads = APP.slice(threadsStart, threadsEnd);
  assert.match(threads, /const seq = \+\+threadsLoadSeq\.current/);
  assert.match(threads, /threadsLoadSeq\.current === seq && selectedBotIdRef\.current === botId/);
  assert.match(threads, /if \(!isCurrent\(\)\) return null;/);
  assert.match(threads, /setThreads\(list\)/);

  const searchStart = APP.indexOf('const searchThreads = useCallback(async (query: string) => {');
  const searchEnd = APP.indexOf('\n  }, \[t\]);', searchStart);
  assert.ok(searchStart >= 0 && searchEnd > searchStart, 'thread search exists');
  const search = APP.slice(searchStart, searchEnd);
  assert.match(search, /const seq = \+\+threadSearchSeq\.current/);
  assert.match(search, /threadSearchSeq\.current === seq && selectedBotIdRef\.current === botId/);
  assert.match(search, /if \(isCurrent\(\)\) setThreadSearchResults\(results\)/);

  const tasksStart = APP.indexOf('const loadTasks = useCallback(async (botId: string) => {');
  const tasksEnd = APP.indexOf('\n  }, \[\]);', tasksStart);
  assert.ok(tasksStart >= 0 && tasksEnd > tasksStart, 'task loader exists');
  const tasks = APP.slice(tasksStart, tasksEnd);
  assert.match(tasks, /const seq = \+\+tasksLoadSeq\.current/);
  assert.match(tasks, /tasksLoadSeq\.current === seq && selectedBotIdRef\.current === botId/);
  assert.match(tasks, /if \(isCurrent\(\)\) setTasks\(list\)/);
  assert.match(tasks, /if \(isCurrent\(\)\) setTasksLoading\(false\)/);
});

test('bot selection transition invalidates all pending sidebar and history reads before loading the new bot', () => {
  const effectStart = APP.indexOf('// Switching bots -> load threads + the selected thread\'s history + tasks.');
  const effectEnd = APP.indexOf('\n  }, \[selectedBotId, loadHistory, loadTasks, loadThreads\]);', effectStart);
  assert.ok(effectStart >= 0 && effectEnd > effectStart, 'bot-switch effect exists');
  const effect = APP.slice(effectStart, effectEnd);
  for (const marker of [
    'historyLoadSeq.current += 1;',
    'threadsLoadSeq.current += 1;',
    'tasksLoadSeq.current += 1;',
    'threadSearchSeq.current += 1;',
  ]) {
    assert.ok(effect.includes(marker), 'bot switch must invalidate ' + marker);
  }
  assert.ok(effect.indexOf('historyLoadSeq.current += 1;') < effect.indexOf('if (!selectedBotId) return;'),
    'in-flight history is invalidated even when switching to the no-bot state');
  assert.ok(effect.includes('selectedThreadBotIdRef.current = null;'));
  assert.ok(effect.includes('selectedThreadIdRef.current = null;'));
  assert.ok(effect.includes('setSelectedThreadId(null);'));
  assert.ok(effect.indexOf('selectedThreadIdRef.current = null;') < effect.indexOf('void (async () => {'),
    'the prior bot thread is cleared before the replacement thread list is requested');

  assert.ok(APP.includes('const selectedThreadBotIdRef = useRef<string | null>(null);'));
  assert.ok(APP.includes('selectedThreadBotIdRef.current = chosen ? botId : null;'));
  assert.ok(APP.includes('selectedThreadBotIdRef.current = botId;'));
  assert.ok(APP.includes('selectedThreadBotIdRef.current === botId ? selectedThreadIdRef.current ?? undefined : undefined,'),
    'sendChat may only receive a thread id owned by the selected bot');
  assert.ok(APP.includes('selectedThreadBotIdRef.current === botId ? selectedThreadIdRef.current : null,'),
    'conversation id copy may only include a thread owned by the selected bot');
});

test('thread mutations keep backend work on the initiating bot but suppress stale renderer updates', () => {
  for (const [handler, required] of [
    ['const createThread = async () => {', ['const isCurrentBot = () => selectedBotIdRef.current === botId;', 'if (!isCurrentBot()) return;', 'if (isCurrentBot()) setLoadError(t(\'thread.createError\'));']],
    ['const renameThread = async (threadId: string, title: string) => {', ['const isCurrentBot = () => selectedBotIdRef.current === botId;', 'if (isCurrentBot()) {', 'if (isCurrentBot()) setLoadError(t(\'thread.renameError\'));']],
    ['const deleteThread = async (threadId: string) => {', ['const isCurrentBot = () => selectedBotIdRef.current === botId;', 'if (!isCurrentBot()) return;', 'if (isCurrentBot()) void loadHistory(botId, chosen ?? undefined);']],
  ]) {
    const start = APP.indexOf(handler);
    const next = APP.indexOf('\n  };', start);
    assert.ok(start >= 0 && next > start, handler + ' exists');
    const body = APP.slice(start, next);
    for (const marker of required) {
      assert.ok(body.includes(marker), handler + ' must contain ' + marker);
    }
  }

  const stopStart = APP.indexOf('const stopCurrentRun = async () => {');
  const stopEnd = APP.indexOf('\n  };', stopStart);
  assert.ok(stopStart >= 0 && stopEnd > stopStart, 'stop handler exists');
  const stop = APP.slice(stopStart, stopEnd);
  assert.match(stop, /if \(selectedBotIdRef\.current === botId\)\s*\{\s*setLoadError/);
});

test('changing the UI locale does not recreate the bot thread loader or clear the selected thread', () => {
  assert.ok(APP.includes('const translateRef = useRef(t);'));
  assert.ok(APP.includes('translateRef.current = t;'));

  const start = APP.indexOf('const loadThreads = useCallback(async (botId: string, selectId?: string)');
  const end = APP.indexOf('\n  }, []);', start);
  assert.ok(start >= 0 && end > start, 'thread loader has a stable callback identity');
  const loader = APP.slice(start, end);
  assert.ok(loader.includes("translateRef.current('thread.loadError')"));
  assert.doesNotMatch(loader, /\bt\(/, 'locale changes must not be a loadThreads dependency');

  const switchStart = APP.indexOf('// Switching bots -> load threads + the selected thread\'s history + tasks.');
  const switchEnd = APP.indexOf('\n  }, [selectedBotId, loadHistory, loadTasks, loadThreads]);', switchStart);
  assert.ok(switchStart >= 0 && switchEnd > switchStart, 'bot switch effect is tied to bot/data loader identity');
  const switchEffect = APP.slice(switchStart, switchEnd);
  assert.ok(switchEffect.includes('selectedThreadIdRef.current = null;'));
  assert.ok(switchEffect.includes('setSelectedThreadId(null);'));
  assert.ok(switchEffect.includes('const threadId = await loadThreads(selectedBotId);'));
  assert.ok(switchEffect.includes('void loadHistory(selectedBotId, threadId ?? undefined);'));
  assert.doesNotMatch(switchEffect, /locale|setLocale/, 'locale changes must not enter the bot-switch transition');
});
