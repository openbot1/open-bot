import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const componentPath = path.join(
  root,
  'apps',
  'desktop',
  'src',
  'renderer',
  'components',
  'OnboardingView.tsx',
);
const source = fs.readFileSync(componentPath, 'utf8');
const appSource = fs.readFileSync(path.join(root, 'apps', 'desktop', 'src', 'renderer', 'App.tsx'), 'utf8');
const appStyles = fs.readFileSync(path.join(root, 'apps', 'desktop', 'src', 'renderer', 'styles.css'), 'utf8');
const css = fs.readFileSync(
  path.join(path.dirname(componentPath), 'OnboardingView.css'),
  'utf8',
);

test('first-run onboarding is a labelled, busy-aware setup workspace', () => {
  // SkillsView smoke uses this stable selector to detect fresh-profile onboarding.
  assert.match(source, /className="onboarding onboarding-screen"/);
  assert.match(source, /aria-labelledby="onboarding-title"/);
  assert.match(source, /aria-describedby="onboarding-intro"/);
  assert.match(source, /aria-busy=\{creatingSample\}/);
  assert.match(source, /const stripStepOrdinal = \(title: string\) => title\.replace\(\/\^\\s\*\\d\+\\\.\\s\*\//);
  assert.match(source, /<h1 id="onboarding-title">/);
});

test('all three setup steps and local-first model paths remain visible', () => {
  assert.match(source, /onboarding\.step1Title/);
  assert.match(source, /onboarding\.step2Title/);
  assert.match(source, /stripStepOrdinal\(t\('onboarding\.step1Title'\)\)/);
  assert.match(source, /stripStepOrdinal\(t\('onboarding\.step2Title'\)\)/);
  assert.match(source, /stripStepOrdinal\(t\('onboarding\.step3Title'\)\)/);
  assert.match(source, /onboardingModelPaths\(\)\.map\(\(p\) =>/);
  assert.match(source, /data-model-path=\{p\.id\}/);
  assert.match(css, /\.onboarding-screen\.onboarding \{\s*max-width: 1080px;/);
  assert.ok(css.includes('grid-template-columns: minmax(180px, 1.05fr) minmax(220px, 0.95fr)'), 'tablet widths must not leave either onboarding column below its readable minimum');
});

test('creation actions preserve callback wiring and announce busy or error states', () => {
  assert.match(source, /disabled=\{creatingSample\}/);
  assert.match(source, /onClick=\{onCreateSample\}/);
  assert.match(source, /onClick=\{onCreateBot\}/);
  assert.match(source, /onClick=\{onDismiss\}/);
  assert.match(source, /className="row onboarding-actions-primary"/, 'retain the current shared row hook used by existing workspace acceptance tests');
  assert.match(source, /className="btn onboarding-create-sample"/, 'the sample action remains a primary shared button');
  const createOwnStart = source.indexOf('className="btn secondary onboarding-create-own"');
  const createOwnEnd = source.indexOf('>', createOwnStart);
  assert.ok(source.slice(createOwnStart, createOwnEnd).includes('disabled={creatingSample}'), 'creating a sample must prevent starting a second bot-creation flow');
  const dismissStart = source.indexOf('className="onboarding-dismiss"');
  const dismissEnd = source.indexOf('>', dismissStart);
  assert.ok(source.slice(dismissStart, dismissEnd).includes('disabled={creatingSample}'), 'creating a sample must prevent dismissal before the transaction finishes');
  assert.match(
    source,
    /<span className="onboarding-status" role="status" aria-live="polite" aria-atomic="true">\s*\{creatingSample \? t\('onboarding\.creatingSample'\) : ''\}\s*<\/span>/,
    'sample creation progress must be announced in a live region outside the disabled button',
  );
  assert.doesNotMatch(source, /<span aria-live="polite"/, 'disabled button label is not the live region');
  const busySectionEnd = source.indexOf('</section>');
  const statusRegionStart = source.indexOf('<span className="onboarding-status"');
  assert.ok(statusRegionStart > busySectionEnd, 'the live status must be outside the aria-busy section so progress is not deferred');
  assert.match(css, /\.onboarding-status \{[\s\S]*?position: absolute;[\s\S]*?clip: rect\(0, 0, 0, 0\);/);
  assert.match(source, /role="alert"/);
  assert.ok(appSource.includes("import { redactDisplayValue } from './components/displayValueRedaction';"));
  assert.ok(appSource.includes('const safeError = redactDisplayValue(rawError);'));
});

test('sample bot creation is single-flight and always clears its synchronous guard', () => {
  assert.ok(appSource.includes('const sampleCreatingRef = useRef(false);'));
  const start = appSource.indexOf('const createSampleBot = async () => {');
  const end = appSource.indexOf('\n  /** v0.62 (UI-13): delete starts', start);
  assert.ok(start >= 0 && end > start, 'sample creation handler must remain discoverable');
  const handler = appSource.slice(start, end);
  assert.ok(handler.includes('if (sampleCreatingRef.current) return;'));
  assert.ok(handler.includes('sampleCreatingRef.current = true;'));
  assert.ok(
    handler.indexOf('sampleCreatingRef.current = true;') < handler.indexOf('setSampleCreating(true);'),
    'the synchronous guard must engage before the React busy-state update',
  );
  assert.ok(
    handler.includes('} finally {\n      sampleCreatingRef.current = false;\n      setSampleCreating(false);\n    }'),
    'the guard and busy state must be released after both success and failure',
  );
});

test('the app shell stays viewport-bounded so onboarding has one vertical scroll owner', () => {
  assert.match(appStyles, /\.app \{[^}]*height: 100vh;[^}]*overflow: hidden;/);
  assert.match(appStyles, /\.main \{[^}]*display: flex;[^}]*min-width: 0;/);
});

test('onboarding presentation is responsive and supports reduced motion and forced colors', () => {
  assert.match(source, /OnboardingView\.css/);
  assert.match(css, /@media \(max-width: 960px\)/);
  assert.match(css, /@media \(max-width: 420px\)/);
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.match(css, /forced-colors: active/);
  assert.match(css, /:focus-visible/);
});

function onboardingCssRule(selector) {
  const start = css.indexOf(selector);
  assert.notEqual(start, -1, `missing onboarding theme rule: ${selector}`);
  const open = css.indexOf('{', start);
  const close = css.indexOf('}', open);
  assert.ok(open >= 0 && close > open, `invalid CSS rule: ${selector}`);
  return css.slice(open + 1, close);
}

function onboardingLuminance(hex) {
  const channels = hex.slice(1).match(/.{2}/g).map((channel) => parseInt(channel, 16) / 255);
  const linear = channels.map((value) => (
    value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  ));
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

test('Onboarding muted and error text meet WCAG AA in every app theme', () => {
  const palettes = [
    { name: 'light', selector: '.onboarding-screen {', backgrounds: ['#ffffff', '#fbfcfd'] },
    { name: 'manual dark', selector: ':root[data-theme="dark"] .onboarding-screen {', backgrounds: ['#1C1C1F', '#131315'] },
    { name: 'system dark', selector: ':root:not([data-theme]) .onboarding-screen {', backgrounds: ['#1C1C1F', '#131315'] },
    { name: 'paper', selector: ':root[data-theme="paper"] .onboarding-screen {', backgrounds: ['#fffdf6', '#fbf8ef'] },
  ];
  for (const palette of palettes) {
    const rule = onboardingCssRule(palette.selector);
    for (const token of ['muted', 'danger']) {
      const match = rule.match(new RegExp(`--onboarding-${token}:\\s*(#[0-9a-fA-F]{6})\\s*;`));
      assert.ok(match, `${palette.name} missing ${token} foreground`);
      const foreground = onboardingLuminance(match[1]);
      for (const backgroundColor of palette.backgrounds) {
        const background = onboardingLuminance(backgroundColor);
        const contrast = (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
        assert.ok(
          contrast >= 4.5,
          `${palette.name} ${token} contrast is ${contrast.toFixed(2)}:1 on ${backgroundColor}`,
        );
      }
    }
  }
});


test('Onboarding uses the Obsidian & Signal palette and has no legacy blue CTA shadow', () => {
  assert.match(css, /box-shadow: var\(--shadow-soft\);/);
  assert.match(css, /--signal-interactive, var\(--onboarding-muted\)/);
  assert.match(css, /--onboarding-muted: #6E6A63;/);
  assert.match(css, /--onboarding-muted: #A8A29A;/);
  assert.match(css, /--onboarding-muted: #6D6252;/);
  assert.doesNotMatch(css, /rgba?\(\s*37,\s*99,\s*235/);
});
