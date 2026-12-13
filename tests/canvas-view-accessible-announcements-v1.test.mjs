import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const canvasView = readFileSync(
  path.join(repoRoot, 'apps/desktop/src/renderer/components/CanvasView.tsx'),
  'utf8',
);

test('CanvasView exposes loading, errors, and operation feedback to assistive technology', () => {
  assert.match(canvasView, /loading && <p role="status" data-testid="canvas-loading">/);
  assert.match(canvasView, /error && <p className="error" role="alert" data-testid="canvas-error">/);
  assert.match(canvasView, /notice && <p role="status" data-testid="canvas-notice">/);
  assert.match(canvasView, /viewLoading && <p role="status" data-testid="canvas-view-loading">/);
});
