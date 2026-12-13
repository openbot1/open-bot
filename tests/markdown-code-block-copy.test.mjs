import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

test('fenced code blocks expose a native, named copy button for their original source', () => {
  const source = read('apps/desktop/src/renderer/components/Markdown.tsx');
  assert.match(source, /<CodeCopyButton code=\{block\.text\} \/>/);
  assert.match(source, /<button[\s\S]*?type="button"/);
  assert.match(source, /aria-label=\{t\('chat\.copyCode'\)\}/);
  assert.match(source, /data-testid="md-code-copy"/);
});

test('copy feedback is announced politely and clipboard fallback is cleaned up', () => {
  const source = read('apps/desktop/src/renderer/components/Markdown.tsx');
  assert.match(source, /role="status" aria-live="polite" aria-atomic="true"/);
  assert.match(source, /navigator\.clipboard\?\.writeText\(text\)/);
  assert.match(source, /textarea\.value = text/);
  assert.match(source, /textarea\.select\(\)/);
  assert.match(source, /document\.execCommand\('copy'\)/);
  assert.match(source, /finally \{[\s\S]*?textarea\?\.remove\(\)/);
});

test('clipboard fallback restores keyboard focus after removing its temporary textarea', () => {
  const source = read('apps/desktop/src/renderer/components/Markdown.tsx');
  assert.match(source, /const buttonRef = useRef<HTMLButtonElement>\(null\)/);
  assert.match(source, /copyCode\(code, buttonRef\.current\)/);
  assert.match(source, /setResult\('idle'\)[\s\S]*?copyCode\(code, buttonRef\.current\)/);
  assert.match(source, /ref=\{buttonRef\}[\s\S]*?type="button"/);
  assert.match(
    source,
    /textarea\?\.remove\(\);[\s\S]*?restoreFocus\?\.isConnected[\s\S]*?restoreFocus\.focus\(\{ preventScroll: true \}\)/,
  );
});

test('copy labels and success/failure feedback are present in every desktop locale', () => {
  for (const locale of ['en', 'vi', 'es', 'fr', 'ja', 'zh']) {
    const messages = JSON.parse(read(`apps/desktop/src/renderer/i18n/locales/${locale}.json`).toString());
    for (const key of ['chat.copyCode', 'chat.codeCopied', 'chat.codeCopyFailed']) {
      assert.equal(typeof messages[key], 'string', `${locale} is missing ${key}`);
      assert.ok(messages[key].trim().length > 0, `${locale}.${key} is empty`);
    }
  }
});
