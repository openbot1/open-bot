import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/GroupView.tsx', import.meta.url),
  'utf8',
);

test('GroupView invalidates list, message, and status reads on unmount', () => {
  assert.ok(source.includes('const mountedRef = useRef(false);'));
  assert.match(source, /mountedRef\.current = true;\s*return \(\) => \{\s*mountedRef\.current = false;\s*groupsLoadGenerationRef\.current \+= 1;\s*messagesLoadGenerationRef\.current \+= 1;\s*statusLoadGenerationRef\.current \+= 1;/);
});

test('GroupView list and message requests are last-request-wins for the selected group', () => {
  for (const marker of [
    'const requestId = ++groupsLoadGenerationRef.current;',
    'const isCurrent = () => mountedRef.current && groupsLoadGenerationRef.current === requestId;',
    'const requestId = ++messagesLoadGenerationRef.current;',
    'if (!isCurrent()) return;\n      setMessagesLoading(true);',
    'const isCurrent = () => mountedRef.current && selectedIdRef.current === groupId && messagesLoadGenerationRef.current === requestId;',
    'if (!isCurrent()) return;',
    'if (isCurrent()) setMessagesLoading(false);',
    'messagesLoadGenerationRef.current += 1;',
  ]) assert.ok(source.includes(marker), 'missing GroupView lifecycle guard: ' + marker);
});

test('GroupView status polling and attachment thumbnails cannot apply another group snapshot', () => {
  assert.ok(source.includes('const requestId = ++statusLoadGenerationRef.current;'));
  assert.ok(source.includes('selectedIdRef.current === groupId && statusLoadGenerationRef.current === requestId'));
  assert.ok(source.includes('const isCurrent = () => mountedRef.current && selectedIdRef.current === selectedId;'));
  assert.match(source, /window\.clearInterval\(timer\);\s*statusLoadGenerationRef\.current \+= 1;/);
});
