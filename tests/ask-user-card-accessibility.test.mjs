import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/AskUserCard.tsx', import.meta.url),
  'utf8',
);

test('ask-user card exposes its alert title and question as accessible context', () => {
  assert.match(source, /import \{ useId, useState \} from 'react'/);
  assert.match(source, /const headingId = useId\(\)/);
  assert.match(source, /const questionId = useId\(\)/);
  assert.match(source, /role="alert" aria-labelledby=\{headingId\} aria-describedby=\{questionId\}/);
  assert.match(source, /<h3 id=\{headingId\}>/);
  assert.match(source, /<p id=\{questionId\}[^>]*>\{request\.question\}<\/p>/);
});

test('ask-user answer input has a localized accessible name and describes the pending question', () => {
  assert.match(source, /placeholder=\{t\('askUser\.answerPlaceholder'\)\}[\s\S]*?aria-label=\{t\('askUser\.answerPlaceholder'\)\}/);
  assert.match(source, /aria-describedby=\{questionId\}/);
});
