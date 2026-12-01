import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const workflow = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
const setup = readFileSync(new URL('../.github/scripts/install-linux-test-deps.sh', import.meta.url), 'utf8');

test('Linux full-suite job installs the system tools required by integration tests', () => {
  assert.match(workflow, /name: Install Linux full-suite system tools\n\s+if: runner\.os == 'Linux'\n\s+run: bash \.github\/scripts\/install-linux-test-deps\.sh/);
});

test('Linux dependency setup installs and verifies xdotool, ImageMagick import, and ffmpeg', () => {
  assert.match(setup, /apt-get install[^\n]*xdotool[^\n]*imagemagick[^\n]*ffmpeg/);
  assert.match(setup, /command -v xdotool/);
  assert.match(setup, /command -v import/);
  assert.match(setup, /command -v ffmpeg/);
});
