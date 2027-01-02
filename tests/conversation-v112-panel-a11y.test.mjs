import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/ConversationV112Panel.tsx', import.meta.url),
  'utf8',
);

test('conversation v1.12 loading and empty states expose polite status semantics', () => {
  assert.ok(source.includes('role="status" aria-live="polite" aria-atomic="true"'));
  assert.ok(source.includes("{loading ? t('convV112.loading') : loadError ? '' : !state ? t('convV112.empty') : ''}"));
  assert.ok(!source.includes('role="status"><p>'), 'conditional branches must not mount or unmount live regions');
});

test('conversation v1.12 load failures are announced as alerts without wrapping the retry control', () => {
  assert.ok(source.includes('<div role="alert">'));
  assert.ok(source.includes('<p>{t(\'convV112.loadError\')}</p>'));
  assert.ok(source.includes('{props.onRefresh ? <button type="button" onClick={props.onRefresh}>'));
  assert.ok(source.indexOf('</div>\n        {props.onRefresh') > source.indexOf('<div role="alert">'));
});

test('conversation v1.12 populated panel is a named region tied to its visible heading', () => {
  assert.ok(source.includes("import { useId } from 'react';"));
  assert.ok(source.includes('const panelHeadingId = useId();'));
  assert.ok(source.includes('role="region" aria-labelledby={panelHeadingId}'));
  assert.ok(source.includes('<h2 id={panelHeadingId}>{t(\'convV112.title\')}</h2>'));
});
