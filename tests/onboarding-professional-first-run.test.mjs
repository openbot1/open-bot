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
});

test('the app shell stays viewport-bounded so onboarding has one vertical scroll owner', () => {
  assert.match(appStyles, /html, body, #root \{[^}]*height: 100%;[^}]*overflow: hidden;/);
  assert.match(appStyles, /\.main \{[^}]*min-height: 0;/);
});

test('onboarding presentation is responsive and supports reduced motion and forced colors', () => {
  assert.match(source, /OnboardingView\.css/);
  assert.match(css, /@media \(max-width: 960px\)/);
  assert.match(css, /@media \(max-width: 420px\)/);
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.match(css, /forced-colors: active/);
  assert.match(css, /:focus-visible/);
});
