import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/PermissionCard.tsx', import.meta.url),
  'utf8',
);

test('permission alert is named by its localized heading', () => {
  assert.match(source, /import \{ useId \} from 'react'/);
  assert.match(source, /const headingId = useId\(\)/);
  assert.match(source, /role="alert" aria-labelledby=\{headingId\}/);
  assert.match(source, /<h3 id=\{headingId\}>\{t\('permission\.title'\)\}<\/h3>/);
});

test('permission request alert describes bot, engine, method and optional detail', () => {
  assert.match(source, /const contextId = useId\(\)/);
  assert.match(source, /const detailId = useId\(\)/);
  assert.match(source, /aria-describedby=\{descriptionIds\}/);
  assert.match(source, /id=\{contextId\}/);
  assert.match(source, /t\('permission\.botLabel'\)/);
  assert.match(source, /t\('permission\.methodLabel'\)/);
  assert.match(source, /request\.engine/);
  assert.match(source, /id=\{detailId\}/);
  assert.match(source, /request\.detail/);
  assert.match(source, /request\.detail \? detailId : null/);
});

test('Allow remains unavailable for non-allowable permissions and decisions are unchanged', () => {
  assert.match(source, /\{request\.allowable && \(/);
  assert.match(source, /onRespond\(request\.requestId, true\)/);
  assert.match(source, /onRespond\(request\.requestId, false\)/);
  assert.match(source, /t\('permission\.notAllowable'\)/);
  assert.match(source, /t\('permission\.timeoutHint'\)/);
});
