import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const component = readFileSync(
  new URL('../apps/desktop/src/renderer/components/VoiceStatusPanelV26.tsx', import.meta.url),
  'utf8',
);
const styles = readFileSync(
  new URL('../apps/desktop/src/renderer/components/VoiceStatusPanelV26.css', import.meta.url),
  'utf8',
);

test('Voice v26 panel always renders the current host snapshot and resource props', () => {
  assert.ok(component.includes('snapshotProp ?? uiResourceProp?.snapshot ?? demoVoiceV26StatusSnapshot()'));
  assert.ok(component.includes('const resource = uiResourceProp ?? null'));
  assert.ok(!component.includes('useState'));
  assert.ok(component.includes('data-testid="voice-status-panel-v26"'));
  assert.ok(component.includes('onOpenResource(resourceUri)'));
  assert.ok(component.includes('onResume(resume)'));
});

test('Voice v26 audio level is an accessible bounded meter with a clamped 0..100 value', () => {
  assert.ok(component.includes('role="meter"'));
  assert.ok(component.includes('aria-valuemin={0}'));
  assert.ok(component.includes('aria-valuemax={100}'));
  assert.ok(component.includes('aria-valuenow={smoothPercent}'));
  assert.ok(component.includes('Number.isFinite(value)'));
  assert.ok(component.includes('Math.max(0, Math.min(1, finite))'));
  assert.ok(component.includes('data-testid="voice-v26-audio-meter"'));
});

test('Voice v26 workspace is responsive and supports forced-colors and reduced motion', () => {
  assert.ok(styles.includes('grid-template-columns: repeat(auto-fit'));
  assert.ok(styles.includes('@media (max-width: 620px)'));
  assert.ok(styles.includes('@media (forced-colors: active)'));
  assert.ok(styles.includes(':focus-visible'));
  assert.ok(styles.includes('@media (prefers-reduced-motion: reduce)'));
});


test('Voice v26 dynamic status labels use complete locale keys', () => {
  for (const key of [
    'voice.v26.panel.idle',
    'voice.v26.panel.noSession',
    'voice.v26.panel.listening',
    'voice.v26.panel.thinking',
    'voice.v26.panel.speaking',
    'voice.v26.panel.interrupted',
    'voice.v26.panel.degraded',
    'voice.v26.panel.error',
    'voice.v26.panel.state',
    'voice.v26.panel.off',
    'voice.v26.panel.light',
    'voice.v26.panel.heavy',
  ]) {
    assert.ok(component.includes(`labelKey: '${key}'`), `missing locale mapping for ${key}`);
  }
  assert.ok(component.includes('t(stateLabelKey)'));
  assert.ok(component.includes('t(degradedLevelLabelKey)'));
  assert.ok(component.includes('t(degradedPolicyLabelKey)'));
  assert.ok(!component.includes("t('voice.v26.panel.' +"));
});
