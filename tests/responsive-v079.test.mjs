/**
 * Tests cho v0.79c — responsive / cửa sổ hẹp (UI parity §7).
 *
 * Static wiring checks (no Electron needed):
 *  - styles.css has the 1100/900/720px breakpoints, the collapsed
 *    sidebar rules, the group-layout stacking rules and the tray
 *    stacking rule.
 *  - GroupView uses the `group-layout` / `group-side` / `group-main`
 *    classes (no inline fixed-width left column anymore).
 *  - Sidebar accepts a `collapsed` prop + toggle, and App owns the
 *    `sidebarCollapsed` state (initially collapsed under 760px) and
 *    passes it down; the app body carries the `app-body` class the
 *    720px breakpoint stacks.
 *
 * The real collapsed rendering (names hidden, avatar clickable) is
 * covered by tests/sidebar-collapse-v079-renderer.test.mjs under xvfb.
 *
 * Run: node --test tests/responsive-v079.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(repo, p), 'utf8');

test('responsive: workspace rail, context inspector and stacked panels adapt at breakpoints', () => {
  const css = read('apps/desktop/src/renderer/styles.css');
  for (const bp of ['@media (max-width: 1100px)', '@media (max-width: 900px)', '@media (max-width: 720px)']) {
    assert.ok(css.includes(bp), `styles.css missing breakpoint ${bp}`);
  }
  assert.ok(css.includes('.workspace-sidebar {'), 'desktop workspace rail rule exists');
  assert.ok(css.includes('width: 296px;'), 'desktop workspace rail has stable width');
  assert.ok(css.includes('.workspace-sidebar.collapsed { width: 72px'), 'compact rail has stable width');
  assert.ok(css.includes('.workspace-sidebar.collapsed .workspace-nav-row { justify-content: center'), 'compact rail keeps navigation icons reachable');
  assert.ok(css.includes('.workspace-sidebar-scroll {') && css.includes('overflow-y: auto;'), 'workspace rail scrolls independently');
  assert.ok(css.includes('.chat-workspace-grid {') && css.includes('grid-template-columns: minmax(0, 1fr) 276px;'), 'chat and inspector have distinct desktop columns');
  assert.ok(css.includes('@media (max-width: 920px)') && css.includes('position: absolute;'), 'context inspector becomes an overlay at tablet widths');
  assert.ok(css.includes('@media (max-width: 720px)') && css.includes('max-height: 42vh;'), 'expanded mobile navigation is height-bounded');
  assert.ok(css.includes('.workspace-sidebar.collapsed .workspace-sidebar-scroll,') && css.includes('.workspace-sidebar.collapsed .workspace-sidebar-footer { display: none; }'), 'collapsed mobile nav hides its controlled region and footer');
  assert.ok(css.includes('.workspace-sidebar.collapsed { width: 100%; min-width: 0; max-width: 100%; min-height: 56px; max-height: 56px; }'), 'collapsed mobile navigation is a compact 56px header');
  const themeRailLayer = css.lastIndexOf('/* Persistent workbench adapters for the Obsidian rail and reading surface. */');
  const mobileRailOverride = css.lastIndexOf('/* Mobile rail: override desktop insets and the 72px theme header after the theme layer. */');
  assert.ok(mobileRailOverride > themeRailLayer, 'mobile rail sizing is corrected after the Obsidian theme layer');
  assert.ok(
    css.slice(mobileRailOverride).includes('@media (max-width: 720px) {\n  .workspace-sidebar,\n  .workspace-sidebar.collapsed { padding: 0; }\n  .workspace-sidebar.collapsed .workspace-sidebar-header,\n  .workspace-sidebar:not(.collapsed) .workspace-sidebar-header {\n    box-sizing: border-box;\n    min-height: 56px;\n    padding: 8px 14px;\n  }\n}'),
    'collapsed and expanded mobile headers reset the 72px desktop theme sizing to fit the 56px mobile rail',
  );
  assert.match(css, /\.workspace-sidebar:not\(\.collapsed\) \.workspace-sidebar-scroll\s*\{\s*display:\s*flex;/,
    'expanded mobile navigation reveals the scroll region regardless of CSS formatting');
  assert.ok(css.includes('flex-direction: column;') && css.includes('width: auto;'), 'mobile panels stack and approval tray expands');
});

test('responsive: GroupView uses layout classes, no inline fixed column', () => {
  const src = read('apps/desktop/src/renderer/components/GroupView.tsx');
  assert.ok(src.includes('className="group-layout"'), 'GroupView dùng group-layout');
  assert.ok(src.includes('className="group-side"'), 'GroupView dùng group-side');
  assert.ok(src.includes('className="group-main"'), 'GroupView dùng group-main');
  assert.ok(!src.includes('width: 260'), 'không còn cột trái inline 260px');
});

test('responsive: Sidebar collapse prop + App owns the state', () => {
  const sidebar = read('apps/desktop/src/renderer/components/Sidebar.tsx');
  assert.ok(sidebar.includes('collapsed: boolean;'), 'Sidebar nhận prop collapsed');
  assert.ok(sidebar.includes('onToggleCollapse: () => void;'), 'Sidebar nhận onToggleCollapse');
  assert.ok(sidebar.includes("className={'sidebar workspace-sidebar' + (collapsed ? ' collapsed' : '')}"), 'aside exposes the replacement workspace rail state');
  assert.ok(sidebar.includes('data-testid="sidebar-collapse-toggle"'), 'nút thu gọn có testid');
  assert.ok(sidebar.includes("title={collapsed ? t('sidebar.expand') : t('sidebar.collapse')}"), 'toggle có title theo trạng thái');
  assert.ok(sidebar.includes('aria-expanded={!collapsed}'), 'toggle exposes the expanded/collapsed state');
  assert.ok(sidebar.includes('aria-controls="workspace-sidebar-scroll"'), 'toggle controls the sidebar scroll region');
  assert.ok(sidebar.includes('const wasCollapsedRef = useRef(collapsed);'), 'Sidebar remembers the previous collapsed state for a post-commit reset');
  assert.ok(sidebar.includes('useLayoutEffect(() => {'), 'Sidebar resets its scroll region after the expanded layout commits');
  assert.ok(sidebar.includes('if (scrollRegion) scrollRegion.scrollTop = 0;'), 'expanded sidebar starts at its first primary destination');
  assert.ok(sidebar.includes('data-testid="workspace-tools-toggle"'), 'tools disclosure has a stable current selector');
  assert.ok(sidebar.includes('data-testid="bot-select"'), 'compact agent avatars stay selectable');
  assert.ok(sidebar.includes('sidebar.collapse'), 'dùng key i18n collapse');
  const app = read('apps/desktop/src/renderer/App.tsx');
  assert.ok(app.includes('sidebarCollapsed'), 'App có state sidebarCollapsed');
  assert.ok(app.includes('data-testid="app-shell"'), 'desktop shell exposes a stable root');
  assert.ok(app.includes('app-body'), 'app body retains its responsive flex container');
  assert.ok(app.includes('window.innerWidth < 760'), 'cửa sổ hẹp (< 760px) bắt đầu ở trạng thái gập');
  assert.ok(app.includes('collapsed={sidebarCollapsed}'), 'App truyền collapsed xuống Sidebar');
  assert.ok(app.includes('className="app-body"'), 'app body có class cho breakpoint 720px');
});
