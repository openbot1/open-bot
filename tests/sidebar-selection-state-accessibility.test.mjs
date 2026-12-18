import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sidebar = readFileSync(path.join(root, 'apps/desktop/src/renderer/components/Sidebar.tsx'), 'utf8');

test('selected bot and thread controls expose their current state to assistive technology', () => {
  assert.match(sidebar, /aria-pressed=\{bot\.id === selectedBotId\}/,
    'expanded bot selection button must expose its selected state');
  assert.match(sidebar, /aria-pressed=\{hit\.thread\.id === selectedThreadId\}/,
    'thread search result button must expose its selected state');
  assert.match(sidebar, /aria-pressed=\{thread\.id === selectedThreadId\}/,
    'thread list button must expose its selected state');
  assert.match(sidebar, /aria-pressed=\{bot\.id === selectedBotId\}[\s\S]{0,100}onClick=\{\(\) => onSelect\(bot\.id\)\}/,
    'collapsed bot avatar must expose the same selected state');
});
