import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/ChatView.tsx', import.meta.url),
  'utf8',
);

test('assistant thinking and tool activity are announced as polite atomic statuses', () => {
  const thinking = source.match(
    /<div(?=[^>]*data-testid="chat-thinking-status")[^>]*>[\\s\\S]*?<\\/div>/,
  )?.[0];
  const tool = source.match(
    /<div(?=[^>]*data-testid="chat-tool-status")[^>]*>[\\s\\S]*?<\\/div>/,
  )?.[0];

  assert.ok(thinking, 'thinking status is rendered');
  assert.ok(tool, 'tool activity status is rendered');

  for (const [name, region] of [['thinking', thinking], ['tool', tool]]) {
    assert.match(region, /role="status"/, `${name} has status semantics`);
    assert.match(region, /aria-live="polite"/, `${name} is announced politely`);
    assert.match(region, /aria-atomic="true"/, `${name} is announced as one update`);
  }
});
