import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const chatSource = readFileSync(
  new URL('../apps/desktop/src/renderer/components/ChatView.tsx', import.meta.url),
  'utf8',
);
const rendererTypes = readFileSync(
  new URL('../apps/desktop/src/renderer/types.ts', import.meta.url),
  'utf8',
);
const rendererStyles = readFileSync(
  new URL('../apps/desktop/src/renderer/styles.css', import.meta.url),
  'utf8',
);

test('Chat Workbench messages expose article semantics and localized sender names', () => {
  assert.ok(chatSource.includes('<article'), 'each message must use article semantics');
  assert.ok(chatSource.includes('key={m.id}'), 'message identity must remain stable');
  assert.ok(chatSource.includes('className={`msg ${m.role}`}'), 'existing role styling must be preserved');
  assert.ok(chatSource.includes("t('voice.v9.turn.user')"), 'user messages must have a localized accessible name');
  assert.ok(chatSource.includes("? bot.name"), 'assistant messages must be named after the active bot');
  assert.ok(chatSource.includes('</article>'), 'message article must be closed');
});

test('Chat Workbench messages expose valid machine-readable timestamps without changing stored data', () => {
  assert.ok(rendererTypes.includes('createdAt: number;'), 'chat messages must retain their numeric creation timestamp');
  assert.ok(chatSource.includes('function formatChatMessageTimestamp(timestamp: number, locale: string)'), 'timestamp formatting must accept the active UI locale');
  assert.ok(chatSource.includes('date.toLocaleString(locale)'), 'visible timestamp labels must use the active UI locale');
  assert.ok(chatSource.includes('formatChatMessageTimestamp(m.createdAt, getLocale())'), 'message timestamps must use the current renderer locale');
  assert.ok(chatSource.includes('Number.isNaN(date.getTime())'), 'invalid timestamps must be omitted safely');
  assert.ok(chatSource.includes('date.toISOString()'), 'time elements must expose an ISO datetime');
  assert.ok(chatSource.includes('<time className="msg-time" dateTime={timestamp.dateTime}>'), 'each valid message timestamp must render as a time element');
  assert.ok(rendererStyles.includes('.msg-time {'), 'message timestamps must use the subdued metadata style');
});
