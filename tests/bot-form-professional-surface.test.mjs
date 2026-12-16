import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const form = read('apps/desktop/src/renderer/components/BotForm.tsx');
const styles = read('apps/desktop/src/renderer/styles.css');

test('BotForm is exposed as a labelled modal and a native submit form', () => {
  assert.match(form, /role="dialog"/);
  assert.match(form, /aria-modal="true"/);
  assert.match(form, /aria-labelledby="bot-form-title"/);
  assert.match(form, /<h2 id="bot-form-title">/);
  assert.match(form, /<form[\s\S]*?onSubmit=\{\(event\) => \{/);
  assert.match(form, /event\.preventDefault\(\);\s*void submit\(\);/);
});

test('BotForm separates identity, model, workspace, execution and budget controls', () => {
  for (const key of ['sectionIdentity', 'sectionModel', 'sectionWorkspace', 'sectionExecution', 'sectionBudget']) {
    assert.ok(form.includes(`t('botForm.${key}')`), `missing localized section: ${key}`);
  }
  assert.equal((form.match(/<fieldset className="bot-form-section">/g) ?? []).length, 5);
  assert.match(form, /className="bot-form-grid"/);
});

test('save errors are announced and dismiss controls cannot close the dialog mid-save', () => {
  assert.match(form, /role="alert" aria-live="assertive"/);
  assert.match(form, /if \(!saving\) onCancel\(\)/);
  assert.match(form, /type="button" onClick=\{onCancel\} disabled=\{saving\}/);
  assert.match(form, /type="submit" disabled=\{saving\}/);
  assert.match(form, /aria-busy=\{saving\}/);
});

test('modal sets initial focus, traps Tab and supports safe Escape dismissal', () => {
  assert.match(form, /id="bot-name" autoFocus/);
  assert.match(form, /onKeyDown=\{handleDialogKeyDown\}/);
  assert.match(form, /if \(event\.key === 'Escape'\)/);
  assert.match(form, /if \(!saving\) onCancel\(\)/);
  assert.match(form, /if \(event\.key !== 'Tab'\) return;/);
  assert.match(form, /getClientRects\(\)\.length > 0/);
  assert.match(form, /event\.shiftKey && active === first/);
  assert.match(form, /!event\.shiftKey && active === last/);
});

test('bot colour radio group supports roving focus and arrow/Home/End navigation', () => {
  assert.match(form, /tabIndex=\{color === c \? 0 : -1\}/);
  assert.match(form, /onKeyDown=\{\(event\) => handleColorKeyDown\(event, index\)\}/);
  assert.match(form, /event\.key === 'Home'/);
  assert.match(form, /event\.key === 'End'/);
  assert.match(form, /event\.key === 'ArrowRight' \|\| event\.key === 'ArrowDown'/);
  assert.match(form, /event\.key === 'ArrowLeft' \|\| event\.key === 'ArrowUp'/);
});

test('ModelPicker controls remain non-submit actions inside the BotForm native form', () => {
  const picker = read('apps/desktop/src/renderer/components/ModelPicker.tsx');
  assert.match(picker, /<button type="button" className="btn secondary" data-testid="model-picker-retry"/);
  assert.equal((picker.match(/<button type="button" className="btn secondary" onClick=\{onOpenEngines\}>/g) ?? []).length, 2);
  assert.equal(
    (picker.match(/<button\b/g) ?? []).length,
    (picker.match(/type="button"/g) ?? []).length,
    'every ModelPicker button must remain a non-submit action inside BotForm’s native form',
  );
  assert.doesNotMatch(picker, /<button className="btn secondary" (?:data-testid="model-picker-retry"|onClick=\{onOpenEngines\})/);
});

test('BotForm uses theme tokens, responsive field grids and a persistent action footer', () => {
  assert.match(styles, /\.bot-form-modal\s*\{[\s\S]*?max-height: min\(92vh, 940px\)/);
  assert.match(styles, /\.bot-form-scroll\s*\{[\s\S]*?overflow-y: auto/);
  assert.match(styles, /\.bot-form-footer\s*\{[\s\S]*?border-top: 1px solid var\(--border\)/);
  assert.match(styles, /\.bot-form-grid\s*\{[\s\S]*?repeat\(2, minmax\(0, 1fr\)\)/);
  assert.match(styles, /@media \(max-width: 720px\)\s*\{[\s\S]*?\.bot-form-grid\s*\{[\s\S]*?grid-template-columns: minmax\(0, 1fr\)/);
  assert.match(styles, /background: var\(--bg-panel\)/);
});
