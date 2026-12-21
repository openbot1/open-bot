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
  assert.ok(component.includes('resolveVoiceV26PanelSnapshot(snapshotProp, uiResourceProp, demoPreview)'));
  assert.ok(component.includes('demoPreview = false'));
  assert.ok(component.includes('return { snapshot: null, isDemo: false }'));
  assert.ok(component.includes('t(\'voice.v26.panel.noSession\')'));
  assert.ok(component.includes('if (demoPreview) return { snapshot: demoVoiceV26StatusSnapshot(), isDemo: true }'));
  assert.ok(!component.includes('snapshotProp ?? uiResourceProp?.snapshot ?? demoVoiceV26StatusSnapshot()'));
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

test('Voice v26 latency is an accessible progress meter against the configured budget', () => {
  assert.match(component, /function budgetPercent\(value: number, budget: number\): number/);
  assert.ok(component.includes('Math.max(0, Math.min(100, (finiteValue / safeBudget) * 100))'));
  assert.ok(component.includes('const latencyPercent = snapshot.latencyMs === null'));
  assert.ok(component.includes('role="meter"'));
  assert.ok(component.includes('aria-valuenow={latencyPercent}'));
  assert.ok(component.includes('const latencyValueText = latencyMs === null'));
  assert.ok(component.includes("aria-valuetext={latencyValueText}"));
  assert.ok(component.includes("String(latencyMs.toLocaleString()) + 'ms / '"));
  assert.ok(component.includes('data-testid="voice-v26-latency-meter"'));
  assert.ok(component.includes("snapshot.overBudget ? ' is-over' : ''"));
  assert.ok(styles.includes('.voice-v26-latency-meter__fill'));
  assert.ok(styles.includes('.voice-v26-latency-meter.is-over .voice-v26-latency-meter__fill'));
  assert.ok(styles.includes('.voice-v26-latency-meter__fill { background: Highlight; }'));
  assert.ok(styles.includes('.voice-v26-latency-meter__fill {\n    transition: none;'));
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

function cssRule(selector) {
  const start = styles.indexOf(selector);
  assert.notEqual(start, -1, `missing theme palette rule: ${selector}`);
  const open = styles.indexOf('{', start);
  const close = styles.indexOf('}', open);
  assert.ok(open >= 0 && close > open, `invalid CSS rule: ${selector}`);
  return styles.slice(open + 1, close);
}

function cssColor(rule, token) {
  const match = rule.match(new RegExp(`--voice-v26-${token}:\\s*(#[0-9a-fA-F]{6})\\s*;`));
  assert.ok(match, `missing status color token ${token}`);
  return match[1];
}

function relativeLuminance(hex) {
  const channels = hex.slice(1).match(/.{2}/g).map((channel) => parseInt(channel, 16) / 255);
  const linear = channels.map((value) => (
    value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  ));
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrastRatio(foreground, background) {
  const a = relativeLuminance(foreground);
  const b = relativeLuminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

test('Voice v26 status text meets WCAG AA contrast in light, dark and paper themes', () => {
  const palettes = [
    { name: 'light', selector: '.voice-v26-panel {', backgrounds: ['#ffffff', '#fbfcfd'] },
    { name: 'manual dark', selector: ':root[data-theme="dark"] .voice-v26-panel {', backgrounds: ['#1a1d21', '#16181c'] },
    { name: 'system dark', selector: ':root:not([data-theme]) .voice-v26-panel {', backgrounds: ['#1a1d21', '#16181c'] },
    { name: 'paper', selector: ':root[data-theme="paper"] .voice-v26-panel {', backgrounds: ['#fffdf6', '#fbf8ef'] },
  ];
  for (const palette of palettes) {
    const rule = cssRule(palette.selector);
    const muted = cssColor(rule, 'muted');
    for (const background of palette.backgrounds) {
      assert.ok(
        contrastRatio(muted, background) >= 4.5,
        `${palette.name} muted text is below 4.5:1 on ${background}`,
      );
    }
    for (const token of ['status-ok', 'status-warn', 'status-bad']) {
      const foreground = cssColor(rule, token);
      for (const background of palette.backgrounds) {
        assert.ok(
          contrastRatio(foreground, background) >= 4.5,
          `${palette.name} ${token} text is below 4.5:1 on ${background}`,
        );
      }
    }
  }
});

test('Voice v26 status and budget updates expose semantic status to assistive technology', () => {
  assert.match(component, /className=\{['"]badge voice-v26-state/);
  assert.match(component, /role="status"/);
  assert.ok(styles.includes('var(--voice-v26-status-ok)'));
  assert.ok(styles.includes('var(--voice-v26-status-warn)'));
  assert.ok(styles.includes('var(--voice-v26-status-bad)'));
  assert.ok(styles.includes('.voice-v26-empty'));
  assert.ok(component.includes('role="status"') && component.includes('voice.v26.panel.noSession'));
});

test('Voice v26 labels resolve in every shipped locale', () => {
  const localeNames = ['en', 'es', 'fr', 'ja', 'vi', 'zh'];
  const keys = new Set([
    ...[...component.matchAll(/t\('([^']+)'\)/g)].map((match) => match[1]),
    ...[...component.matchAll(/labelKey: '([^']+)'/g)].map((match) => match[1]),
    'voice.v26.bargeIn.resumeRemaining',
    'voice.v26.bargeIn.summariseRemainder',
    'voice.v26.bargeIn.dropRemainder',
    'voice.v26.bargeIn.askClarify',
  ]);
  for (const locale of localeNames) {
    const dictionary = JSON.parse(readFileSync(
      new URL(`../apps/desktop/src/renderer/i18n/locales/${locale}.json`, import.meta.url),
      'utf8',
    ));
    for (const key of keys) {
      assert.equal(typeof dictionary[key], 'string', `${locale} missing translation: ${key}`);
      assert.ok(dictionary[key].trim().length > 0, `${locale} has blank translation: ${key}`);
      assert.notEqual(dictionary[key], key, `${locale} falls back to raw locale key: ${key}`);
    }
  }
});
