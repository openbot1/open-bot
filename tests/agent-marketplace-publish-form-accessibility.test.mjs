import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/AgentMarketplaceView.tsx', import.meta.url),
  'utf8',
);

test('Agent Marketplace publish fields have unique IDs and associated visible labels', () => {
  assert.ok(source.includes('const publishFormBaseId = useId();'));
  assert.ok(source.includes('const publishBotSelectId = `${publishFormBaseId}-bot`;'));
  assert.ok(source.includes('const publishDescriptionInputId = `${publishFormBaseId}-description`;'));
  assert.ok(source.includes('<label htmlFor={publishBotSelectId}>{t(\'marketplace.publishBotLabel\')}</label>'));
  assert.ok(source.includes('<select id={publishBotSelectId}'));
  assert.ok(source.includes('<label htmlFor={publishDescriptionInputId}>{t(\'marketplace.publishDescriptionLabel\')}</label>'));
  assert.ok(source.includes('<input\n            id={publishDescriptionInputId}'));
});

test('Agent Marketplace keeps error and success live regions mounted while empty', () => {
  assert.ok(source.includes("const EMPTY_LIVE_REGION_STYLE = {"));
  assert.ok(source.includes("style={error ? undefined : EMPTY_LIVE_REGION_STYLE}"));
  assert.ok(source.includes("style={loading || notice ? undefined : EMPTY_LIVE_REGION_STYLE}"));
  const errorStart = source.indexOf("className={error ? 'error' : undefined}");
  const errorEnd = source.indexOf('</p>', errorStart);
  assert.ok(errorStart >= 0 && errorEnd > errorStart);
  const errorRegion = source.slice(errorStart, errorEnd);
  assert.ok(errorRegion.includes('role="alert"'));
  assert.ok(errorRegion.includes('aria-live="assertive"'));
  assert.ok(errorRegion.includes('{error}'));
  const statusStart = source.indexOf("className={loading ? 'hint' : notice ? 'success' : undefined}");
  const statusEnd = source.indexOf('</p>', statusStart);
  assert.ok(statusStart >= 0 && statusEnd > statusStart);
  const statusRegion = source.slice(statusStart, statusEnd);
  assert.ok(statusRegion.includes('role="status"'));
  assert.ok(statusRegion.includes('aria-live="polite"'));
  assert.ok(statusRegion.includes("{loading ? t('marketplace.loading') : notice}"));
  assert.ok(!source.slice(Math.max(0, errorStart - 80), errorStart).includes('{error && ('));
});

test('Agent Marketplace publish field labels exist in all supported locales', () => {
  for (const locale of ['en', 'es', 'fr', 'ja', 'vi', 'zh']) {
    const messages = JSON.parse(readFileSync(
      new URL(`../apps/desktop/src/renderer/i18n/locales/${locale}.json`, import.meta.url),
      'utf8',
    ));
    assert.equal(typeof messages['marketplace.publishBotLabel'], 'string');
    assert.ok(messages['marketplace.publishBotLabel'].trim().length > 0);
    assert.equal(typeof messages['marketplace.publishDescriptionLabel'], 'string');
    assert.ok(messages['marketplace.publishDescriptionLabel'].trim().length > 0);
  }
});
