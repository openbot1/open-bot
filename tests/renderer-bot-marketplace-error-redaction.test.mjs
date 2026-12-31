import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const helperBuild = await build({
  entryPoints: [fileURLToPath(new URL('../apps/desktop/src/renderer/components/botMarketplaceErrorRedaction.ts', import.meta.url))],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  write: false,
});
const helperUrl = `data:text/javascript;base64,${Buffer.from(helperBuild.outputFiles[0].contents).toString('base64')}`;
const { REDACTED_DISPLAY_VALUE, redactDisplayValue, redactBotMarketplaceErrorMessage } = await import(helperUrl);
const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/BotMarketplaceView.tsx', import.meta.url),
  'utf8',
);

test('all five Bot Marketplace catalog/install/rating exception displays use canonical redaction', () => {
  assert.ok(source.includes("import { redactBotMarketplaceErrorMessage } from './botMarketplaceErrorRedaction';"));
  assert.equal((source.match(/setError\(redactBotMarketplaceErrorMessage\(err, t\('marketplace\.loadError'\)\)\);/g) ?? []).length, 1);
  assert.equal((source.match(/setActionError\(redactBotMarketplaceErrorMessage\(err, t\('botMarketplace\.installError'\)\)\);/g) ?? []).length, 4);
  assert.doesNotMatch(source, /\(err as Error\)\.message/);
  assert.doesNotMatch(source, /window\.openBot\.[^\n]*redactBotMarketplaceErrorMessage/);
});

test('Bot Marketplace catalog and action errors are atomic assertive alerts', () => {
  const alerts = source.match(/role="alert" aria-live="assertive" aria-atomic="true"/g) ?? [];
  assert.equal(alerts.length, 2);
});

test('Marketplace/provider failures redact credentials while preserving ordinary diagnostics', () => {
  const fallback = 'Marketplace operation failed.';
  const fixtures = [
    'Catalog load failed: api_key=INLINE_MARKET_API_KEY',
    'Bot template apply failed: Bearer INLINE_MARKET_BEARER',
    'Published bot import failed: authorization: Basic INLINE_MARKET_BASIC',
    'Marketplace provider failed: https://market-user:INLINE_MARKET_PASSWORD@example.test/catalog',
    'Rating request failed: ghp_0123456789abcdefghijkl',
    'Catalog response failed: session_id=INLINE_MARKET_SESSION',
  ];
  for (const message of fixtures) {
    assert.equal(redactBotMarketplaceErrorMessage(new Error(message), fallback), REDACTED_DISPLAY_VALUE, message);
    assert.equal(redactBotMarketplaceErrorMessage(message, fallback), REDACTED_DISPLAY_VALUE, message);
  }
  for (const message of [
    'The catalog has no matching entries.',
    'This bot is already installed.',
    'Rating could not be saved.',
    'auth: required',
  ]) {
    assert.equal(redactBotMarketplaceErrorMessage(new Error(message), fallback), message);
    assert.equal(redactBotMarketplaceErrorMessage(message, fallback), message);
  }
});

test('unknown failures use localized fallback; display redaction does not mutate marketplace data', () => {
  const fallback = 'Không thể mở chợ bot.';
  assert.equal(redactBotMarketplaceErrorMessage({ message: 'token=INLINE_UNKNOWN' }, fallback), fallback);
  assert.equal(redactBotMarketplaceErrorMessage(null, fallback), fallback);
  const original = { id: 'local-template', config: { api_key: 'INLINE_SOURCE_MARKETPLACE_KEY' } };
  const display = redactDisplayValue(original);
  assert.deepEqual(display, { id: 'local-template', config: { api_key: REDACTED_DISPLAY_VALUE } });
  assert.equal(original.config.api_key, 'INLINE_SOURCE_MARKETPLACE_KEY');
  assert.ok(source.includes("'marketplace-v2:install', 'installMarketplaceV2', entry.id"));
  assert.ok(source.includes("'marketplace-v2:rate'"));
});
