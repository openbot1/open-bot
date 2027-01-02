import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/MemoryNotesView.tsx', import.meta.url),
  'utf8',
);

test('Memory Notes mutations use independent per-action generations and current bot ownership', () => {
  for (const marker of [
    'const actionGenerationRef = useRef<Record<string, number>>({});',
    'const beginAction = (key: string, targetBotId: string, targetNoteId?: string) => {',
    "const isCurrent = beginAction('create', targetBotId);",
    'const isCurrent = beginAction(`link:${targetNoteId}:${targetId}:${kind}`, targetBotId, targetNoteId);',
    'const isCurrent = beginAction(`revisit:${targetNoteId}:${mode}`, targetBotId, targetNoteId);',
    'const isCurrent = beginAction(`delete:${id}`, targetBotId);',
    'const isCurrent = beginAction(`restore:${id}`, targetBotId, id === selectedIdRef.current ? id : undefined);',
    'const isCurrent = beginAction(`resolve-conflict:${id}`, targetBotId);',
    'const isCurrent = beginAction(`dismiss-conflict:${id}`, targetBotId);',
    "const isCurrent = beginAction('import', targetBotId);",
    'if (!isCurrent()) return;',
    'if (isCurrent()) setError(redactMemoryErrorMessage(e, t(\'notes.loadError\')));',
  ]) assert.ok(source.includes(marker), 'missing Memory Notes action guard: ' + marker);
});

test('Memory Notes invalidates per-action generations on unmount and bot change', () => {
  assert.match(source, /mountedRef\.current = true;[\s\S]*return \(\) => \{\s*mountedRef\.current = false;\s*invalidateActions\(\);/);
  assert.match(source, /useEffect\(\(\) => \{\s*invalidateActions\(\);\s*\}, \[botId\]\);/);
});
