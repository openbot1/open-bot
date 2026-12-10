import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VIEW = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/DoctorTeamPanel.tsx'),
  'utf8',
);

test('Doctor, team, and engine failures are exposed as assertive atomic alerts', () => {
  const alerts = [
    ['doctor run failure', /\{doctorError !== '' && <p className="error" role="alert" aria-atomic="true" data-testid="doctor-team-doctor-error">\{doctorError\}<\/p>\}/],
    ['team load/import failure', /<p className="error" role="alert" aria-atomic="true" data-testid="doctor-team-error">\s*\{teamError\}\s*<\/p>/],
    ['model rail failure', /\{railError !== '' && <p className="error" role="alert" aria-atomic="true" data-testid="doctor-team-rail-error">\{railError\}<\/p>\}/],
    ['engine save/redetect failure', /\{engineError !== '' && <p className="error" role="alert" aria-atomic="true" data-testid="doctor-team-engine-error">\{engineError\}<\/p>\}/],
  ];
  for (const [name, pattern] of alerts) {
    assert.match(VIEW, pattern, name + ' is announced assertively');
  }
});

test('team import/export and engine-save outcomes are polite atomic status announcements', () => {
  assert.match(
    VIEW,
    /\{teamNotice !== '' && <p className="hint" role="status" aria-live="polite" aria-atomic="true" data-testid="doctor-team-notice">\{teamNotice\}<\/p>\}/,
    'team import/export outcome is announced politely',
  );
  assert.match(
    VIEW,
    /\{engineNotice !== '' && <p className="hint" role="status" aria-live="polite" aria-atomic="true" data-testid="doctor-team-engine-notice">\{engineNotice\}<\/p>\}/,
    'saved engine outcome is announced politely',
  );
});
