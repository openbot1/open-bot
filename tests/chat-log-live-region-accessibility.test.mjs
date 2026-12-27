import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ChatMessageLog, ChatStreamStatus } from '../apps/desktop/src/renderer/components/ChatMessageLog.ts';

function render(status, seconds = 0) {
  return renderToStaticMarkup(React.createElement(React.Fragment, null,
    React.createElement(ChatMessageLog, { ariaLabel: 'Conversation' },
      React.createElement('article', { className: 'msg user' }, 'User turn'),
      React.createElement('article', { className: 'msg assistant' }, 'Assistant turn')),
    React.createElement('aside', { className: 'tool-card' }, 'Tool activity'),
    React.createElement(ChatStreamStatus, {
      status, runSeconds: seconds, thinkingLabel: 'Thinking',
      toolWorkingLabel: 'Running tool',
      elapsedLabel: (value) => value + ' seconds',
    }),
  ));
}

test('rendered live log contains conversation turns only', () => {
  const html = render('idle');
  const log = html.match(/<div class="chat-message-log"[^>]*>([\s\S]*?)<\/div>/)?.[1];
  assert.ok(log);
  assert.match(html, /role="log" aria-live="polite" aria-relevant="additions" aria-label="Conversation"/);
  assert.match(log, /class="msg user"/);
  assert.match(log, /class="msg assistant"/);
  assert.doesNotMatch(log, /tool-card|status-line|stream-status|spinner/);
  assert.match(html, /<aside class="tool-card">Tool activity<\/aside>/);
});

test('status live region stays mounted from idle through streaming updates', () => {
  const idle = render('idle');
  const active = render('thinking', 4);
  const idleRegion = idle.match(/<div class="status-line"[^>]*data-testid="stream-status"[^>]*>([\s\S]*?)<\/div>/);
  const activeRegion = active.match(/<div class="status-line"[^>]*data-testid="stream-status"[^>]*>([\s\S]*?)<\/div>/);
  assert.ok(idleRegion);
  assert.ok(activeRegion);
  assert.match(idle, /role="status" aria-live="polite" aria-atomic="true"/);
  assert.equal(idleRegion[1], '');
  assert.match(activeRegion[1], /Thinking/);
  assert.match(activeRegion[1], /aria-hidden="true">· 4 seconds/);
  assert.equal((active.match(/data-testid="stream-status"/g) || []).length, 1);
});

test('tool and elapsed-time details remain outside the conversation live log', () => {
  const html = render('tool', 9);
  const log = html.match(/<div class="chat-message-log"[^>]*>([\s\S]*?)<\/div>/)?.[1];
  assert.ok(log);
  assert.doesNotMatch(log, /Tool activity|Running tool|9 seconds|spinner/);
  assert.match(html, /Running tool/);
  assert.match(html, /aria-hidden="true">· 9 seconds/);
});
