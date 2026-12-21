import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const root = new URL('../apps/desktop/src/renderer/', import.meta.url);
const markdown = readFileSync(new URL('components/Markdown.tsx', root), 'utf8');
const locales = ['en', 'vi', 'es', 'fr', 'ja', 'zh'];

test('remote Markdown images never create an img request before explicit user consent', () => {
  assert.match(markdown, /function RemoteMarkdownImage/);
  assert.match(markdown, /const \[requested, setRequested\] = useState\(false\)/);
  assert.match(markdown, /if \(!requested\) \{/);
  assert.match(markdown, /<RemoteMarkdownImage key=\{i\} src=\{node\.src\} alt=\{node\.alt\} \/>/);
  assert.match(markdown, /referrerPolicy="no-referrer"/);
  assert.match(markdown, /aria-label=\{t\('chat\.remoteImageConsent', \{ host \}\)\}/);
  assert.match(markdown, /aria-label=\{t\('chat\.loadRemoteImage', \{ host \}\)\}/);
  assert.match(markdown, /onError=\{\(\) => setFailed\(true\)\}/);
});

test('remote image consent copy is localized across supported languages', () => {
  for (const locale of locales) {
    const data = JSON.parse(readFileSync(new URL('i18n/locales/' + locale + '.json', root), 'utf8'));
    for (const key of [
      'chat.remoteImageConsent',
      'chat.loadRemoteImage',
      'chat.hideRemoteImage',
      'chat.remoteImageLoadFailed',
    ]) {
      assert.equal(typeof data[key], 'string', locale + ' missing ' + key);
      assert.ok(data[key].length > 0, locale + ' empty ' + key);
    }
    assert.ok(data['chat.remoteImageConsent'].includes('{host}'), locale + ' must disclose the host');
  }
});
