/**
 * Workbench replacement contract.
 *
 * The former grouped icon-nav / starter-card shell is intentionally not
 * the visual baseline. These checks protect the persistent workspace
 * navigation, distinct agent/conversation lists and context inspector.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const R = 'apps/desktop/src/renderer';

test('workbench keeps primary destinations visible and removes the old grouped dropdown', () => {
  const sidebar = read(`${R}/components/Sidebar.tsx`);
  assert.match(sidebar, /primaryNavItems/);
  assert.match(sidebar, /data-workspace-nav=/);
  assert.match(sidebar, /aria-current=\{activeView === item\.key \? 'page' : undefined\}/);
  assert.match(sidebar, /workspace-tools/);
  assert.match(sidebar, /workspace-tool-groups/);
  assert.match(sidebar, /<details className="workspace-tools" data-testid="workspace-tools">/);
  assert.match(sidebar, /<summary data-testid="workspace-tools-toggle" aria-label=\{t\('workspace\.allTools'\)\}>/);
  assert.doesNotMatch(sidebar, /navGroupMain|navGroupExplore|navGroupAdvanced|role="menu"/);

  const destinations = [
    'dashboard', 'plans', 'marketplace', 'bot-marketplace', 'plugin-marketplace',
    'mcp', 'mcp-apps', 'mcp-tasks', 'a2a', 'team', 'computers', 'fleet',
    'acp-control', 'fleet-console', 'agent-teams', 'agent-teams-v2', 'agent-teams-v3',
    'group', 'channels', 'skills', 'memory', 'canvas', 'tools', 'internet-data',
    'eventlog', 'voice-sessions', 'runlog', 'event-stream', 'eval-harness',
    'eval-v111', 'eval-fleet', 'agui', 'connected-apps', 'automations', 'harness2',
    'settings', 'mcp-tasks-monitor', 'doctor-team',
  ];
  for (const destination of destinations) {
    assert.ok(sidebar.includes(`key: '${destination}'`), `missing workspace destination: ${destination}`);
  }
});

test('agents and conversations remain separate, searchable, native workspace lists', () => {
  const sidebar = read(`${R}/components/Sidebar.tsx`);
  assert.match(sidebar, /workspace-agents/);
  assert.match(sidebar, /workspace-agent-select/);
  assert.match(sidebar, /workspace-agent-actions/);
  assert.match(sidebar, /workspace-conversations/);
  assert.match(sidebar, /workspace-conversation-list/);
  assert.match(sidebar, /data-testid="bot-search"/);
  assert.match(sidebar, /data-testid="thread-search"/);
  assert.match(sidebar, /data-testid="bot-description"/);
  assert.match(sidebar, /aria-label=\{bot\.description\?\.trim\(\)/);
  assert.match(sidebar, /data-bot-id=\{bot\.id\}/);
  assert.match(sidebar, /data-testid="bot-status"/);
  assert.match(sidebar, /aria-label=\{t\('sidebar\.pendingApprovals'/);
  assert.match(sidebar, /<details className="workspace-agent-actions">/);
  assert.match(sidebar, /<summary data-testid="bot-actions"/);
  assert.match(sidebar, /aria-controls="workspace-sidebar-scroll"/);
  assert.match(sidebar, /aria-expanded=\{!collapsed\}/);
  assert.match(sidebar, /data-testid="workspace-tools-toggle"/);
  assert.match(sidebar, /data-testid="bot-description"/);
  assert.match(sidebar, /aria-label=\{t\('sidebar\.pendingApprovals'/);
  assert.match(sidebar, /data-testid="bot-status"/);
  assert.doesNotMatch(sidebar, /data-testid="sidebar-nav-menu"|role="menuitem"|aria-haspopup="menu"/);
});

test('chat uses a reading surface, a document-style empty state and a collapsible context inspector', () => {
  const chat = read(`${R}/components/ChatView.tsx`);
  assert.match(chat, /data-testid="chat-workbench"/);
  assert.match(chat, /data-testid="chat-context-toggle"/);
  assert.match(chat, /data-testid="chat-context-panel"/);
  assert.match(chat, /aria-controls="chat-context-panel"/);
  assert.match(chat, /aria-label=\{contextOpen \? t\('chat\.hideContext'\) : t\('chat\.showContext'\)\}/);
  assert.ok(chat.includes('hidden={!contextOpen}'));
  assert.match(chat, /workspace-agent/);
  assert.match(chat, /confirmationPolicy/);
  assert.match(chat, /approvalLevel/);
  assert.ok(chat.includes("t('workspace.messageCount')") || chat.includes("t('workspace.toolCalls')"), 'inspector metrics use explicit localized workspace keys');
  assert.match(chat, /data-testid="chat-jump-to-latest"/);
  assert.match(chat, /followLatestRef/);
  assert.match(chat, /el\.scrollHeight - el\.scrollTop - el\.clientHeight <= 64/);
  assert.match(chat, /onScroll=\{handleChatScroll\}/);
  assert.match(chat, /data-testid="offline-banner"/);
  assert.match(chat, /chat-empty-workbench/);
  assert.match(chat, /chat-shortcut-hints/);
  assert.doesNotMatch(chat, /starter-grid|starter-card|data-testid="starter-prompt"/);
});

test('sidebar conversation empty state cannot overlap the secondary tools disclosure', () => {
  const css = read(`${R}/styles.css`);
  assert.match(css, /\.workspace-sidebar-scroll > \.workspace-primary-nav,\s*\.workspace-sidebar-scroll > \.workspace-agents,\s*\.workspace-sidebar-scroll > \.workspace-conversations,\s*\.workspace-sidebar-scroll > \.workspace-tools\s*\{[^}]*flex:\s*0 0 auto/s);
  assert.match(css, /\.workspace-conversations \.empty\s*\{[^}]*padding:\s*10px 0/s);
  assert.match(css, /\.workspace-conversations \.empty\s*\{[^}]*text-align:\s*left/s);
});

test('low-frequency session destinations are progressively disclosed without hiding live controls', () => {
  const app = read(`${R}/App.tsx`);
  assert.match(app, /className="chat-session-toolbar"\s+data-testid="chat-session-toolbar"/);
  assert.match(app, /data-testid="chat-session-more-toggle"/);
  assert.match(app, /aria-expanded=\{sessionToolsOpen\}/);
  assert.match(app, /aria-controls="chat-session-more-menu"/);
  assert.match(app, /hidden=\{!sessionToolsOpen\}/);
  assert.match(app, /event\.key !== 'Enter' && event\.key !== ' '/);
  assert.match(app, /event\.preventDefault\(\);[\s\S]*?setSessionToolsOpen\(\(open\) => !open\)/);
  assert.match(app, /event\.key !== 'Escape'/);
  assert.match(app, /setSessionToolsOpen\(false\)/);
  assert.match(app, /setView\('traces'\)/);
  assert.match(app, /setView\('plans'\)/);
  assert.match(app, /setShowCheckpoints\(\(v\) => !v\)/);
  assert.match(app, /data-testid="approval-tray-toggle"/);

  const css = read(`${R}/styles.css`);
  assert.match(css, /\.chat-session-toolbar \{[^}]*flex-wrap: nowrap/s);
  assert.match(css, /\.chat-session-more__menu \{/);
  assert.match(css, /\.workspace-chat-header \{[^}]*flex-wrap: nowrap/s);
  assert.match(css, /\.chat-context-toggle \{[^}]*flex: 0 0 auto/s);
});

test('App shell exposes a stable root and sends current route state to persistent navigation', () => {
  const app = read(`${R}/App.tsx`);
  assert.match(app, /className="app app-shell" data-testid="app-shell"/);
  assert.match(app, /activeView=\{view/);
  assert.match(app, /onOpenChat=\{\(\) => setView\('chat'\)\}/);
  assert.match(app, /collapsed=\{sidebarCollapsed\}/);
  // Manual sidebar choices must survive subsequent viewport/visualViewport resizes.
  assert.match(app, /onToggleCollapse=\{\(\) => \{[\s\S]*?const next = !sidebarCollapsed;[\s\S]*?sidebarCollapsePreferenceRef\.current = next;[\s\S]*?setSidebarCollapsed\(next\);[\s\S]*?\}\}/);
  assert.match(app, /if \(sidebarCollapsePreferenceRef\.current !== null\) return;/);
  assert.match(app, /window\.visualViewport\?\.addEventListener\('resize', syncResponsiveSidebar\)/);
  assert.match(app, /data-testid="app-shell"/);
});

test('workbench layout has a resizable-feeling three-region desktop grid and narrow-window adaptation', () => {
  const css = read(`${R}/styles.css`);
  assert.match(css, /\.workspace-sidebar \{[^}]*width: 296px/s);
  assert.match(css, /\.workspace-sidebar-scroll \{[^}]*overflow-y: auto/s);
  assert.match(css, /\.workspace-nav-row\.active/);
  assert.match(css, /\.workspace-agent-actions/);
  assert.match(css, /\.workspace-conversation-row/);
  assert.match(css, /\.chat-workspace-grid \{[^}]*grid-template-columns: minmax\(0, 1fr\) 276px/s);
  assert.match(css, /\.chat-context-panel \{/);
  assert.match(css, /\.chat-empty-workbench/);
  assert.match(css, /@media \(max-width: 920px\)/);
  assert.match(css, /@media \(max-width: 720px\)/);
  assert.match(css, /input\[type="checkbox"\], input\[type="radio"\] \{ width: auto/);
  assert.match(css, /\.chat-jump-latest \{[^}]*position: absolute/s);
  assert.match(css, /\.workspace-sidebar\.collapsed \.workspace-agent-avatar/);
  assert.match(css, /\.workspace-sidebar\.collapsed \.workspace-agent-list/);
  assert.doesNotMatch(css, /\.workspace-nav-scroll|\.nav-group-label|\.starter-grid|\.starter-card/);
});

test('no undefined CSS variables remain in renderer components', () => {
  const dir = path.join(root, R, 'components');
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.tsx')) continue;
    const source = fs.readFileSync(path.join(dir, f), 'utf8');
    assert.doesNotMatch(source, /var\(--bg-dim\)|var\(--hatch-widget/, f);
  }
});

test('shortId continues to protect UUID displays in Settings', async () => {
  const { shortId } = await import(path.join(root, R, 'components/shortId.ts'));
  assert.equal(shortId('91d646c5-a23c-4f44-b224-39110fdfacd1'), '91d646c5…acd1');
  assert.equal(shortId('short'), 'short');
  assert.match(read(`${R}/components/ProfileSection.tsx`), /shortId\(profile\.userId\)/);
});

test('workspace shell and chat inspector copy is translated in all six sorted locales', () => {
  const keys = [
    'workspace.primaryNav', 'workspace.agents', 'workspace.conversations',
    'workspace.allTools', 'workspace.groupBuild', 'workspace.groupOperate',
    'workspace.groupConnect', 'workspace.groupObserve', 'workspace.groupAutomate',
    'workspace.localMode', 'workspace.emptyStateEyebrow', 'workspace.emptyStateDescription',
    'workspace.context', 'workspace.session', 'workspace.agent', 'workspace.model', 'workspace.idle', 'workspace.conversationMeta',
    'workspace.activity', 'workspace.messageCount', 'workspace.toolCalls',
    'workspace.approvalAllowAll', 'workspace.approvalConfirmAll', 'workspace.approvalConfirmRisky',
    'workspace.approvalConfirmWrites', 'workspace.approvalAutoSafe',
    'workspace.noRecentActivity', 'workspace.referenceFiles', 'workspace.slashCommands',
    'chat.hideContext', 'chat.showContext', 'chat.jumpToLatest', 'chat.moreActions',
  ];
  const locales = ['en', 'vi', 'es', 'fr', 'ja', 'zh'];
  const dictionaries = Object.fromEntries(locales.map((locale) => {
    const dictionary = JSON.parse(read(`${R}/i18n/locales/${locale}.json`));
    const entries = Object.keys(dictionary);
    assert.deepEqual(entries, [...entries].sort(), `${locale} locale keys stay sorted`);
    for (const key of keys) {
      assert.equal(typeof dictionary[key], 'string', `${locale} missing ${key}`);
      assert.ok(dictionary[key].trim().length > 0, `${locale} empty ${key}`);
    }
    assert.ok(dictionary['workspace.conversationMeta'].includes('{count}'), `${locale} conversation count placeholder`);
    assert.ok(dictionary['workspace.conversationMeta'].includes('{date}'), `${locale} conversation date placeholder`);
    return [locale, dictionary];
  }));
  // A few short technical nouns (Agent, Session, Messages) are
  // legitimate French cognates; assert distinct wording on full phrases
  // and group labels instead of rejecting correct shared vocabulary.
  const mustDiffer = [
    'workspace.primaryNav', 'workspace.allTools', 'workspace.groupBuild',
    'workspace.groupOperate', 'workspace.groupConnect', 'workspace.groupObserve',
    'workspace.groupAutomate', 'workspace.localMode',
    'workspace.emptyStateEyebrow', 'workspace.emptyStateDescription',
    'workspace.noRecentActivity', 'workspace.referenceFiles',
    'workspace.slashCommands', 'chat.hideContext', 'chat.showContext',
    'chat.jumpToLatest', 'chat.moreActions',
  ];
  for (const locale of ['vi', 'es', 'fr', 'ja', 'zh']) {
    for (const key of mustDiffer) {
      assert.notEqual(dictionaries[locale][key], dictionaries.en[key], `${locale} has untranslated ${key}`);
    }
  }
});

test('Markdown inline and fenced code use Obsidian & Signal semantic theme tokens', () => {
  const css = read(`${R}/styles.css`);
  const rules = [
    [/\.md-inline-code\s*\{[^}]*color:\s*var\(--text\)[^}]*background:\s*var\(--surface-muted\)/, 'inline code uses readable theme text'],
    [/\.md-code\s*\{[^}]*background:\s*var\(--surface-muted\)/, 'fenced code uses a theme surface'],
    [/\.md-code-head\s*\{[^}]*color:\s*var\(--text-dim\)[^}]*border-bottom:\s*1px solid var\(--border\)/, 'code header uses theme tokens'],
    [/\.md-code pre code\s*\{[^}]*color:\s*var\(--text\)/, 'code text uses the active theme text'],
    [/\.tok-kw\s*\{[^}]*color:\s*var\(--accent\)/, 'keyword accents use the theme'],
    [/\.tok-str\s*\{[^}]*color:\s*var\(--code-string\)/, 'string accents use the contrast-checked theme token'],
    [/\.tok-com\s*\{[^}]*color:\s*var\(--text-dim\)/, 'comment text uses the theme'],
    [/\.tok-num\s*\{[^}]*color:\s*var\(--code-number\)/, 'numeric accents use the accessible code-number token'],
  ];
  for (const [pattern, message] of rules) assert.match(css, pattern, message);
  const linearChannel = (hex, offset) => {
    const channel = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  };
  const luminance = (hex) =>
    0.2126 * linearChannel(hex, 1)
    + 0.7152 * linearChannel(hex, 3)
    + 0.0722 * linearChannel(hex, 5);
  const contrastRatio = (foreground, background) => {
    const high = Math.max(luminance(foreground), luminance(background));
    const low = Math.min(luminance(foreground), luminance(background));
    return (high + 0.05) / (low + 0.05);
  };
  const themeBlocks = [
    ['Light', /:root,\s*:root\[data-theme="light"\]\s*\{([^}]+)\}/s],
    ['Dark', /:root\[data-theme="dark"\]\s*\{([^}]+)\}/s],
    ['System dark', /@media\s*\(prefers-color-scheme:\s*dark\)\s*\{\s*:root:not\(\[data-theme\]\)\s*\{([^}]+)\}/s],
    ['Paper', /:root\[data-theme="paper"\]\s*\{([^}]+)\}/s],
  ];
  for (const [theme, pattern] of themeBlocks) {
    const matches = [...css.matchAll(new RegExp(pattern.source, pattern.flags + 'g'))];
    const block = matches.at(-1)?.[1]; // Use the final token layer; Paper has a legacy palette before Obsidian & Signal overrides.
    assert.ok(block, theme + ' theme token block exists');
    const foreground = block.match(/--code-number:\s*(#[0-9a-f]{6})/i)?.[1];
    const background = block.match(/--surface-muted:\s*(#[0-9a-f]{6})/i)?.[1];
    assert.ok(foreground && background, theme + ' declares numeric text and code surface tokens');
    const ratio = contrastRatio(foreground, background);
    assert.ok(
      ratio >= 4.5,
      theme + ' numeric code accent must meet WCAG AA for normal text; got ' + ratio.toFixed(2) + ':1',
    );
  }
  assert.doesNotMatch(css, /\.md-code\s*\{[^}]*#[0-9a-f]{3,8}\b/i);
  assert.doesNotMatch(css, /\.md-code-head\s*\{[^}]*#[0-9a-f]{3,8}\b/i);
  assert.doesNotMatch(css, /\.md-code pre code\s*\{[^}]*#[0-9a-f]{3,8}\b/i);
  assert.doesNotMatch(css, /\.tok-(?:kw|str|com|num)\s*\{[^}]*#[0-9a-f]{3,8}\b/i);
});

test('selected conversation is exposed to assistive technology and the visual system is explicit', () => {
  const sidebar = read('apps/desktop/src/renderer/components/Sidebar.tsx');
  assert.match(sidebar, /aria-current=\{hit\.thread\.id === selectedThreadId \? 'true' : undefined\}/);
  assert.match(sidebar, /aria-current=\{thread\.id === selectedThreadId \? 'true' : undefined\}/);
  assert.match(sidebar, /data-testid="thread-new"/);

  const css = read('apps/desktop/src/renderer/styles.css');
  for (const token of ['--surface-active:', '--focus-ring:', '--shadow-pop:']) {
    assert.ok(css.includes(token), 'missing shared workbench design token ' + token);
  }
  assert.match(css, /:root\[data-theme="dark"\]/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /@media \(forced-colors: active\)/);
  assert.match(css, /\.workspace-nav-row\.active/);
  assert.match(css, /\.chat-workbench-main \.chat-input textarea:focus/);
});
