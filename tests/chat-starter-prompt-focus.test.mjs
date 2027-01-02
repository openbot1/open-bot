import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/ChatView.tsx', import.meta.url),
  'utf8',
);

test('Chat starter prompts return focus to the persistent composer after inserting text', () => {
  const promptHandlers = [...source.matchAll(/onClick=\{\(\) => \{ onInputChange\(t\('workspace\.starterPrompt(?:Plan|Review|Summarize)'\)\); textareaRef\.current\?\.focus\(\); \}\}/g)];
  assert.equal(promptHandlers.length, 3, 'plan, review and summary prompts all restore composer focus');
  assert.ok(!source.includes('requestAnimationFrame(() => textareaRef.current?.focus())'),
    'focus restoration must not race the renderer frame after a programmatic prompt activation');
});
