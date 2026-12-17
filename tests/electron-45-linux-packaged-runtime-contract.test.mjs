import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('Linux packaged desktop has a deterministic launcher name matching the product', () => {
  const builder = read('apps/desktop/electron-builder.yml');
  const script = read('scripts/ci/verify-linux-packaged-electron.mjs');
  assert.match(builder, /^productName: open-bot$/m);
  assert.match(builder, /^linux:\s*\n\s*executableName: open-bot$/m);
  assert.match(script, /const appPath = path\.join\(appDir, 'open-bot'\)/);
  assert.match(script, /resources', 'app\.asar'/);
});

test('Linux package smoke cannot publish or upload release assets', () => {
  const workflow = read('.github/workflows/linux-packaged-runtime-smoke.yml');
  assert.match(workflow, /permissions:\s*\n\s*contents: read/);
  assert.match(workflow, /npm run dist:linux --workspace=@open-bot\/desktop -- --dir --publish never/);
  assert.match(workflow, /xvfb-run -a node scripts\/ci\/verify-linux-packaged-electron\.mjs/);
  assert.doesNotMatch(workflow, /upload-artifact|contents: write|GH_TOKEN|GITHUB_RELEASE_TOKEN/);
});
