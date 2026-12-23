import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => readFileSync(path.join(ROOT, relative), 'utf8');
const CSS = read('apps/desktop/src/renderer/styles.css');
const APP = read('apps/desktop/src/renderer/App.tsx');
const SIDEBAR = read('apps/desktop/src/renderer/components/Sidebar.tsx');
const CHAT = read('apps/desktop/src/renderer/components/ChatView.tsx');
const PALETTE = read('apps/desktop/src/renderer/components/CommandPalette.tsx');
const PLAN = read('apps/desktop/src/renderer/components/PlanView.tsx');
const COLORS = read('apps/desktop/src/renderer/components/botColors.ts');
const AUTOMATIONS_CSS = read('apps/desktop/src/renderer/components/AutomationsView.css');
const MEMORY_CSS = read('apps/desktop/src/renderer/components/MemoryView.css');

test('Obsidian & Signal are the only workbench token palette; dead blue/violet layers stay removed', () => {
  const marker = CSS.lastIndexOf('/* Obsidian & Signal token layer');
  assert.ok(marker > 0, 'the unified Obsidian token layer is appended after existing component styles');
  const tokens = CSS.slice(marker);
  assert.match(tokens, /--bg:\s*#FAF9F6/);
  assert.match(tokens, /--text:\s*#17171A/);
  assert.match(tokens, /--rail:\s*#101012/);
  assert.match(tokens, /--signal:\s*#C8F169/);
  assert.ok(tokens.includes(':root,\n:root[data-theme="light"] {'), 'the unified token block covers system and manual Light');
  const manualLight = finalCssRule(CSS, ':root[data-theme="light"] {');
  assert.ok(manualLight.includes('--accent: #17171A;'), 'Manual Light uses the Obsidian ink accent');
  assert.ok(manualLight.includes('--bubble-user: #17171A;'), 'Manual Light uses the Obsidian ink message surface');
  assert.doesNotMatch(
    CSS,
    /#2563eb|#4f8cff|#6558d9|#a49aff|#dbeafe|#1e40af|#1e3a5f|#bfdbfe/i,
    'legacy blue and violet workbench palette values must not remain in source CSS',
  );
  assert.match(tokens, /:root\[data-theme="dark"\]/);
  assert.match(tokens, /@media \(prefers-color-scheme: dark\)[\s\S]*:root:not\(\[data-theme\]\)/);
  assert.doesNotMatch(tokens, /--accent:\s*#(?:2563eb|4f8cff)/i);
  assert.doesNotMatch(tokens, /--bubble-user:\s*#(?:2563eb|4f8cff)/i);
});

test('persistent Agents and Conversations rails use Obsidian surfaces and Signal selection', () => {
  assert.match(SIDEBAR, /workspace-agent-list/);
  assert.match(SIDEBAR, /workspace-conversation-list/);
  assert.match(CSS, /\.workspace-sidebar\s*\{[\s\S]*?background:\s*var\(--rail\)/);
  assert.match(CSS, /\.workspace-agent-row\.active\s*\{[\s\S]*?var\(--signal\)/);
  assert.match(CSS, /\.workspace-conversation-row\.active\s*\{[\s\S]*?var\(--signal\)/);
  assert.match(CSS, /\.workspace-unread-dot\s*\{\s*background:\s*var\(--signal\)/);
});

test('Command Palette uses shared SVG icons and accessible text labels', () => {
  assert.match(PALETTE, /import \{ Icon, type IconName \} from '\.\/icons';/);
  assert.match(PALETTE, /icon: view\.icon/);
  assert.match(PALETTE, /<Icon name=\{item\.icon\} size=\{16\} \/>/);
  assert.match(PALETTE, /role="dialog" aria-modal="true"/);
  assert.match(PALETTE, /role="combobox"/);
  assert.match(PALETTE, /role="listbox"/);
  assert.match(CSS, /\.command-palette-input::placeholder \{ color: var\(--text-dim\); opacity: 1; \}/);
  assert.match(CSS, /\.command-palette \.palette-item\.active[\s\S]*?background:\s*var\(--surface-active\)/);
});

test('Chat send is a labelled icon action and live notices do not use emoji prefixes', () => {
  assert.match(CHAT, /className="btn composer-send"/);
  assert.match(CHAT, /aria-label=\{t\('chat\.send'\)\}/);
  assert.match(CHAT, /<Icon name="send" size=\{17\} \/>/);
  assert.doesNotMatch(APP, /\{n\.kind === 'summary' \? '✅ '/);
});

test('legacy saved bot colours map to distinct Obsidian picker colours', () => {
  assert.match(COLORS, /const LEGACY_BOT_COLORS: Record<string, string>/);
  assert.match(COLORS, /'#2563eb': '#3f4a5a'/);
  assert.match(COLORS, /'#16a34a': '#5f7161'/);
  assert.match(COLORS, /'#7c3aed': '#65724d'/, 'existing violet bot identities map to moss');
  assert.match(COLORS, /if \(typeof color === 'string' && LEGACY_BOT_COLORS\[color\]\)/);
  const picker = COLORS.match(/export const BOT_COLORS: string\[\] = \[([\s\S]*?)\];/)?.[1] ?? '';
  assert.ok(picker, 'picker palette is explicit');
  assert.doesNotMatch(picker, /#2563eb|#4f8cff|#6558d9|#a49aff|#7c3aed/i, 'picker must not offer generic blue or violet');
});

function finalCssRule(source, selector) {
  const start = source.lastIndexOf(selector);
  assert.ok(start >= 0, 'missing final style override: ' + selector);
  const open = source.indexOf('{', start);
  const close = source.indexOf('}', open);
  assert.ok(open >= 0 && close > open, 'invalid final style override: ' + selector);
  return source.slice(open + 1, close);
}

test('Automations and Memory headings, tabs and focus use the unified ink surface', () => {
  assert.match(AUTOMATIONS_CSS, /font-family:\s*var\(--font-display\)/);
  const automationTab = finalCssRule(AUTOMATIONS_CSS, '.automation-workspace-tab.is-selected {');
  assert.match(automationTab, /background:\s*var\(--text\)/);
  assert.match(automationTab, /color:\s*var\(--bg\)/);
  const automationRun = finalCssRule(AUTOMATIONS_CSS, '.automation-run-history-row:hover');
  assert.match(automationRun, /background:\s*var\(--surface-muted\)/);
  const selectedMemoryTab = finalCssRule(MEMORY_CSS, '.memory-workspace-tab[aria-selected="true"] {');
  assert.match(selectedMemoryTab, /background:\s*var\(--text\)/);
  assert.match(selectedMemoryTab, /color:\s*var\(--bg\)/);
  const memoryEntry = finalCssRule(MEMORY_CSS, '.memory-entry-card');
  assert.match(memoryEntry, /background:\s*var\(--surface-muted\)/);
  assert.match(MEMORY_CSS, /focus-visible/);
});

test('Plans selection and progress no longer fall back to generic blue', () => {
  assert.match(PLAN, /var\(--accent, #17171A\)/);
  assert.match(PLAN, /border: '1px solid #8A8578'/);
  assert.doesNotMatch(PLAN, /#2563eb|#4f8cff/i);
});


test('local-first sidebar footer stays on the dark rail with readable foreground tokens', () => {
  const footer = finalCssRule(CSS, '.workspace-sidebar-footer {');
  assert.ok(footer.includes('background: var(--rail-raised);'));
  assert.ok(footer.includes('border-top-color: #2A2A2E;'));
  const indicator = finalCssRule(CSS, '.workspace-local-indicator {');
  assert.ok(indicator.includes('color: var(--rail-text);'));
  const note = finalCssRule(CSS, '.workspace-sidebar-footer small {');
  assert.ok(note.includes('color: var(--rail-dim);'));
});

test('running badges use Signal instead of the generic blue palette in every theme', () => {
  const signalRules = CSS.slice(CSS.lastIndexOf('/* Obsidian & Signal running badge — the legacy blue state is not part of this palette. */'));
  assert.ok(signalRules.includes(':root .badge.running,'), 'light and Paper themes use the shared Signal override');
  assert.ok(signalRules.includes(':root[data-theme="dark"] .badge.running'), 'manual Dark receives an explicit override');
  assert.ok(signalRules.includes(':root:not([data-theme]) .badge.running'), 'system Dark receives an explicit override');
  assert.ok(signalRules.includes('background: var(--signal);'));
  assert.ok(signalRules.includes('color: #17171A;'));
  assert.ok(signalRules.includes('@media (forced-colors: active)'));
  assert.doesNotMatch(signalRules, /#dbeafe|#1e40af|#1e3a5f|#bfdbfe/i);
});
