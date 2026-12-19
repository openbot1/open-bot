import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const COMPONENT = path.join(REPO, 'apps/desktop/src/renderer/components/DoctorTeamPanel.tsx');
const STYLES = path.join(REPO, 'apps/desktop/src/renderer/components/DoctorTeamPanel.css');
const LOCALES = ['vi', 'en', 'zh', 'ja', 'es', 'fr'];

const read = (file) => fs.readFileSync(file, 'utf8');

test('Doctor & Team workspace scopes diagnostics to the currently selected bot', () => {
  const source = read(COMPONENT);
  assert.ok(source.includes('activeBotIdRef.current = activeBotId'));
  assert.ok(source.includes('doctorRunSeqRef.current += 1'));
  assert.ok(source.includes('doctorRunSeqRef.current !== runSeq'));
  assert.ok(source.includes('activeBotIdRef.current !== targetBotId'));
  assert.ok(source.includes('checksBotId === activeBotId'));
  assert.ok(source.includes('data-testid="doctor-team-summary"'));
  for (const status of ['pass', 'warn', 'fail']) {
    assert.ok(source.includes(`data-testid="doctor-team-summary-${status}"`));
  }
});

test('Doctor & Team sections expose headings, busy state and announced outcomes', () => {
  const source = read(COMPONENT);
  for (const heading of ['doctor', 'team', 'engine']) {
    assert.ok(source.includes(`aria-labelledby="doctor-team-${heading}-heading"`));
  }
  assert.ok(source.includes('aria-busy={doctorRunning}'));
  assert.ok(source.includes('aria-busy={teamLoading || teamBusy !== null}'));
  assert.ok(source.includes('aria-busy={redetecting || savingEngine}'));
  assert.ok(source.includes('role="alert"'));
  assert.ok(source.includes('role="status"'));
  assert.ok(source.includes('aria-live="polite"'));
  assert.ok(source.includes('role="group" aria-labelledby="doctor-team-import-conflicts-heading"'));
  assert.ok(source.includes('disabled={savingEngine || redetecting}'));
  assert.ok(source.includes('disabled={!engineChanged || savingEngine || redetecting}'));
});

test('Doctor & Team workspace styles stay responsive and keyboard/high-contrast usable', () => {
  const styles = read(STYLES);
  assert.match(styles, /\.doctor-team-section\s*\{/);
  assert.match(styles, /\.doctor-team-check-summary\s*\{/);
  assert.match(styles, /\.doctor-team-engine-grid\s*\{/);
  assert.match(styles, /@media \(max-width: 640px\)/);
  assert.match(styles, /:focus-visible/);
  assert.match(styles, /@media \(forced-colors: active\)/);
  assert.match(styles, /var\(--border\)/);
});

test('Doctor & Team UI reuses translated keys in all shipped locales', () => {
  const source = read(COMPONENT);
  const used = [...source.matchAll(/t\('([a-z][a-zA-Z0-9_]*\.[a-zA-Z0-9_.]+)'/g)].map((match) => match[1]);
  for (const locale of LOCALES) {
    const dict = JSON.parse(read(path.join(REPO, 'apps/desktop/src/renderer/i18n/locales', `${locale}.json`)));
    for (const key of used) {
      assert.equal(typeof dict[key], 'string', `${locale} missing ${key}`);
      assert.ok(dict[key].trim().length > 0, `${locale} empty ${key}`);
    }
  }
});
