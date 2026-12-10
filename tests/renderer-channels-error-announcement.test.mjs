import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const COMPONENT = path.join(
  REPO,
  'apps',
  'desktop',
  'src',
  'renderer',
  'components',
  'ChannelsView.tsx',
);

test('ChannelsView exposes its shared error surface as an assertive alert', () => {
  const source = fs.readFileSync(COMPONENT, 'utf8');
  assert.match(
    source,
    /\{error !== '' && <div className="channels-error" role="alert" data-testid="channels-error">\{error\}<\/div>\}/,
    'the single shared error region has alert semantics',
  );
  for (const key of [
    'channels.loadError',
    'channels.createError',
    'channels.updateError',
    'channels.addBotError',
    'channels.removeBotError',
    'channels.moveBotError',
    'channels.replyError',
    'channels.sendError',
  ]) {
    assert.ok(source.includes(key), `existing channel error path remains present: ${key}`);
  }
});
