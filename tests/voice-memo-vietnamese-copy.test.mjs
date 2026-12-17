import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const vi = JSON.parse(readFileSync(
  new URL('../apps/desktop/src/renderer/i18n/locales/vi.json', import.meta.url),
  'utf8',
));

test('Vietnamese voice memo controls use natural, localized copy', () => {
  assert.equal(vi['voice.memoRecord'], 'Ghi âm ghi chú');
  assert.equal(vi['voice.memoHint'], 'Ghi âm một đoạn ngắn để chuyển thành văn bản');
  assert.equal(vi['voice.memoError'], 'Không thể chuyển bản ghi thoại thành văn bản.');
  assert.doesNotMatch(vi['voice.memoRecord'], /\bvoice memo\b/i);
  assert.doesNotMatch(vi['voice.memoHint'], /\btext\b/i);
});
