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


test('Sidebar navigation popup uses a labeled navigation landmark, not an incomplete ARIA menu pattern', () => {
  assert.ok(sidebar.includes("import { useEffect, useId, useState } from 'react';"));
  assert.ok(sidebar.includes("<nav className=\"sidebar-nav\" aria-label={t('sidebar.navMenu')}>"));
  assert.ok(sidebar.includes("aria-controls={navPanelId}"));
  assert.ok(sidebar.includes('<div className="sidebar-nav-dropdown" id={navPanelId}'));
  assert.ok(!sidebar.includes('aria-haspopup="menu"'));
  assert.ok(!sidebar.includes('role="menu"'));
});

test('Sidebar preserves selected and focused navigation in Windows forced-colors mode', () => {
  const start = css.indexOf('@media (forced-colors: active)');
  assert.ok(start >= 0, 'forced-colors rules must be present');
  const forced = css.slice(start);

  assert.match(forced, /\.sidebar \.bot-item\.active\s*\{[^}]*border-color:\s*Highlight/);
  assert.match(forced, /\.sidebar \.bot-item\.active\s*\{[^}]*outline:\s*1px solid Highlight/);
  assert.match(forced, /\.sidebar\.collapsed \.bot-item\.active\s*\{[^}]*outline:\s*2px solid Highlight/);
  assert.match(forced, /\.sidebar \.bot-item:focus-visible[\s\S]*?outline:\s*2px solid Highlight/);
  assert.match(forced, /\.sidebar input\[type="search"\][\s\S]*?border:\s*1px solid CanvasText/);
  assert.match(forced, /\.sidebar-nav-dropdown \.btn:hover\s*\{[^}]*border-color:\s*CanvasText/);
});
