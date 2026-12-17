import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const chat = fs.readFileSync(
  path.join(repo, 'apps/desktop/src/renderer/components/ChatView.tsx'),
  'utf8',
);

test('voice feedback is announced through polite atomic status regions', () => {
  for (const id of ['tts-notice', 'dictation-listening', 'dictation-transcribing']) {
    const element = chat.match(new RegExp(`<[^>]*data-testid="${id}"[^>]*>`));
    assert.ok(element, `${id} must render a stable feedback element`);
    assert.ok(element[0].includes('role="status"'), `${id} must expose status semantics`);
    assert.ok(element[0].includes('aria-live="polite"'), `${id} must announce without interrupting`);
    assert.ok(element[0].includes('aria-atomic="true"'), `${id} must announce the complete status message`);
  }
});
