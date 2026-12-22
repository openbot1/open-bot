import { useEffect, useState } from 'react';
import type { BotConfigLike, ThreadSearchHitView, ThreadView } from '../types';
import { useT } from '../i18n/useT';
import { filterBots } from './botList';
import { botColor, botInitial } from './botColors';
import { Icon, type IconName } from './icons';
import {
  hiddenBots as getHiddenBots,
  sortBots,
  type BotMetaMap,
} from './botManager';

interface Props {
  bots: BotConfigLike[];
  selectedBotId: string | null;
  onSelect: (botId: string) => void;
  onCreate: () => void;
  onEdit: (bot: BotConfigLike) => void;
  onDelete: (bot: BotConfigLike) => void;
  onClone: (bot: BotConfigLike) => void;
  onOpenSettings: () => void;
  onOpenMarketplace: () => void;
  onOpenMcpMarketplace: () => void;
  // v0.98 (T6): MCP Apps (sandboxed iframe) + MCP Tasks (long-running).
  onOpenMcpApps: () => void;
  onOpenMcpTasks: () => void;
  // v1.06 (Team T5): MCP Tasks monitor panel + Doctor/Team/Engine panel.
  onOpenMcpTasksMonitor: () => void;
  onOpenDoctorTeam: () => void;
  onOpenA2a: () => void;
  onOpenTeam: () => void;
  // v0.96 (T6): dashboard + planner (plan flow) destinations.
  onOpenDashboard: () => void;
  onOpenPlanner: () => void;
  // v0.96 (T6): per-bot UI state (pin / unread / hide) — App owns
  // the meta map; the sidebar only renders it and reports toggles.
  botMeta: BotMetaMap;
  onTogglePin: (botId: string) => void;
  onToggleHide: (botId: string) => void;
  onCopyConversationId: (botId: string) => void;
  // Team B (platform wave): one computer per bot.
  onOpenComputers: () => void;
  // Team D (fleet): multi-user fleet layer.
  onOpenFleet: () => void;
  // v1.12 (Team T4): ACP Control Center — managed external CLI agents.
  onOpenAcpControl: () => void;
  // v1.09 (Team T1): Agent Teams v1 — team tracking.
  onOpenAgentTeams: () => void;
  // v1.10 (Team T3): Agent Teams v2 - dashboard (locks, disk mailbox, forks, cost).
  onOpenAgentTeamsV2: () => void;
  onOpenAgentTeamsV3: () => void;
  // v1.02 (Team T6): fleet console v2 + bot/plugin marketplaces.
  onOpenFleetConsole: () => void;
  onOpenBotMarketplace: () => void;
  onOpenPluginMarketplace: () => void;
  onOpenGroupChat: () => void;
  // v0.96 (Team T4): Channels — shared workspaces for several bots.
  onOpenChannels: () => void;
  onOpenSkills: () => void;
  // v0.95d4 (Team D4): MemoryView — long-term memory management.
  onOpenMemory: () => void;
  // v0.86c: CanvasView — view a bot's canvases.
  onOpenCanvas: () => void;
  onOpenAutomations: () => void;
  onOpenHarness2: () => void;
  onOpenTools: () => void;
  // v0.95 (Team D1): Internet data — feeds + watched pages.
  onOpenInternetData: () => void;
  // v0.90a (Team G): harness event log.
  onOpenEventLog: () => void;
  // v1.08 (Team T5): voice v7 sessions panel.
  onOpenVoiceSessions: () => void;
  // v1.03 (Team T6): cross-run event stream + eval harness.
  onOpenEventStream: () => void;
  onOpenEvalHarness: () => void;
  // v1.11 (Team T2): Harbor eval + training data + Agent Profiles.
  onOpenEvalV111: () => void;
  // v1.05 (Team T6): eval + fleet dashboard.
  onOpenEvalFleet: () => void;
  // v1.01 (Team T1): event-sourced run log (replay a run, fork).
  onOpenRunLog: () => void;
  // v0.97 (Team T3): AG-UI live activity feed.
  onOpenAgUi: () => void;
  onOpenConnectedApps: () => void;
  // v0.59 (UI-5): threads of the selected bot. `threadSearchResults`
  // is null when no search is active (show the full thread list);
  // a non-null array (possibly empty) replaces the list while searching.
  threads: ThreadView[];
  selectedThreadId: string | null;
  threadSearchResults: ThreadSearchHitView[] | null;
  onSelectThread: (threadId: string) => void;
  onCreateThread: () => void;
  onRenameThread: (threadId: string, title: string) => void;
  onDeleteThread: (threadId: string) => void;
  onSearchThreads: (query: string) => void;
  // v0.60 (UI-9 + UI-11): bots with a chat turn in flight, and pending
  // decision cards per bot (approval / permission / interrupt) — the
  // sidebar running dot and approval badge. App owns both; the sidebar
  // only renders them.
  runningBotIds: ReadonlySet<string>;
  pendingCounts: Record<string, number>;
  // v0.79c (UI parity §7, responsive): collapsed sidebar — icon rail
  // (avatars only). App owns the state (initially collapsed on narrow
  // windows, < 760px); the toggle button lives at the top of the
  // sidebar so it stays reachable while collapsed.
  collapsed: boolean;
  onToggleCollapse: () => void;
}

export default function Sidebar({ bots, selectedBotId, onSelect, onCreate, onEdit, onDelete, onClone, botMeta = {}, onTogglePin, onToggleHide, onCopyConversationId, onOpenDashboard, onOpenPlanner, onOpenSettings, onOpenMarketplace, onOpenMcpMarketplace, onOpenMcpApps, onOpenMcpTasks, onOpenMcpTasksMonitor, onOpenDoctorTeam, onOpenA2a, onOpenTeam, onOpenComputers, onOpenFleet, onOpenAcpControl, onOpenAgentTeams, onOpenAgentTeamsV2, onOpenAgentTeamsV3, onOpenFleetConsole, onOpenBotMarketplace, onOpenPluginMarketplace, onOpenGroupChat, onOpenChannels, onOpenSkills, onOpenMemory, onOpenCanvas, onOpenAutomations, onOpenTools, onOpenInternetData, onOpenEventLog, onOpenVoiceSessions, onOpenEventStream, onOpenEvalHarness, onOpenEvalV111, onOpenEvalFleet, onOpenRunLog, onOpenAgUi, onOpenHarness2, onOpenConnectedApps, threads, selectedThreadId, threadSearchResults, onSelectThread, onCreateThread, onRenameThread, onDeleteThread, onSearchThreads, runningBotIds, pendingCounts, collapsed, onToggleCollapse }: Props) {
  const t = useT();
  // v0.59 (UI-5): thread search box + inline rename + delete confirm
  // (in-app modal, never window.confirm).
  const [query, setQuery] = useState('');
  // v0.60 (UI-11): bot search — filters the bot list by name/provider
  // (diacritic-insensitive, see components/botList.ts).
  const [botQuery, setBotQuery] = useState('');
  // v0.96 (T6): pinned bots sort to the top; hidden bots leave the
  // list until the user shows them again (see botManager.ts).
  const visibleBots = sortBots(filterBots(bots, botQuery), botMeta);
  const hidden = getHiddenBots(bots, botMeta);
  const [showHidden, setShowHidden] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<ThreadView | null>(null);
  // v0.62 (UI-13): the bottom nav collapses into one menu — the
  // bot/thread lists keep their height instead of being pushed up by
  // a wall of buttons. Esc closes the menu (and the thread-delete
  // modal below); picking a destination closes it too.
  const [navOpen, setNavOpen] = useState(false);
  const [navFilter, setNavFilter] = useState('');
  const [botMenuId, setBotMenuId] = useState<string | null>(null);
  useEffect(() => {
    if (!navOpen && !deleteTarget && !botMenuId) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setNavOpen(false);
        setNavFilter('');
        setDeleteTarget(null);
        setBotMenuId(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navOpen, deleteTarget, botMenuId]);
  // Move focus into each opened bot menu; menu navigation is managed
  // with ArrowUp/ArrowDown/Home/End so Tab order does not walk every row.
  useEffect(() => {
    if (!botMenuId) return;
    const row = Array.from(
      document.querySelectorAll<HTMLElement>('[data-testid="bot-row"]'),
    ).find((element) => element.dataset.botId === botMenuId);
    row?.querySelector<HTMLButtonElement>('.bot-actions-menu [role="menuitem"]')?.focus();
  }, [botMenuId]);
  const navItems = [
    { key: 'dashboard', icon: 'dashboard' as IconName, group: 'main', label: t('sidebar.dashboard'), onOpen: onOpenDashboard },
    { key: 'plans', icon: 'plans' as IconName, group: 'main', label: t('sidebar.plans'), onOpen: onOpenPlanner },
    { key: 'marketplace', icon: 'store' as IconName, group: 'explore', label: t('sidebar.marketplace'), onOpen: onOpenMarketplace },
    { key: 'bot-marketplace', icon: 'bot' as IconName, group: 'explore', label: t('sidebar.botMarketplace'), onOpen: onOpenBotMarketplace },
    { key: 'plugin-marketplace', icon: 'package' as IconName, group: 'explore', label: t('sidebar.pluginMarketplace'), onOpen: onOpenPluginMarketplace },
    { key: 'mcp', icon: 'plug' as IconName, group: 'explore', label: t('sidebar.mcpMarketplace'), onOpen: onOpenMcpMarketplace },
    { key: 'mcp-apps', icon: 'grid' as IconName, group: 'explore', label: t('sidebar.mcpApps'), onOpen: onOpenMcpApps },
    { key: 'mcp-tasks', icon: 'clock' as IconName, group: 'advanced', label: t('sidebar.mcpTasks'), onOpen: onOpenMcpTasks },
    { key: 'a2a', icon: 'link' as IconName, group: 'advanced', label: t('sidebar.a2aAgents'), onOpen: onOpenA2a },
    { key: 'team', icon: 'users' as IconName, group: 'explore', label: t('sidebar.team'), onOpen: onOpenTeam },
    { key: 'computers', icon: 'monitor' as IconName, group: 'main', label: t('sidebar.computers'), onOpen: onOpenComputers },
    { key: 'fleet', icon: 'fleet' as IconName, group: 'advanced', label: t('sidebar.fleet'), onOpen: onOpenFleet },
    { key: 'acp-control', icon: 'sliders' as IconName, group: 'advanced', label: t('sidebar.acpControl'), onOpen: onOpenAcpControl },
    { key: 'fleet-console', icon: 'sliders' as IconName, group: 'advanced', label: t('sidebar.fleetConsole'), onOpen: onOpenFleetConsole },
    { key: 'agent-teams', icon: 'users' as IconName, group: 'advanced', label: t('sidebar.agentTeams'), onOpen: onOpenAgentTeams },
    { key: 'agent-teams-v2', icon: 'users' as IconName, group: 'advanced', label: t('sidebar.agentTeamsV2'), onOpen: onOpenAgentTeamsV2 },
    { key: 'agent-teams-v3', icon: 'users' as IconName, group: 'advanced', label: t('sidebar.agentTeamsV3'), onOpen: onOpenAgentTeamsV3 },
    { key: 'group', icon: 'chat' as IconName, group: 'main', label: t('sidebar.groupChat'), onOpen: onOpenGroupChat },
    { key: 'channels', icon: 'radio' as IconName, group: 'main', label: t('sidebar.channels'), onOpen: onOpenChannels },
    { key: 'skills', icon: 'spark' as IconName, group: 'main', label: t('sidebar.skills'), onOpen: onOpenSkills },
    { key: 'memory', icon: 'memory' as IconName, group: 'main', label: t('sidebar.memory'), onOpen: onOpenMemory },
    { key: 'canvas', icon: 'canvas' as IconName, group: 'main', label: t('sidebar.canvas'), onOpen: onOpenCanvas },
    { key: 'tools', icon: 'tools' as IconName, group: 'main', label: t('sidebar.tools'), onOpen: onOpenTools },
    { key: 'internet-data', icon: 'globe' as IconName, group: 'explore', label: t('sidebar.internetData'), onOpen: onOpenInternetData },
    { key: 'eventlog', icon: 'scroll' as IconName, group: 'advanced', label: t('sidebar.eventLog'), onOpen: onOpenEventLog },
    // v1.08 (Team T5): voice v7 sessions panel.
    { key: 'voice-sessions', icon: 'mic' as IconName, group: 'advanced', label: t('sidebar.voiceSessions'), onOpen: onOpenVoiceSessions },
    { key: 'runlog', icon: 'replay' as IconName, group: 'advanced', label: t('sidebar.runLog'), onOpen: onOpenRunLog },
    { key: 'event-stream', icon: 'radio' as IconName, group: 'advanced', label: t('sidebar.eventStream'), onOpen: onOpenEventStream },
    { key: 'eval-harness', icon: 'flask' as IconName, group: 'advanced', label: t('sidebar.evalHarness'), onOpen: onOpenEvalHarness },
    // v1.11 (Team T2): Harbor eval + training data.
    { key: 'eval-v111', icon: 'flask' as IconName, group: 'advanced', label: t('sidebar.evalV111'), onOpen: onOpenEvalV111 },
    { key: 'eval-fleet', icon: 'chart' as IconName, group: 'advanced', label: t('sidebar.evalFleet'), onOpen: onOpenEvalFleet },
    { key: 'agui', icon: 'bolt' as IconName, group: 'advanced', label: t('sidebar.activityFeed'), onOpen: onOpenAgUi },
    { key: 'connected-apps', icon: 'puzzle' as IconName, group: 'main', label: t('sidebar.connectedApps'), onOpen: onOpenConnectedApps },
    { key: 'automations', icon: 'alarm' as IconName, group: 'main', label: t('sidebar.automations'), onOpen: onOpenAutomations },
    { key: 'harness2', icon: 'plug' as IconName, group: 'advanced', label: t('sidebar.harness2'), onOpen: onOpenHarness2 },
    { key: 'settings', icon: 'gear' as IconName, group: 'main', label: t('sidebar.settings'), onOpen: onOpenSettings },
    // v1.06 (Team T5): appended at the end of the nav list.
    { key: 'mcp-tasks-monitor', icon: 'chart' as IconName, group: 'advanced', label: t('sidebar.mcpTasksMonitor'), onOpen: onOpenMcpTasksMonitor },
    { key: 'doctor-team', icon: 'health' as IconName, group: 'advanced', label: t('sidebar.doctorTeam'), onOpen: onOpenDoctorTeam },
  ];
  const searching = query.trim() !== '';
  const selectedBot = bots.find((b) => b.id === selectedBotId) ?? null;

  const handleSearch = (value: string) => {
    setQuery(value);
    onSearchThreads(value);
  };

  const commitRename = (thread: ThreadView) => {
    // Enter and blur can both fire for one edit — commit at most once.
    if (renamingId !== thread.id) return;
    const title = renameValue.trim();
    setRenamingId(null);
    if (title && title !== thread.title) onRenameThread(thread.id, title);
  };

  const threadDate = (thread: ThreadView) => {
    try {
      return new Date(thread.createdAt).toLocaleDateString();
    } catch {
      return '';
    }
  };
  return (
    <aside className={collapsed ? 'sidebar collapsed' : 'sidebar'} data-testid="sidebar">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div className="brand" style={{ flex: 1 }}>
          <span className="brand-mark" aria-hidden="true"><Icon name="bot" size={17} /></span>
          <h1>Open Bot</h1>
        </div>
        <button
          className="icon-btn-quiet sidebar-collapse-toggle"
          data-testid="sidebar-collapse-toggle"
          title={collapsed ? t('sidebar.expand') : t('sidebar.collapse')}
          aria-label={collapsed ? t('sidebar.expand') : t('sidebar.collapse')}
          aria-expanded={!collapsed}
          onClick={onToggleCollapse}
        >
          <Icon name={collapsed ? 'chevronRight' : 'chevronLeft'} size={16} />
        </button>
      </div>
      <button className="btn sidebar-nav-btn" onClick={onCreate} aria-label={t('sidebar.createBot')} title={t('sidebar.createBot')}><Icon name="plus" size={15} />{!collapsed && t('sidebar.createBot')}</button>
      <h2>{t('sidebar.yourBots')}</h2>
      <input
        type="search"
        value={botQuery}
        onChange={(e) => setBotQuery(e.target.value)}
        placeholder={t('sidebar.searchBotsPlaceholder')}
        aria-label={t('sidebar.searchBotsPlaceholder')}
        data-testid="bot-search"
      />
      {bots.length === 0 && <p className="empty">{t('sidebar.noBots')}</p>}
      {bots.length > 0 && visibleBots.length === 0 && (
        <p className="empty">{t('sidebar.noBotResults')}</p>
      )}
      {visibleBots.map((bot) => (
        <div key={bot.id} className={`bot-item ${bot.id === selectedBotId ? 'active' : ''}`} data-testid="bot-row" data-bot-id={bot.id}>
          {/* v0.60 (UI-11): running/idle dot — a bot with a turn in
              flight shows green, everything else idle grey. */}
          <span
            className={`bot-status ${runningBotIds.has(bot.id) ? 'running' : 'idle'}`}
            title={runningBotIds.has(bot.id) ? t('sidebar.botRunning') : t('sidebar.botIdle')}
            aria-label={runningBotIds.has(bot.id) ? t('sidebar.botRunning') : t('sidebar.botIdle')}
          >
            ●
          </span>
          {/* v0.62 (UI-13): avatar — coloured circle with the bot's
              initial, so bots are recognisable at a glance. v0.79c: in
              the collapsed rail the name button is hidden by CSS, so
              the avatar itself becomes the select button. */}
          {collapsed ? (
            <button
              className="bot-avatar"
              style={{ background: botColor(bot.color), border: 'none', cursor: 'pointer' }}
              data-testid="bot-avatar"
              data-bot-id={bot.id}
              title={bot.name}
              aria-label={bot.name}
              onClick={() => onSelect(bot.id)}
            >
              {botInitial(bot.name)}
            </button>
          ) : (
            <span
              className="bot-avatar"
              style={{ background: botColor(bot.color) }}
              data-testid="bot-avatar"
              aria-hidden="true"
            >
              {botInitial(bot.name)}
            </span>
          )}
          <button className="bot-item bot-row-main" style={{ border: 'none', padding: 0 }} onClick={() => onSelect(bot.id)} title={bot.description?.trim() ? `${bot.name} — ${bot.description.trim()}` : bot.name}>
            <span className="name">
              {bot.name}
              <span className="meta">{bot.providerId} · {bot.model || t('sidebar.defaultModel')}</span>
              {/* v0.77 (UI parity §3.3): short description under the name. */}
              {bot.description?.trim() && (
                <span className="desc" data-testid="bot-description">{bot.description.trim()}</span>
              )}
            </span>
          </button>
          {/* v0.60 (UI-9): pending decision cards for this bot — the
              count mirrors the approval tray; 0 shows no badge. */}
          {(pendingCounts[bot.id] ?? 0) > 0 && (
            <span
              className="badge approval"
              data-testid="bot-approval-badge"
              title={t('sidebar.pendingApprovals', { count: String(pendingCounts[bot.id] ?? 0) })}
            >
              {pendingCounts[bot.id] ?? 0}
            </span>
          )}
          {/* v0.96 (T6): unread dot — the bot streamed while another
              bot was selected (cleared when the bot is opened). */}
          {botMeta[bot.id]?.unread === true && (
            <span
              className="badge"
              data-testid="bot-unread-dot"
              title={t('botMgmt.unread')}
              aria-label={t('botMgmt.unread')}
              style={{ background: '#2563eb', minWidth: 8, width: 8, height: 8, padding: 0, borderRadius: '50%' }}
            />
          )}
          {/* v0.96 (T6): pinned bots sort to the top (pin icon filled). */}
          {botMeta[bot.id]?.pinned === true && (
            <span className="pin-mark" title={t('botMgmt.pinned')} aria-label={t('botMgmt.pinned')}><Icon name="pin" size={13} /></span>
          )}
          <span className="bot-actions-wrap">
            <button
              className="icon-btn-quiet"
              data-testid="bot-actions"
              title={t('sidebar.botActions')}
              aria-label={t('sidebar.botActions')}
              aria-haspopup="menu"
              aria-expanded={botMenuId === bot.id}
              onClick={() => setBotMenuId(botMenuId === bot.id ? null : bot.id)}
            >
              <Icon name="dots" size={16} />
            </button>
            {botMenuId === bot.id && (
              <>
              <span className="sidebar-nav-overlay" onClick={() => setBotMenuId(null)} />
              <span
                className="bot-actions-menu"
                role="menu"
                aria-label={t('sidebar.botActions')}
                onKeyDown={(e) => {
                  const items = Array.from(
                    e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
                  );
                  const current = items.indexOf(document.activeElement as HTMLButtonElement);
                  let nextIndex: number | null = null;
                  if (e.key === 'Escape' || (e.key === 'Tab' && e.shiftKey)) {
                    e.preventDefault();
                    e.stopPropagation();
                    e.currentTarget.parentElement
                      ?.querySelector<HTMLButtonElement>('[data-testid="bot-actions"]')
                      ?.focus();
                    setBotMenuId(null);
                    return;
                  }
                  if (e.key === 'Tab') {
                    e.preventDefault();
                    e.stopPropagation();
                    const focusable = Array.from(
                      document.querySelectorAll<HTMLElement>(
                        'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])',
                      ),
                    ).filter((element) => element.getClientRects().length > 0);
                    const lastItem = items[items.length - 1];
                    const lastIndex = focusable.indexOf(lastItem);
                    const next = lastIndex >= 0 ? focusable[lastIndex + 1] : null;
                    setBotMenuId(null);
                    (next ?? document.querySelector<HTMLElement>('[data-testid="sidebar-nav-menu"]'))?.focus();
                    return;
                  }
                  if (e.key === 'ArrowDown') nextIndex = (current + 1 + items.length) % items.length;
                  else if (e.key === 'ArrowUp') nextIndex = (current - 1 + items.length) % items.length;
                  else if (e.key === 'Home') nextIndex = 0;
                  else if (e.key === 'End') nextIndex = items.length - 1;
                  if (nextIndex !== null && items[nextIndex]) {
                    e.preventDefault();
                    items[nextIndex].focus();
                  }
                }}
              >
                <button type="button" role="menuitem" onClick={() => { setBotMenuId(null); onTogglePin(bot.id); }}><Icon name="pin" size={14} />{botMeta[bot.id]?.pinned ? t('botMgmt.unpin') : t('botMgmt.pin')}</button>
                <button type="button" role="menuitem" title={t('sidebar.editBot')} onClick={() => { setBotMenuId(null); onEdit(bot); }}><Icon name="pencil" size={14} />{t('sidebar.editBot')}</button>
                <button type="button" role="menuitem" title={t('sidebar.cloneBot')} onClick={() => { setBotMenuId(null); onClone(bot); }}><Icon name="copy" size={14} />{t('sidebar.cloneBot')}</button>
                <button type="button" role="menuitem" onClick={() => { setBotMenuId(null); onCopyConversationId(bot.id); }}><Icon name="link" size={14} />{t('botMgmt.copyId')}</button>
                <button type="button" role="menuitem" onClick={() => { setBotMenuId(null); onToggleHide(bot.id); }}><Icon name="eyeOff" size={14} />{t('botMgmt.hide')}</button>
                <button type="button" role="menuitem" className="danger" title={t('sidebar.deleteBot')} onClick={() => { setBotMenuId(null); onDelete(bot); }}><Icon name="trash" size={14} />{t('sidebar.deleteBot')}</button>
              </span>
              </>
            )}
          </span>
        </div>
      ))}
      {hidden.length > 0 && (
        <button
          className="btn secondary"
          style={{ marginTop: 4 }}
          data-testid="sidebar-show-hidden"
          onClick={() => setShowHidden((v) => !v)}
        >
          {showHidden
            ? t('botMgmt.hideHidden')
            : t('botMgmt.showHidden', { count: String(hidden.length) })}
        </button>
      )}
      {showHidden && hidden.map((bot) => (
        <div key={bot.id} className="bot-item" data-testid="bot-row-hidden" data-bot-id={bot.id}>
          <span className="name" style={{ opacity: 0.6 }}>{bot.name}</span>
          <button className="icon-btn-quiet" title={t('botMgmt.unhide')} aria-label={t('botMgmt.unhide')} onClick={() => onToggleHide(bot.id)}><Icon name="eye" size={15} /></button>
        </div>
      ))}
      {selectedBot && (
        <>
          <div className="row" style={{ justifyContent: 'space-between', marginTop: 4 }}>
            <h2 style={{ margin: 0 }}>{t('thread.title')}</h2>
            <button
              className="btn secondary"
              style={{ padding: '4px 10px' }}
              onClick={onCreateThread}
              aria-label={t('thread.new')}
              title={t('thread.new')}
              data-testid="thread-new"
            >
              {collapsed ? '+' : `+ ${t('thread.new')}`}
            </button>
          </div>
          <input
            type="search"
            value={query}
            onChange={(e) => handleSearch(e.target.value)}
            placeholder={t('thread.searchPlaceholder')}
            aria-label={t('thread.searchPlaceholder')}
            data-testid="thread-search"
          />
          {searching ? (
            <>
              {threadSearchResults !== null && threadSearchResults.length === 0 && (
                <p className="empty" style={{ padding: '12px 0' }}>{t('thread.noResults')}</p>
              )}
              {(threadSearchResults ?? []).map((hit) => (
                <div key={hit.thread.id} className={`bot-item ${hit.thread.id === selectedThreadId ? 'active' : ''}`} data-testid="thread-row">
                  <button
                    className="bot-item bot-row-main"
                    style={{ border: 'none', padding: 0 }}
                    onClick={() => {
                      onSelectThread(hit.thread.id);
                      setQuery('');
                      onSearchThreads('');
                    }}
                    title={hit.thread.title}
                  >
                    <span className="name">
                      {hit.thread.title}
                      <span className="meta">{hit.snippet}</span>
                    </span>
                  </button>
                </div>
              ))}
            </>
          ) : (
            <>
              {threads.length === 0 && <p className="empty" style={{ padding: '12px 0' }}>{t('thread.noThreads')}</p>}
              {threads.map((thread) => (
                <div key={thread.id} className={`bot-item ${thread.id === selectedThreadId ? 'active' : ''}`} data-testid="thread-row">
                  {renamingId === thread.id ? (
                    <input
                      autoFocus
                      value={renameValue}
                      data-testid="thread-rename-input"
                      onChange={(e) => setRenameValue(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitRename(thread);
                        if (e.key === 'Escape') setRenamingId(null);
                      }}
                      onBlur={() => commitRename(thread)}
                      placeholder={t('thread.renamePlaceholder')}
                      aria-label={t('thread.renamePlaceholder')}
                    />
                  ) : (
                    <button className="bot-item bot-row-main" style={{ border: 'none', padding: 0 }} onClick={() => onSelectThread(thread.id)} title={thread.title}>
                      <span className="name">
                        {thread.title}
                        <span className="meta">
                          {thread.messageCount} · {threadDate(thread)}
                        </span>
                      </span>
                    </button>
                  )}
                  <button
                    className="icon-btn-quiet"
                    title={t('thread.rename')}
                    aria-label={t('thread.rename')}
                    onClick={() => {
                      setRenamingId(thread.id);
                      setRenameValue(thread.title);
                    }}
                  >
                    <Icon name="pencil" size={14} />
                  </button>
                  <button className="icon-btn-quiet" title={t('thread.delete')} aria-label={t('thread.delete')} onClick={() => setDeleteTarget(thread)}><Icon name="trash" size={14} /></button>
                </div>
              ))}
            </>
          )}
        </>
      )}
      <div style={{ flex: 1 }} />
      <div className="sidebar-nav">
        <button
          className="btn secondary sidebar-nav-btn"
          data-testid="sidebar-nav-menu"
          aria-expanded={navOpen}
          aria-haspopup="menu"
          onClick={() => setNavOpen((v) => !v)}
          title={navOpen ? t('sidebar.navMenuClose') : t('sidebar.navMenu')}
          aria-label={t('sidebar.navMenu')}
        >
          {collapsed ? <Icon name="dots" size={16} /> : t('sidebar.navMenu')}
        </button>
        {navOpen && (
          <>
            {/* Click-outside closes the menu (Esc and picking a
                destination already did); the overlay sits under the
                dropdown (z-index 4 vs 5) so menu rows stay clickable. */}
            <div className="sidebar-nav-overlay" onClick={() => { setNavOpen(false); setNavFilter(''); }} />
            <nav className="sidebar-nav-dropdown" aria-label={t('sidebar.navMenu')} data-testid="sidebar-nav-dropdown">
              <input
                type="search"
                className="nav-filter"
                value={navFilter}
                onChange={(e) => setNavFilter(e.target.value)}
                placeholder={t('sidebar.navFilterPlaceholder')}
                aria-label={t('sidebar.navFilterPlaceholder')}
                data-testid="sidebar-nav-filter"
                autoFocus
              />
              {(['main', 'explore', 'advanced'] as const).map((group) => {
                const items = navItems.filter(
                  (item) => item.group === group
                    && item.label.toLowerCase().includes(navFilter.trim().toLowerCase()),
                );
                if (items.length === 0) return null;
                const groupLabel = t(
                  group === 'main'
                    ? 'sidebar.navGroupMain'
                    : group === 'explore'
                      ? 'sidebar.navGroupExplore'
                      : 'sidebar.navGroupAdvanced',
                );
                return (
                  <div key={group} role="group" aria-label={groupLabel}>
                    <div className="nav-group-label">
                      {groupLabel}
                    </div>
                    {items.map((item) => (
                      <button
                        key={item.key}
                        type="button"
                        className="nav-item"
                        data-nav-key={item.key}
                        onClick={() => {
                          setNavOpen(false);
                          setNavFilter('');
                          item.onOpen();
                        }}
                      >
                        <Icon name={item.icon} size={15} />
                        {item.label}
                      </button>
                    ))}
                  </div>
                );
              })}
              {navItems.every((item) => !item.label.toLowerCase().includes(navFilter.trim().toLowerCase())) && (
                <p className="nav-empty">{t('sidebar.navNoResults')}</p>
              )}
            </nav>
          </>
        )}
      </div>
      <p className="sidebar-note" style={{ fontSize: 12, color: 'var(--text-dim)', margin: '4px 0 0' }}>
        {t('sidebar.localFirstNote')}
      </p>
      {deleteTarget && (
        <div className="modal-backdrop" onClick={() => setDeleteTarget(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h2>{t('thread.deleteTitle')}</h2>
            <p>{t('thread.deleteConfirm', { title: deleteTarget.title })}</p>
            <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
              <button className="btn secondary" onClick={() => setDeleteTarget(null)}>
                {t('botForm.cancel')}
              </button>
              <button
                className="btn danger"
                onClick={() => {
                  onDeleteThread(deleteTarget.id);
                  setDeleteTarget(null);
                }}
              >
                {t('thread.delete')}
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
