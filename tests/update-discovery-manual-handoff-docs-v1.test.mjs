import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const contract = fs.readFileSync(
  path.join(here, '..', 'docs', 'ops', 'UPDATE-DISCOVERY-MANUAL-HANDOFF-ACCEPTANCE.md'),
  'utf8',
);

test('1. This is a pre-artifact documentation contract, not native acceptance', () => {
  assert.ok(contract.includes('Update Discovery & Manual Handoff — Acceptance Contract'));
  assert.ok(contract.includes('S4 pre-artifact evidence slice'));
  assert.ok(contract.includes('not S4 Native Acceptance itself'));
  assert.ok(contract.includes('documentation/evidence contract only'));
  assert.ok(contract.includes('does not add updater functionality'));
  assert.ok(contract.includes('Keep this PR Open/Draft/HOLD'));
});

test('2. Startup, periodic and manual triggers are represented', () => {
  assert.ok(contract.includes('startup'));
  assert.ok(contract.includes('periodic'));
  assert.ok(contract.includes('manual'));
  assert.ok(contract.includes('default periodic interval is six hours'));
});

test('3. Stable and prerelease tracks are kept distinct', () => {
  assert.ok(contract.includes('GitHub Releases latest endpoint'));
  assert.ok(contract.includes('dogfood'));
  assert.ok(contract.includes('nightly'));
  assert.ok(contract.includes('lab'));
  assert.ok(contract.includes('does not treat a different channel as a match'));
});

test('4. Disabled and unconfigured feeds fail safely', () => {
  assert.ok(contract.includes('disabled updater environment flag'));
  assert.ok(contract.includes('unconfigured non-stable feed'));
  assert.ok(contract.includes('without making a network request'));
  assert.ok(contract.includes('deliberate no-network stub'));
});

test('5. Feed failures never report an available update', () => {
  assert.ok(contract.includes('checkFailed: true'));
  assert.ok(contract.includes('available: false'));
  assert.ok(contract.includes('allow a later scheduled check to retry'));
  assert.ok(contract.includes('unexpected redirects'));
});

test('6. Draft and unpublished releases are not update candidates', () => {
  assert.ok(contract.includes('must be published, not draft'));
  assert.ok(contract.includes('A draft release is not a user-downloadable update'));
  assert.ok(contract.includes('No matching release means'));
});

test('7. Release and asset metadata are validated before availability', () => {
  assert.ok(contract.includes('canonical for this repository and tag'));
  assert.ok(contract.includes('positive size'));
  assert.ok(contract.includes('syntactically valid SHA-256 digest metadata'));
  assert.ok(contract.includes('expected configured installer targets'));
});

test('8. API digest metadata is not a signature or provenance proof', () => {
  assert.ok(contract.includes('not, by itself:'));
  assert.ok(contract.includes('proof of Authenticode validity'));
  assert.ok(contract.includes('notarization, stapling, or Gatekeeper acceptance'));
  assert.ok(contract.includes('proof of build provenance'));
  assert.ok(contract.includes('Never label a feed metadata digest as a signature'));
});

test('9. Manual handoff is restricted to the official release page', () => {
  assert.ok(contract.includes('github.com/openbot1/open-bot/releases/'));
  assert.ok(contract.includes('reject lookalike hosts'));
  assert.ok(contract.includes('Opening a release page is not downloading'));
  assert.ok(contract.includes('never starts an implicit download or install'));
});

test('10. No-install invariant remains explicit', () => {
  assert.ok(contract.includes('quitAndInstallUpdate()'));
  assert.ok(contract.includes('installed: false'));
  assert.ok(contract.includes('must not quit or replace its running files'));
  assert.ok(contract.includes('missing release, failed check, or disabled updater'));
});

test('11. electron-updater auto-install remains out of scope', () => {
  assert.ok(contract.includes('latest*.yml'));
  assert.ok(contract.includes('does not currently use electron-updater'));
  assert.ok(contract.includes('Do not add an electron-updater feed'));
  assert.ok(contract.includes('self-update behavior'));
});

test('12. Future dynamic checks are explicitly NOT RUN / BLOCKED', () => {
  assert.ok(contract.includes('NOT RUN / BLOCKED'));
  assert.ok(contract.includes('real published stable release'));
  assert.ok(contract.includes('wrong-channel and draft releases are ignored'));
  assert.ok(contract.includes('independently downloaded artifact'));
  assert.ok(contract.includes('Native installation, first-run, upgrade/data preservation, rollback'));
});

test('13. Native acceptance remains dependent on signed artifacts', () => {
  assert.ok(contract.includes('signed artifacts from S3 exist'));
  assert.ok(contract.includes('independently verified'));
  assert.ok(contract.includes('Keep S4 Native Acceptance blocked'));
  assert.ok(contract.includes('release-owner GO blocked'));
});

test('14. Existing source-of-truth documents are referenced', () => {
  assert.ok(contract.includes('apps/desktop/src/main/updateService.ts'));
  assert.ok(contract.includes('docs/update-tracks.md'));
  assert.ok(contract.includes('docs/RELEASING.md'));
  assert.ok(contract.includes('docs/TESTING.md'));
  assert.ok(contract.includes('docs/ops/CLEAN-INSTALL-FIRST-RUN-VERIFICATION.md'));
  assert.ok(contract.includes('docs/ops/UPGRADE-DATA-PRESERVATION-VERIFICATION.md'));
});

test('15. This slice does not claim tests, artifacts, signatures or installation', () => {
  assert.ok(contract.includes('NO RELEASE DISCOVERY, DOWNLOAD, INSTALL, OR NATIVE TEST IS CLAIMED'));
  assert.ok(contract.includes('No test process, build, CI dispatch'));
  assert.ok(contract.includes('signature verification, notarization, stapling, installation'));
  assert.ok(contract.includes('Static source comparison is not test execution'));
  assert.ok(contract.includes('does not unblock Drift-26'));
});
