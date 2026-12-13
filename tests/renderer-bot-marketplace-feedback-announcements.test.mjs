import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VIEW = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/BotMarketplaceView.tsx'),
  'utf8',
);

test('Bot Marketplace load and action failures are atomic alerts', () => {
  assert.match(
    VIEW,
    /\{error && <p style=\{\{ color: '#c00' \}\} role="alert" aria-atomic="true" data-testid="bot-marketplace-load-error">\{error\}<\/p>\}/,
  );
  assert.match(
    VIEW,
    /\{actionError && <p style=\{\{ color: '#c00' \}\} role="alert" aria-atomic="true" data-testid="bot-marketplace-action-error">\{actionError\}<\/p>\}/,
  );
});

test('Bot Marketplace success feedback uses a polite atomic status', () => {
  assert.match(
    VIEW,
    /\{notice && <p style=\{\{ color: '#080' \}\} role="status" aria-live="polite" aria-atomic="true" data-testid="bot-marketplace-success">\{notice\}<\/p>\}/,
  );
});

test('Bot Marketplace retains catalog refresh, install, rating, and workspace actions', () => {
  assert.match(VIEW, /onClick=\{\(\) => void search\(\)\} disabled=\{loading\}/);
  assert.match(VIEW, /onClick=\{\(\) => void handleInstall\(entry\)\}/);
  assert.match(VIEW, /onClick=\{\(\) => void handleRate\(entry, stars\)\}/);
  assert.match(VIEW, /onClick=\{\(\) => void handleInstallToWorkspace\(entry\)\}/);
  assert.match(VIEW, /onClick=\{\(\) => void handleInstallCollection\(collection\)\}/);
});
