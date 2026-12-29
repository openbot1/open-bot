import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const workflow = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
const install = readFileSync(new URL('../.github/scripts/install-linux-test-deps.sh', import.meta.url), 'utf8');
const generate = readFileSync(new URL('../.github/scripts/generate-office-test-fixtures.sh', import.meta.url), 'utf8');
const generator = readFileSync(new URL('../tests/fixtures/gen-office-v087.py', import.meta.url), 'utf8');

test('Linux CI preserves system tools and generates deterministic two-page PDF fixtures before the sharded full suite', () => {
  const installStep = workflow.indexOf('name: Install Linux full-suite system tools');
  const setupPython = workflow.indexOf('name: Set up Python for Linux office fixtures');
  const generateStep = workflow.indexOf('name: Generate office-document test fixtures');
  const fullSuite = workflow.indexOf('name: Test (Linux, under xvfb, eight file shards)');
  assert.ok(installStep >= 0 && setupPython > installStep && generateStep > setupPython && fullSuite > generateStep,
    'Linux dependency installation, Python setup and fixture generation must run in order before the full suite');
  assert.match(workflow, /uses: actions\/setup-python@v5/);
  assert.match(workflow, /python-version: "3\.12"/);
  assert.match(workflow, /run: bash \.github\/scripts\/generate-office-test-fixtures\.sh/);
  assert.match(install, /run_apt install --yes --no-install-recommends apparmor-profiles apparmor-utils bubblewrap xdotool imagemagick ffmpeg/);
  assert.doesNotMatch(install, /libreoffice|soffice/);
  assert.match(install, /readonly APT_COMMAND_TIMEOUT_SECONDS=600/);
  assert.match(install, /readonly APT_MAX_ATTEMPTS=2/);
  assert.match(install, /readonly APT_RETRY_DELAY_SECONDS=10/);
  assert.match(install, /timeout --signal=TERM --kill-after=30s/);
  assert.doesNotMatch(install, /timeout --foreground/);
  assert.match(install, /Acquire::Retries=3/);
  assert.match(install, /Acquire::http::Timeout=30/);
  assert.match(install, /Acquire::https::Timeout=30/);
  assert.match(install, /DPkg::Lock::Timeout=120/);
  assert.match(install, /run_apt update/);
  assert.match(install, /run_apt install --yes --no-install-recommends apparmor-profiles apparmor-utils bubblewrap/);
  assert.match(install, /bwrap-userns-restrict/);
  assert.match(install, /sudo apparmor_parser -r/);
  assert.match(install, /bwrap-userns-ok/);
  assert.match(install, /--unshare-pid/);
  assert.match(install, /AppArmor unprivileged user namespace restriction/);
  assert.doesNotMatch(install, /kernel\\.apparmor_restrict_unprivileged_userns=0/);
  assert.doesNotMatch(install, /sudo apt-get update/);
  assert.doesNotMatch(install, /sudo apt-get install/);
  assert.match(install, /trap restore_apt_sources EXIT/);
  assert.match(install, /Register the restore pair before moving the source/);
  assert.match(generate, /tests\/fixtures\/gen-office-v087\.py/);
  assert.match(generate, /reportlab==5\.2\.0/);
  assert.match(generator, /from reportlab\.pdfgen import canvas/);
  assert.match(generator, /pdf_canvas\.showPage\(\)/);
  assert.doesNotMatch(generator, /soffice|subprocess\.run/);
  for (const fixture of [
    'read-file-v087-sample.pdf',
    'read-file-v087-sample.docx',
    'read-file-v087-sample.xlsx',
    'read-file-v087-scanned.pdf',
    'read-file-v087-corrupt.pdf',
    'read-file-v087-corrupt.docx',
    'read-file-v087-corrupt.xlsx',
    'read-file-v087-encrypted.pdf',
    'read-file-v087-encrypted.docx',
    'read-file-v087-encrypted.xlsx',
  ]) {
    assert.ok(generate.includes(fixture), `fixture check must include ${fixture}`);
  }
});
