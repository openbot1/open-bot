import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VIEW = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/SkillsView.tsx'),
  'utf8',
);

test('SkillsView exposes list, reload, toggle, and detail failures as an assertive alert', () => {
  assert.match(
    VIEW,
    /\{error && <p className="error" role="alert" data-testid="skills-error">\{error\}<\/p>\}/,
    'the shared error state used by list/reload/toggle/detail failures is announced',
  );
});

test('SkillsView exposes install failure as an alert and confirmed installation as a polite status', () => {
  assert.match(
    VIEW,
    /\{installError && <p className="error" role="alert" data-testid="skills-install-error">\{installError\}<\/p>\}/,
    'installation failure is announced assertively',
  );
  assert.match(
    VIEW,
    /\{installSuccess && <p role="status" aria-live="polite" aria-atomic="true" data-testid="skills-install-success">\{installSuccess\}<\/p>\}/,
    'confirmed installation is announced politely and atomically',
  );
});
