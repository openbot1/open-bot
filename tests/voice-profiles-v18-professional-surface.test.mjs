import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const component = readFileSync(
  new URL('../apps/desktop/src/renderer/components/VoiceProfilesV18Panel.tsx', import.meta.url),
  'utf8',
);
const styles = readFileSync(
  new URL('../apps/desktop/src/renderer/components/VoiceProfilesV18Panel.css', import.meta.url),
  'utf8',
);

test('Voice Profiles v18 is a responsive, semantic workspace over the current host snapshot', () => {
  assert.match(component, /data-testid="voice-profiles-v18-panel"/);
  assert.match(component, /aria-labelledby="voice-v18-profiles-heading"/);
  assert.match(component, /data-testid="voice-v18-profile-list"/);
  assert.match(component, /className="voice-v18-profile-card"/);
  assert.match(component, /profilesProp \?\? demoVoiceProfilesV18Panel\(\)/);
  assert.match(component, /budgetProp \?\? demoVoiceBudgetV18Panel\(\)/);
  assert.doesNotMatch(component, /useState/);
  assert.match(component, /row\.activeForBots/);
  assert.match(component, /row\.usageTurns\.toLocaleString\(\)/);
});

test('Voice Profiles v18 presents budget metrics as measured values without invented percentages', () => {
  assert.match(component, /data-testid="voice-v18-minutes"/);
  assert.match(component, /data-testid="voice-v18-tts-tokens"/);
  assert.match(component, /data-testid="voice-v18-stt-tokens"/);
  assert.match(component, /data-testid="voice-v18-degraded-turns"/);
  assert.match(component, /data-testid="voice-v18-blocked-turns"/);
  assert.match(component, /budget\.summary/);
  assert.doesNotMatch(component, /percentUsed|aria-valuenow|progressbar/);
});

test('Voice Profiles v18 layout adapts to narrow viewports and forced-colors', () => {
  assert.match(styles, /grid-template-columns:\s*repeat\(auto-fit/);
  assert.match(styles, /@media\s*\(max-width:\s*560px\)/);
  assert.match(styles, /@media\s*\(forced-colors:\s*active\)/);
  assert.match(styles, /overflow-wrap:\s*anywhere/);
  assert.match(styles, /\.voice-v18-budget-level--ok/);
  assert.match(styles, /\.voice-v18-profile-card__footer/);
});

test('Voice Profiles v18 labels each fallback dataset as sample data', () => {
  assert.match(component, /const profilesAreSample = profilesProp == null/);
  assert.match(component, /const budgetIsSample = budgetProp == null/);
  assert.match(component, /profilesAreSample \? \([\s\S]*?data-testid="voice-v18-profiles-sample"/);
  assert.match(component, /budgetIsSample \? \([\s\S]*?data-testid="voice-v18-budget-sample"/);
  assert.equal((component.match(/t\('voice\.realtime\.v18\.sampleData'\)/g) ?? []).length, 2);
});

test('Voice Profiles v18 sample-data label is translated in all shipped locales', () => {
  for (const locale of ['en', 'es', 'fr', 'ja', 'vi', 'zh']) {
    const dictionary = JSON.parse(readFileSync(
      new URL('../apps/desktop/src/renderer/i18n/locales/' + locale + '.json', import.meta.url),
      'utf8',
    ));
    assert.equal(typeof dictionary['voice.realtime.v18.sampleData'], 'string', locale + ' sample label');
    assert.ok(dictionary['voice.realtime.v18.sampleData'].trim().length > 0, locale + ' non-empty sample label');
  }
});
