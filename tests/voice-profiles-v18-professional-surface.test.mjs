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
