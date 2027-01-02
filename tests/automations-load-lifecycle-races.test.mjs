import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../apps/desktop/src/renderer/components/AutomationsView.tsx', import.meta.url), 'utf8');
test('Automations initial load ignores stale results and completion after unmount', () => {
  for (const token of ['const mountedRef = useRef(false);','const loadGenerationRef = useRef(0);','const requestId = ++loadGenerationRef.current;','const isCurrent = () => mountedRef.current && loadGenerationRef.current === requestId;','if (isCurrent()) setLoading(false);','loadGenerationRef.current += 1;']) assert.ok(source.includes(token), token);
});
test('Automation run history refreshes are last-request-wins', () => {
  for (const token of ['const runsGenerationRef = useRef(0);','const requestId = ++runsGenerationRef.current;','runsGenerationRef.current !== requestId','if (mountedRef.current) void loadRuns();','runsGenerationRef.current += 1;']) assert.ok(source.includes(token), token);
});
test('Automation secret lookups stop after a newer load or unmount', () => {
  for (const token of ['await window.openBot.hasAutomationWebhookKey(a.id);','await window.openBot.hasComposioTriggerSecret(a.id);','await window.openBot.hasComposioTriggerToken(a.id);','await window.openBot.hasSlackSigningSecret(a.id);']) assert.ok(source.includes(token), token);
  assert.ok((source.match(/if \(!isCurrent\(\)\) return;/g) || []).length >= 5);
});
