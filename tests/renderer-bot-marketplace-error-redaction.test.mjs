import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/BotMarketplaceView.tsx', import.meta.url),
  'utf8',
);

test('Bot Marketplace search and mutation errors are redacted before display', () => {
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.equal(source.split("setError(String(redactToolEventValue((err as Error).message || t('marketplace.loadError'))))").length - 1, 1);
  assert.equal(source.split("setActionError(String(redactToolEventValue((err as Error).message || t('botMarketplace.installError'))))").length - 1, 4);
  assert.ok(!source.includes("setError((err as Error).message || t('marketplace.loadError'))"));
  assert.ok(!source.includes("setActionError((err as Error).message || t('botMarketplace.installError'))"));
  assert.ok(source.includes('if (isCurrentAction(requestId)) setActionError(String(redactToolEventValue('));
});
