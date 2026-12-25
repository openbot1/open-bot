import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const renderer = path.join(repo, 'apps/desktop/src/renderer');
const view = fs.readFileSync(path.join(renderer, 'components/ToolsView.tsx'), 'utf8');
const css = fs.readFileSync(path.join(renderer, 'components/ToolsView.css'), 'utf8');

test('Tools inventory bounds renderer rows for large tool and skill catalogues', () => {
  assert.ok(view.includes('const TOOL_PAGE_SIZE = 40;'));
  assert.ok(view.includes('const SKILL_PAGE_SIZE = 24;'));
  assert.ok(view.includes('const visibleTools = filtered.slice(safeToolPage * TOOL_PAGE_SIZE, (safeToolPage + 1) * TOOL_PAGE_SIZE);'));
  assert.ok(view.includes('const visibleSkills = skills.slice(safeSkillPage * SKILL_PAGE_SIZE, (safeSkillPage + 1) * SKILL_PAGE_SIZE);'));
  assert.ok(view.includes('visibleTools.map((tool) =>'));
  assert.ok(view.includes('visibleSkills.map((skill) =>'));
  assert.ok(view.includes('data-visible-count={visibleTools.length}'));
  assert.ok(view.includes('data-matching-count={filtered.length}'));
  assert.ok(view.includes("shown: visibleTools.length, total: filtered.length"));
  assert.ok(!view.includes('filtered.map((tool) =>'));
  assert.ok(!view.includes('skillsData.skills.map((skill) =>'));
});

test('Tools pagination is keyboard-operable and preserves accessible inventory controls', () => {
  assert.ok(view.includes('<nav className="tools-pagination" aria-label={ariaLabel}'));
  assert.ok(view.includes('aria-disabled={page <= 1}'));
  assert.ok(view.includes('aria-disabled={page >= pageCount}'));
  assert.ok(!view.includes(' disabled={page <= 1}') && !view.includes(' disabled={page >= pageCount}'));
  assert.ok(view.includes('announcePage'));
  assert.ok(view.includes('announcementDetails={t(\'tools.showing\''));
  assert.ok(view.includes('tools-visually-hidden'));
  assert.match(css, /\.tools-view button:focus-visible[\s\S]*?outline: 2px solid var\(--text\)/);
  assert.match(css, /box-shadow: 0 0 0 1px var\(--signal\)/);
  assert.ok(view.includes("aria-label={t('tools.searchPlaceholder')}"));
  assert.ok(view.includes('aria-label={tool.name}'));
  assert.ok(view.includes('aria-label={skill.name}'));
  assert.ok((view.match(/role="alert"/g) ?? []).length >= 2);
  assert.ok(view.includes('setToolPage(0)'));
  assert.ok(view.includes('setToolPage(Math.max(0, safeToolPage - 1))'));
  assert.ok(view.includes('setSkillPage(Math.max(0, safeSkillPage - 1))'));
});


test('Tools and Skills disable all sibling toggles while their single-flight mutation is busy', () => {
  assert.ok(view.includes('disabled={busyTool !== null}'),
    'all tool checkboxes reflect the handler-wide single-flight lock');
  assert.ok(view.includes('disabled={busySkill !== null || !skill.globallyEnabled}'),
    'all skill checkboxes reflect the handler-wide single-flight lock while preserving global disablement');
  assert.ok(view.includes('if (!targetBotId || busyToolLockRef.current) return;'),
    'a synchronous ref lock blocks overlapping tool mutations even across bot switches');
  assert.ok(view.includes('if (!targetBotId || busySkillLockRef.current) return;'),
    'a synchronous ref lock blocks overlapping skill mutations even across bot switches');
});

test('Tools mutation completion refreshes only the currently selected bot after a bot switch', () => {
  assert.ok(view.includes('const selectedBotIdRef = useRef<string | null>(botId);'));
  assert.ok(view.includes('const mountedRef = useRef(false);'));
  assert.ok(view.includes('const busyToolLockRef = useRef(false);'));
  assert.ok(view.includes('const busySkillLockRef = useRef(false);'));
  assert.ok(view.includes('selectedBotIdRef.current === targetBotId'));
  assert.ok(view.includes('await refreshSelectedBot(targetBotId);'));
  assert.ok(view.includes('loadGeneration.current += 1;'));
  assert.ok(view.includes('busyToolLockRef.current = false;'));
  assert.ok(view.includes('busySkillLockRef.current = false;'));
});

test('Tools reads and mutations are isolated to the selected bot and component lifetime', () => {
  assert.ok(view.includes('const botGeneration = useRef(0);'));
  assert.ok(view.includes('const loadGeneration = useRef(0);'));
  assert.ok(view.includes('botGeneration.current === botIdGeneration && loadGeneration.current === requestId'));
  assert.ok(view.includes('botGeneration.current += 1;'));
  assert.ok(view.includes('loadGeneration.current += 1;'));
  assert.ok(view.includes('useLayoutEffect(() => {'));
  assert.ok(view.includes('if (!isCurrent()) return;'));
  assert.ok(view.includes('setBotToolEnabled(targetBotId, tool.name, nextEnabled)'));
  assert.ok(view.includes('setBotSkillEnabled(targetBotId, skill.name, nextEnabled)'));
  const toolToggle = view.slice(view.indexOf('const toggle = async'), view.indexOf('const sourceLabel ='));
  const skillToggleStart = view.indexOf('const toggleSkill = async');
  const skillToggleEnd = view.indexOf('\n  };\n\n  return (', skillToggleStart);
  const skillToggle = view.slice(skillToggleStart, skillToggleEnd);
  assert.ok(toolToggle.includes('await refreshSelectedBot(targetBotId);'),
    'Tools refreshes only if the mutated bot is currently selected after IPC commit');
  assert.ok(skillToggle.includes('await refreshSelectedBot(targetBotId);'),
    'Skills refreshes only if the mutated bot is currently selected after IPC commit');
  assert.ok(view.includes('const botIdGeneration = botGeneration.current;'));
  assert.ok(view.includes('void load(id, botIdGeneration, requestId);'));
});

test('Tools workspace styling uses the Obsidian and warm-surface tokens, not generic blue', () => {
  for (const token of ['var(--bg-panel)', 'var(--surface-muted)', 'var(--border)', 'var(--font-display']) {
    assert.ok(css.includes(token), 'missing visual-system token: ' + token);
  }
  assert.ok(css.includes('@media (max-width: 720px)'));
  assert.doesNotMatch(css, /#2563eb|#4f8cff|#3b82f6|blue/i);
  assert.match(css, /flex: 1;[\s\S]*min-height: 0;/);
});

test('all shipped locale dictionaries include the Tools pagination copy', () => {
  const required = ['tools.pagination', 'tools.skillsPagination', 'tools.previousPage', 'tools.nextPage', 'tools.page'];
  for (const locale of ['en', 'es', 'fr', 'ja', 'vi', 'zh']) {
    const dictionary = JSON.parse(fs.readFileSync(path.join(renderer, 'i18n/locales', locale + '.json'), 'utf8'));
    for (const key of required) {
      assert.equal(typeof dictionary[key], 'string', locale + ' is missing ' + key);
      assert.ok(dictionary[key].trim().length > 0, locale + ' has empty ' + key);
    }
  }
});

test('Electron smoke harnesses use one shared process-tree teardown implementation', () => {
  const processTree = fs.readFileSync(path.join(repo, 'tests/process-tree.mjs'), 'utf8');
  const canvasHarness = fs.readFileSync(path.join(repo, 'tests/canvas-view-v086c-renderer.test.mjs'), 'utf8');
  const toolsSmoke = fs.readFileSync(path.join(repo, 'tests/tools-inventory-pagination-smoke.test.mjs'), 'utf8');
  assert.equal((processTree.match(/^export async function waitForProcessGroupExit\(/gm) ?? []).length, 1);
  assert.ok(processTree.includes('export function processGroupExists(pid)'));
  assert.ok(processTree.includes('export function signalAppProcessTree(proc, signal)'));
  assert.ok(canvasHarness.includes("from './process-tree.mjs'"));
  assert.ok(toolsSmoke.includes("from './process-tree.mjs'"));
  assert.doesNotMatch(canvasHarness, /^async function waitForProcessGroupExit\(/m);
  assert.doesNotMatch(toolsSmoke, /^async function waitForProcessGroupExit\(/m);
});

test('Tools controls expose a visible Signal focus ring and forced-colors fallback', () => {
  assert.match(css, /\.tools-view button:focus-visible/);
  assert.match(css, /outline:\s*2px solid var\(--text\)/);
  assert.match(css, /box-shadow:\s*0 0 0 1px var\(--signal\)/);
  assert.match(css, /@media \(forced-colors:\s*active\)/);
  assert.match(css, /outline-color:\s*Highlight/);
  assert.match(css, /background:\s*Canvas/);
});
