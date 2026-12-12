import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/CriticInlineCard.tsx', import.meta.url),
  'utf8',
);

test('critic verification card is exposed as a named status region', () => {
  assert.match(source, /import \{ useId \} from 'react'/);
  assert.match(source, /const headingId = useId\(\)/);
  assert.match(source, /const summaryId = useId\(\)/);
  assert.match(
    source,
    /data-testid="critic-inline-card"[\s\S]*?role="status"[\s\S]*?aria-labelledby=\{headingId\}[\s\S]*?aria-describedby=\{summaryId\}/,
  );
  assert.match(source, /<strong id=\{headingId\}>/);
  assert.match(source, /<div id=\{summaryId\}[^>]*>\{report\.summary\}<\/div>/);
});

test('critic status keeps the localized verdict, score, summary, and individual checks', () => {
  assert.match(source, /t\(titleKey\)/);
  assert.match(source, /t\('harness\.v107\.critic\.score'/);
  assert.match(source, /\{report\.summary\}/);
  assert.match(source, /report\.checks\.map\(\(check\)/);
  assert.match(source, /check\.passed \? '✓' : '✗'/);
});

test('Critic ID hooks run before the nullable-report early return', () => {
  const hookIndex = source.indexOf('const headingId = useId()');
  const summaryHookIndex = source.indexOf('const summaryId = useId()');
  const earlyReturnIndex = source.indexOf('if (!report) return null;');
  assert.ok(hookIndex >= 0 && summaryHookIndex > hookIndex, 'both IDs must be allocated in stable hook order');
  assert.ok(earlyReturnIndex > summaryHookIndex, 'nullable report return must follow every hook');
});
