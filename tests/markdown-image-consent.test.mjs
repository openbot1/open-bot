import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const root = new URL('../apps/desktop/src/renderer/', import.meta.url);
const markdown = readFileSync(new URL('components/Markdown.tsx', root), 'utf8');
const locales = ['en', 'vi', 'es', 'fr', 'ja', 'zh'];

test('remote Markdown images never create an img request before explicit user consent', () => {
  const remoteImage = readFileSync(new URL('components/RemoteImageWithConsent.tsx', root), 'utf8');
  assert.ok(markdown.includes("import RemoteImageWithConsent from './RemoteImageWithConsent';"));
  assert.ok(markdown.includes("case 'image':\n            return <RemoteImageWithConsent key={`${i}:${node.src}`} src={node.src} alt={node.alt} />;"));
  assert.ok(remoteImage.includes('export default function RemoteImageWithConsent'));
  assert.ok(remoteImage.includes('const [requested, setRequested] = useState(false)'));
  assert.ok(remoteImage.includes('if (!requested) {'));
  assert.ok(remoteImage.includes('referrerPolicy="no-referrer"'));
  assert.ok(remoteImage.includes("aria-label={t('chat.remoteImageConsent', { host })}"));
  assert.ok(remoteImage.includes("aria-label={t('chat.loadRemoteImage', { host })}"));
  assert.ok(remoteImage.includes('onError={() => setFailed(true)}'));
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

test('renderer CSP explicitly permits local and consented remote images only in the image directive', () => {
  const html = readFileSync(new URL('../apps/desktop/src/renderer/index.html', import.meta.url), 'utf8');
  assert.ok(html.includes("img-src 'self' data: http: https:;"), 'CSP must explicitly declare image sources');
  assert.match(html, /default-src 'self'; script-src 'self'; worker-src 'self'; img-src 'self' data: http: https:; object-src 'none'; base-uri 'self'; form-action 'none'/);
});

test('structured MCP Apps remote images share the explicit consent and no-referrer implementation', () => {
  const mcp = readFileSync(new URL('components/McpAppsRenderV2.tsx', root), 'utf8');
  const shared = readFileSync(new URL('components/RemoteImageWithConsent.tsx', root), 'utf8');
  assert.ok(mcp.includes('RemoteImageWithConsent'));
  assert.match(mcp, /node\.src\.startsWith\('ui:\/\/'\)/);
  assert.match(shared, /referrerPolicy="no-referrer"/);
  assert.match(shared, /chat\.remoteImageConsent/);
});
test('remote image consent is bound to the exact Markdown source URL', () => {
  const source = readFileSync(new URL('../apps/desktop/src/renderer/components/Markdown.tsx', import.meta.url), 'utf8');
  assert.ok(source.includes('key={`${i}:${node.src}`}'), 'a changed image URL must receive a fresh consent component');
});
