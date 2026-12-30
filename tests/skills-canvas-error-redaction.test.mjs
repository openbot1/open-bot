import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  REDACTED_DISPLAY_VALUE,
  redactDisplayValue,
} from '../apps/desktop/src/renderer/components/displayValueRedaction.ts';

const repo = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const renderer = path.join(repo, 'apps/desktop/src/renderer/components');
const skills = fs.readFileSync(path.join(renderer, 'SkillsView.tsx'), 'utf8');
const canvas = fs.readFileSync(path.join(renderer, 'CanvasView.tsx'), 'utf8');

function count(source, snippet) {
  return source.split(snippet).length - 1;
}

test('SkillsView redacts every caught exception before putting it in renderer state', () => {
  assert.ok(skills.includes("import { redactDisplayValue } from './displayValueRedaction';"));
  assert.equal(
    count(skills, "setError(String(redactDisplayValue(e instanceof Error ? e.message : t('skills.loadError'))));"),
    2,
    'initial load and reload failures must both use display-only redaction',
  );
  assert.equal(
    count(skills, "setError(String(redactDisplayValue(e instanceof Error ? e.message : t('skills.toggleError'))));"),
    1,
  );
  assert.equal(
    count(skills, "setError(String(redactDisplayValue(e instanceof Error ? e.message : t('skills.readError'))));"),
    1,
  );
  assert.equal(
    count(skills, "setInstallError(String(redactDisplayValue(e instanceof Error ? e.message : t('skills.installError'))));"),
    1,
  );
  assert.doesNotMatch(skills, /set(?:Install)?Error\(e instanceof Error \? e\.message/);
  assert.match(skills, /role="alert"\s+aria-live="assertive"\s+aria-atomic="true"\s+data-testid="skills-error"/);
  assert.match(skills, /role="alert"\s+aria-live="assertive"\s+aria-atomic="true"\s+data-testid="skills-install-error"/);
});

test('CanvasView redacts every caught exception and announces failures assertively', () => {
  assert.ok(canvas.includes("import { redactDisplayValue } from './displayValueRedaction';"));
  for (const kind of ['loadError', 'readError', 'openInEditorError', 'deleteError']) {
    assert.equal(
      count(canvas, `setError(String(redactDisplayValue(e instanceof Error ? e.message : t('canvas.${kind}'))));`),
      1,
      `Canvas ${kind} must use canonical display-only redaction`,
    );
  }
  assert.doesNotMatch(canvas, /set(?:Error|Notice)\(e instanceof Error \? e\.message/);
  assert.match(canvas, /role="alert"\s+aria-live="assertive"\s+aria-atomic="true"\s+data-testid="canvas-error"/);
});

test('the shared redactor masks credential-bearing display text without mutating source data', () => {
  const token = 'ghp_0123456789abcdefghijkl';
  const source = { authorization: `Bearer ${token}`, detail: 'auth: required' };
  const display = redactDisplayValue(source);
  assert.deepEqual(display, {
    authorization: REDACTED_DISPLAY_VALUE,
    detail: 'auth: required',
  });
  assert.equal(source.authorization, `Bearer ${token}`, 'redaction must not mutate the IPC-owned source value');
});
