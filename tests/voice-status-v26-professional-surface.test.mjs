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
  assert.match(component, /snapshotProp \\?\\? uiResourceProp\\?\\.snapshot \\?\\? demoVoiceV26StatusSnapshot\\(\\)/);
  assert.match(component, /const resource = uiResourceProp \\?\\? null/);
  assert.doesNotMatch(component, /useState/);
  assert.match(component, /data-testid="voice-status-panel-v26"/);
  assert.match(component, /onOpenResource\\(resourceUri\\)/);
  assert.match(component, /onResume\\(resume\\)/);
});

test('Voice v26 audio level is an accessible bounded meter with a clamped 0..100 value', () => {
  assert.match(component, /role="meter"/);
  assert.match(component, /aria-valuemin=\\{0\\}/);
  assert.match(component, /aria-valuemax=\\{100\\}/);
  assert.match(component, /aria-valuenow=\\{smoothPercent\\}/);
  assert.match(component, /Number\\.isFinite\\(value\\)/);
  assert.match(component, /Math\\.max\\(0, Math\\.min\\(1, finite\\)\\)/);
  assert.match(component, /data-testid="voice-v26-audio-meter"/);
});

test('Voice v26 workspace is responsive and supports forced-colors', () => {
  assert.match(styles, /grid-template-columns:\\s*repeat\\(auto-fit/);
  assert.match(styles, /@media\\s*\\(max-width:\\s*620px\\)/);
  assert.match(styles, /@media\\s*\\(forced-colors:\\s*active\\)/);
  assert.match(styles, /:focus-visible/);
  assert.match(styles, /@media\\s*\\(prefers-reduced-motion:\\s*reduce\\)/);
});
