import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/HarnessV2View.tsx', import.meta.url),
  'utf8',
);

const HELPER = readFileSync(
  new URL('../apps/desktop/src/renderer/components/toolEventRedaction.ts', import.meta.url),
  'utf8',
);
const compiledHelper = ts.transpileModule(HELPER, {
  compilerOptions: {
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;
const helperUrl = `data:text/javascript;base64,${Buffer.from(compiledHelper).toString('base64')}`;
const { redactToolEventValue, REDACTED_TOOL_EVENT_VALUE } = await import(helperUrl);

test('Harness V2 tablist is labelled and contains only tabs', () => {
  const tablist = source.match(
    /<div className="tabs" role="tablist" aria-label=\{t\('harness2\.title'\)\}>[\s\S]*?<\/div>/,
  );
  assert.ok(tablist, 'expected a named tablist');
  assert.equal((tablist[0].match(/role="tab"/g) ?? []).length, 4);
  assert.doesNotMatch(tablist[0], /harness2\.refresh/);
  assert.match(source, /<button type="button" className="btn-ghost" onClick=\{refreshTab\}>[\s\S]*?harness2\.refresh/);
});

test('Harness V2 tabs expose one selected tab stop and a linked tabpanel', () => {
  assert.match(source, /tabIndex=\{tab === key \? 0 : -1\}/);
  assert.ok(source.includes('id={' + String.fromCharCode(96) + 'harness-v2-tab-' + '$' + '{key}' + String.fromCharCode(96) + '}'));
  assert.match(source, /aria-controls="harness-v2-tabpanel"/);
  assert.match(source, /role="tabpanel"/);
  assert.ok(source.includes('aria-labelledby={' + String.fromCharCode(96) + 'harness-v2-tab-' + '$' + '{tab}' + String.fromCharCode(96) + '}'));
});

test('Harness V2 tabs support ArrowLeft/ArrowRight wrap and Home/End', () => {
  assert.match(source, /case 'ArrowRight':[\s\S]*?nextIndex = \(currentIndex \+ 1\) % TAB_KEYS\.length/);
  assert.match(source, /case 'ArrowLeft':[\s\S]*?nextIndex = \(currentIndex - 1 \+ TAB_KEYS\.length\) % TAB_KEYS\.length/);
  assert.match(source, /case 'Home':[\s\S]*?nextIndex = 0/);
  assert.match(source, /case 'End':[\s\S]*?nextIndex = TAB_KEYS\.length - 1/);
  assert.match(source, /tabButtons\?\.\[nextIndex\]\?\.focus\(\)/);
  assert.match(source, /setTab\(TAB_KEYS\[nextIndex\]\)/);
});

test('Harness V2 operation errors are sanitized before visible feedback', () => {
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  for (const [fallback, count] of [['harness2.loadError', 5], ['harness2.createError', 1]]) {
    const expected = `setError(String(redactToolEventValue(e instanceof Error ? e.message : t('${fallback}'))));`;
    assert.equal(source.split(expected).length - 1, count, `${fallback} paths are redacted`);
  }
  assert.equal((source.match(/setError\(String\(redactToolEventValue\(e instanceof Error/g) ?? []).length, 6);
  assert.doesNotMatch(source, /setError\(e instanceof Error \? e\.message/);
  const messages = [
    'Harness routine failed: Bearer INLINE_HARNESS_TOKEN',
    'Harness create failed api_key=INLINE_HARNESS_KEY',
    'https://user:INLINE_HARNESS_PASSWORD@harness.example/runs',
    'AWS credential AKIAABCDEFGHIJKLMNOP',
    'private key: -----BEGIN PRIVATE KEY-----\\nINLINE_HARNESS_PRIVATE_KEY\\n-----END PRIVATE KEY-----',
  ];
  for (const message of messages) {
    assert.equal(redactToolEventValue(message), REDACTED_TOOL_EVENT_VALUE, message);
  }
  const ordinary = 'The harness routine could not be created. Please try again.';
  assert.equal(redactToolEventValue(ordinary), ordinary);
});
