import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/ToolsView.tsx', import.meta.url),
  'utf8',
);

test('ToolsView list and skill snapshots are latest-wins for the currently selected mounted bot', () => {
  assert.match(source, /const mountedRef = useRef\(false\)/);
  assert.match(source, /const activeBotIdRef = useRef\(botId\)/);
  assert.match(source, /const loadGeneration = useRef\(0\)/);
  assert.match(source, /const requestId = \+\+loadGeneration\.current/);
  assert.match(source, /requestId === loadGeneration\.current/);
  assert.match(source, /activeBotIdRef\.current === id/);
});

test('ToolsView invalidates both reads when bot selection changes or the view unmounts', () => {
  assert.match(source, /loadGeneration\.current \+= 1;\s*setData\(null\)/);
  assert.match(source, /setGroup\('all'\);\s*setQuery\(''\);\s*setEnabledOnly\(false\);\s*setData\(null\);\s*setSkillsData\(null\);\s*void load\(botId\)/);
  assert.match(source, /mountedRef\.current = false;\s*loadGeneration\.current \+= 1;\s*actionGeneration\.current \+= 1;/);
});

test('Tool and per-bot skill toggles serialize through one synchronous action lock', () => {
  assert.match(source, /const actionInFlight = useRef\(false\)/);
  assert.match(source, /if \(!botId \|\| !mountedRef\.current \|\| actionInFlight\.current\) return;/);
  assert.equal((source.match(/actionInFlight\.current = true;/g) || []).length, 2);
  assert.equal((source.match(/actionInFlight\.current = false;/g) || []).length, 3);
});

test('Late toggle failures only roll back the still-selected bot and current action', () => {
  assert.equal((source.match(/activeBotIdRef\.current === actionBotId/g) || []).length, 2);
  assert.equal((source.match(/requestId === actionGeneration\.current/g) || []).length, 4);
});

test('Tool and skill controls both respect the shared busy state', () => {
  assert.match(source, /disabled=\{busyTool !== null \|\| busySkill !== null\}/);
  assert.match(source, /disabled=\{busyTool !== null \|\| busySkill !== null \|\| !skill\.globallyEnabled\}/);
});
