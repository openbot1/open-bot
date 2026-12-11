import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/EngineStatusView.tsx'),
  'utf8',
);

test('engine row controls expose localized accessible names containing the target engine', () => {
  const bindings = [
    "aria-label={`${t('settings.enginesEnabled')}: ${engine.label}`}",
    "aria-label={`${t('settings.enginesRedetectOne')}: ${engine.label}`}",
    "aria-label={`${t('settings.customCliEdit')}: ${engine.label}`}",
    "aria-label={`${t('settings.customCliRemove')}: ${engine.label}`}",
  ];

  for (const binding of bindings) {
    assert.ok(SOURCE.includes(binding), `missing per-engine accessible name: ${binding}`);
  }
});

test('engine row accessible names do not change action targets or pending-state guards', () => {
  assert.ok(SOURCE.includes('onToggle(engine.kind, e.target.checked)'));
  assert.ok(SOURCE.includes('onRedetectOne(engine.kind)'));
  assert.ok(SOURCE.includes('disabled={redetectingKind === engine.kind}'));
  assert.ok(SOURCE.includes('onEditCustom(engine)'));
  assert.ok(SOURCE.includes('onRemoveCustom(engine)'));
});
