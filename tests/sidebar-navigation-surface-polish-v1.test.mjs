import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const css = readFileSync(
  new URL('../apps/desktop/src/renderer/styles.css', import.meta.url),
  'utf8',
);
const sidebar = readFileSync(
  new URL('../apps/desktop/src/renderer/components/Sidebar.tsx', import.meta.url),
  'utf8',
);

test('Sidebar selected bot and thread rows use existing active state with clear visual hierarchy', () => {
  assert.match(sidebar, /className=\{\x60bot-item \$\{bot\.id === selectedBotId \? 'active' : ''\}\x60\}/);
  assert.match(sidebar, /className=\{\x60bot-item \$\{thread\.id === selectedThreadId \? 'active' : ''\}\x60\}/);
  assert.match(css, /\.sidebar \.bot-item\.active\s*\{[^}]*border-color:\s*var\(--accent\);[\s\S]*?box-shadow:\s*inset 3px 0 0 var\(--accent\);/);
});

test('Sidebar search and navigation menu have visible focus and consistent controls', () => {
  assert.match(css, /\.sidebar input\[type="search"\]\s*\{[^}]*border-radius:\s*10px/);
  assert.match(css, /\.sidebar input\[type="search"\]:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--accent\)/);
  assert.match(css, /\.sidebar-nav-dropdown \.btn:hover\s*\{[^}]*background:\s*var\(--bg-chat\)/);
  assert.match(css, /\.sidebar-nav-dropdown \.btn:focus-visible,[\s\S]*?outline:\s*2px solid var\(--accent\)/);
});

test('Sidebar polish respects the existing collapsed rail and reduced-motion preference', () => {
  assert.match(css, /\.sidebar\.collapsed\s*\{[^}]*padding:\s*12px 8px/);
  assert.match(css, /\.sidebar\.collapsed \.bot-avatar\s*\{[^}]*width:\s*34px;[\s\S]*?height:\s*34px/);
  assert.match(css, /@media \(prefers-reduced-motion:\s*reduce\)[\s\S]*?\.sidebar \.bot-item\s*\{[^}]*transition:\s*none/);
});

test('Selected bot and thread controls expose current selection to assistive technology', () => {
  const selectedBotState = "aria-current={bot.id === selectedBotId ? 'true' : undefined}";
  assert.equal(sidebar.split(selectedBotState).length - 1, 2);
  assert.ok(sidebar.includes("aria-current={hit.thread.id === selectedThreadId ? 'true' : undefined}"));
  assert.ok(sidebar.includes("aria-current={thread.id === selectedThreadId ? 'true' : undefined}"));
});

test('icon-only Sidebar controls expose localized accessible names', () => {
  const controls = [
    ["onClick={onCreate}", "aria-label={t('sidebar.createBot')}"],
    ["onClick={() => onEdit(bot)}", "aria-label={t('sidebar.editBot')}"],
    ["onClick={() => onClone(bot)}", "aria-label={t('sidebar.cloneBot')}"],
    ["onClick={() => onDelete(bot)}", "aria-label={t('sidebar.deleteBot')}"],
    ["onClick={() => {\n                      setRenamingId(thread.id);", "aria-label={t('thread.rename')}"],
    ["onClick={() => setDeleteTarget(thread)}", "aria-label={t('thread.delete')}"],
    ["onClick={() => setNavOpen((v) => !v)}", "aria-label={navOpen ? t('sidebar.navMenuClose') : t('sidebar.navMenu')}"],
  ];

  for (const [action, accessibleName] of controls) {
    const actionIndex = sidebar.indexOf(action);
    assert.notEqual(actionIndex, -1, `expected Sidebar control: ${action}`);
    const buttonStart = sidebar.lastIndexOf('<button', actionIndex);
    const buttonEnd = sidebar.indexOf('>', actionIndex);
    assert.ok(buttonStart >= 0 && buttonEnd > buttonStart, `expected button for ${action}`);
    assert.ok(
      sidebar.slice(buttonStart, buttonEnd).includes(accessibleName),
      `expected accessible name ${accessibleName}`,
    );
  }
});

test('Sidebar navigation destinations remain native buttons inside a labelled navigation landmark', () => {
  assert.match(sidebar, /<nav className="sidebar-nav" aria-label=\{t\('sidebar\.navMenu'\)\}>/);
  assert.match(sidebar, /className="sidebar-nav-dropdown" data-testid="sidebar-nav-dropdown"/);
  assert.match(sidebar, /type="button"\s+className="btn secondary"\s+data-nav-key=\{item\.key\}/);
  assert.doesNotMatch(sidebar, /role="menu(?:item)?"/);
});
