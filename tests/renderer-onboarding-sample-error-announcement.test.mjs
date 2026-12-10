import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = fs.readFileSync(
  path.join(root, 'apps', 'desktop', 'src', 'renderer', 'components', 'OnboardingView.tsx'),
  'utf8',
);

test('the conditional sample-bot creation error is exposed as an alert', () => {
  assert.match(
    source,
    /\{sampleError && <p className="error" role="alert">/,
  );
  assert.match(source, /common\.error/);
});
