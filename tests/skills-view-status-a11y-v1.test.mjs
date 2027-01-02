import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const component = readFileSync(path.join(root, 'apps/desktop/src/renderer/components/SkillsView.tsx'), 'utf8');
const css = readFileSync(path.join(root, 'apps/desktop/src/renderer/components/SkillsView.css'), 'utf8');

test('Skills workspace announces loading, errors, content loading and install results', () => {
  assert.match(component, /className="skills-view-status" role="status" aria-live="polite" aria-atomic="true"/);
  assert.match(component, /\{loading \? t\('skills.loading'\) : viewLoading \? t\('skills.contentLoading'\) : installing \? t\('skills.installing'\) : installSuccess\}/);
  assert.match(component, /\{viewLoading && <p>\{t\('skills.contentLoading'\)\}<\/p>\}/);
  assert.match(component, /\{installSuccess && <p>\{installSuccess\}<\/p>\}/);
  assert.doesNotMatch(component, /<p role="status" aria-live="polite">/);
  assert.match(component, /role="alert"/);
});
test('disabled skill-install progress is announced in a visually hidden live region', () => {
  const statusStart = component.indexOf('className="skills-view-status"');
  const installButton = component.indexOf('data-testid="skill-install"');
  assert.ok(statusStart >= 0 && statusStart < installButton, 'live region must remain outside the disabled install button');
  assert.doesNotMatch(component, /data-testid="skills-loading" role="status"/);
  assert.doesNotMatch(component, /<p role="status" aria-live="polite">/);
  assert.match(component, /\{loading \? t\('skills.loading'\) : viewLoading \? t\('skills.contentLoading'\) : installing \? t\('skills.installing'\) : installSuccess\}/);
  assert.match(component, /disabled=\{installing \|\| installName\.trim\(\) === '' \|\| installContent\.trim\(\) === ''\}/);
  assert.match(css, /\.skills-view-status\s*\{/);
  assert.match(css, /clip:\s*rect\(0, 0, 0, 0\)/);
});

test('late skill-content reads cannot overwrite a different selection or a closed panel', () => {
  assert.match(component, /const skillReadSequenceRef = useRef\(0\)/);
  assert.match(component, /const requestId = \+\+skillReadSequenceRef\.current/);
  assert.match(component, /if \\(requestId !== skillReadSequenceRef\\.current\\) return/);
  assert.match(component, /if \(requestId === skillReadSequenceRef\.current\) \{/);
  assert.match(component, /if \(requestId === skillReadSequenceRef\.current\) setViewLoading\(false\)/);
  assert.match(component, /const closeSkillContent = \(\) => \{/);
  assert.match(component, /skillReadSequenceRef\.current \+= 1/);
  assert.match(component, /return \\(\\) => \\{[\\s\\S]*?skillReadSequenceRef\\.current \\+= 1;/);
});

test('Skills workspace keeps display-value redaction on every error path', () => {
  assert.match(component, /import \{ redactDisplayValue \} from '\.\/displayValueRedaction'/);
  assert.equal((component.match(/redactDisplayValue\(/g) ?? []).length, 5);
  assert.doesNotMatch(component, /setError\(e instanceof Error \? e\.message/);
  assert.doesNotMatch(component, /setInstallError\(e instanceof Error \? e\.message/);
});

test('Skills workspace layout adapts to narrow viewports and forced-colors', () => {
  assert.match(css, /\.skills-view\s*\{[\s\S]*?display:\s*flex/);
  assert.match(css, /@media\s*\(max-width:\s*520px\)/);
  assert.match(css, /@media\s*\(forced-colors:\s*active\)/);
  assert.match(css, /overflow-wrap:\s*anywhere/);
  assert.match(css, /flex-wrap:\s*wrap/);
  assert.match(css, /\.skills-card-actions/);
  assert.match(css, /\.skills-install-field/);
});
