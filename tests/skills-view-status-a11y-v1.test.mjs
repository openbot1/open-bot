import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const component = readFileSync(path.join(root, 'apps/desktop/src/renderer/components/SkillsView.tsx'), 'utf8');
const css = readFileSync(path.join(root, 'apps/desktop/src/renderer/components/SkillsView.css'), 'utf8');

test('Skills workspace announces loading, errors, content loading and install results', () => {
  assert.ok(component.includes('data-testid="skills-loading" role="status" aria-live="polite"'));
  assert.ok(component.includes('className="error" role="alert"'));
  assert.ok(component.includes("role=\"status\" aria-live=\"polite\">{t('skills.contentLoading')}"));
  assert.ok(component.includes("className=\"error\" role=\"alert\">{installError}"));
  assert.ok(component.includes("role=\"status\" aria-live=\"polite\">{installSuccess}"));
});

test('disabled skill-install progress is announced outside the button', () => {
  const statusStart = component.indexOf('className="skills-view-status"');
  const installButton = component.indexOf('data-testid="skill-install"');
  assert.ok(statusStart >= 0 && statusStart < installButton, 'live region must precede and remain outside the disabled install button');
  assert.ok(component.includes('aria-atomic="true"'));
  assert.ok(component.includes("{installing ? t('skills.installing') : ''}"));
  assert.ok(css.includes('.skills-view-status {'));
  assert.ok(css.includes('clip: rect(0, 0, 0, 0);'));
  assert.ok(component.includes('disabled={installing || installName.trim() === \'\' || installContent.trim() === \'\'}'));
});

test('late skill-content reads cannot overwrite the currently selected skill', () => {
  assert.ok(component.includes('const skillReadSequenceRef = useRef(0)'));
  assert.ok(component.includes('const requestId = ++skillReadSequenceRef.current'));
  assert.ok(component.includes('if (requestId !== skillReadSequenceRef.current) return;'));
  assert.ok(component.includes('if (requestId === skillReadSequenceRef.current) {'));
  assert.ok(component.includes('if (requestId === skillReadSequenceRef.current) setViewLoading(false);'));
  assert.ok(component.includes('const closeSkillContent = () => {'));
  assert.ok(component.includes('skillReadSequenceRef.current += 1;'));
  assert.ok(component.includes("return () => {\n      skillReadSequenceRef.current += 1;"));
});
