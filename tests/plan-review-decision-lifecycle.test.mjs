import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/PlanReviewView.tsx', import.meta.url),
  'utf8',
);

test('PlanCard prevents duplicate decision submissions and guards local state after unmount', () => {
  for (const marker of [
    'const [reviewing, setReviewing] = useState(false);',
    'const mountedRef = useRef(false);',
    'if (!mountedRef.current || reviewing) return;',
    'if (mountedRef.current) setDecided(t(noticeKey));',
    'if (mountedRef.current) setReviewError(t(\'plan.reviewError\'));',
    'if (mountedRef.current) setReviewing(false);',
    'disabled={reviewing}',
  ]) assert.ok(source.includes(marker), 'missing PlanCard decision guard: ' + marker);
});

test('PlanCard identity changes across bots even when project IDs collide', () => {
  assert.ok(source.includes('key={`${plan.botId}:${plan.projectId}`}'));
});

test('PlanReview stored-plan removal is scoped to the still-mounted bot view', () => {
  assert.ok(source.includes('const effectiveBotIdRef = useRef(effectiveBotId);'));
  assert.ok(source.includes('effectiveBotIdRef.current = effectiveBotId;'));
  assert.ok(source.includes('if (mountedRef.current && effectiveBotIdRef.current === targetBotId)'));
  assert.match(source, /mountedRef\.current = true;\s*return \(\) => \{ mountedRef\.current = false; \};/);
});
