import { useEffect, useRef, useState } from 'react';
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
  activeView: string;
  onOpenChat: () => void;
  bots: BotConfigLike[];
  selectedBotId: string | null;
  onSelect: (botId: string) => void;
  onCreate: () => void;
  onEdit: (bot: BotConfigLike) => void;
  onDelete: (bot: BotConfigLike, opener: HTMLElement) => void;
  onClone: (bot: BotConfigLike) => void;
  onOpenSettings: () => void;
  // Open the existing global Cmd/Ctrl+K palette from the persistent sidebar.
  onOpenQuickFind?: () => void;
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

export default function Sidebar({ activeView, onOpenChat, bots, selectedBotId, onSelect, onCreate, onEdit, onDelete, onClone, botMeta = {}, onTogglePin, onToggleHide, onCopyConversationId, onOpenDashboard, onOpenPlanner, onOpenSettings, onOpenQuickFind, onOpenMarketplace, onOpenMcpMarketplace, onOpenMcpApps, onOpenMcpTasks, onOpenMcpTasksMonitor, onOpenDoctorTeam, onOpenA2a, onOpenTeam, onOpenComputers, onOpenFleet, onOpenAcpControl, onOpenAgentTeams, onOpenAgentTeamsV2, onOpenAgentTeamsV3, onOpenFleetConsole, onOpenBotMarketplace, onOpenPluginMarketplace, onOpenGroupChat, onOpenChannels, onOpenSkills, onOpenMemory, onOpenCanvas, onOpenAutomations, onOpenTools, onOpenInternetData, onOpenEventLog, onOpenVoiceSessions, onOpenEventStream, onOpenEvalHarness, onOpenEvalV111, onOpenEvalFleet, onOpenRunLog, onOpenAgUi, onOpenHarness2, onOpenConnectedApps, threads, selectedThreadId, threadSearchResults, onSelectThread, onCreateThread, onRenameThread, onDeleteThread, onSearchThreads, runningBotIds, pendingCounts, collapsed, onToggleCollapse }: Props) {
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
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<ThreadView | null>(null);
  const newThreadButtonRef = useRef<HTMLButtonElement | null>(null);
  const deleteTriggerRef = useRef<HTMLButtonElement | null>(null);
  const deleteDialogRef = useRef<HTMLDivElement | null>(null);
  const deleteDialogWasOpenRef = useRef(false);
  useEffect(() => {
    if (!deleteTarget) {
      if (deleteDialogWasOpenRef.current) {
        if (deleteTriggerRef.current?.isConnected) {
          deleteTriggerRef.current.focus();
        } else {
          newThreadButtonRef.current?.focus();
        }
        deleteTriggerRef.current = null;
        deleteDialogWasOpenRef.current = false;
      }
      return undefined;
    }

    deleteDialogWasOpenRef.current = true;
    const dialog = deleteDialogRef.current;
    const getFocusable = () => Array.from(
      dialog?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ) ?? [],
    ).filter((element) => element.getClientRects().length > 0 && element.getAttribute('aria-hidden') !== 'true');

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setDeleteTarget(null);
        return;
      }
      if (event.key !== 'Tab') return;

      const focusable = getFocusable();
      if (focusable.length === 0) {
        event.preventDefault();
        dialog?.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !dialog?.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !dialog?.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };

    getFocusable()[0]?.focus();
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [deleteTarget]);
  const [toolFilter, setToolFilter] = useState('');
  const navItems = [
    { key: 'dashboard', icon: 'dashboard' as IconName, label: t('sidebar.dashboard'), onOpen: onOpenDashboard },
    { key: 'plans', icon: 'plans' as IconName, label: t('sidebar.plans'), onOpen: onOpenPlanner },
    { key: 'marketplace', icon: 'store' as IconName, label: t('sidebar.marketplace'), onOpen: onOpenMarketplace },
    { key: 'bot-marketplace', icon: 'bot' as IconName, label: t('sidebar.botMarketplace'), onOpen: onOpenBotMarketplace },
    { key: 'plugin-marketplace', icon: 'package' as IconName, label: t('sidebar.pluginMarketplace'), onOpen: onOpenPluginMarketplace },
    { key: 'mcp', icon: 'plug' as IconName, label: t('sidebar.mcpMarketplace'), onOpen: onOpenMcpMarketplace },
    { key: 'mcp-apps', icon: 'grid' as IconName, label: t('sidebar.mcpApps'), onOpen: onOpenMcpApps },
    { key: 'mcp-tasks', icon: 'clock' as IconName, label: t('sidebar.mcpTasks'), onOpen: onOpenMcpTasks },
    { key: 'a2a', icon: 'link' as IconName, label: t('sidebar.a2aAgents'), onOpen: onOpenA2a },
    { key: 'team', icon: 'users' as IconName, label: t('sidebar.team'), onOpen: onOpenTeam },
    { key: 'computers', icon: 'monitor' as IconName, label: t('sidebar.computers'), onOpen: onOpenComputers },
    { key: 'fleet', icon: 'fleet' as IconName, label: t('sidebar.fleet'), onOpen: onOpenFleet },
    { key: 'acp-control', icon: 'sliders' as IconName, label: t('sidebar.acpControl'), onOpen: onOpenAcpControl },
    { key: 'fleet-console', icon: 'sliders' as IconName, label: t('sidebar.fleetConsole'), onOpen: onOpenFleetConsole },
    { key: 'agent-teams', icon: 'users' as IconName, label: t('sidebar.agentTeams'), onOpen: onOpenAgentTeams },
    { key: 'agent-teams-v2', icon: 'users' as IconName, label: t('sidebar.agentTeamsV2'), onOpen: onOpenAgentTeamsV2 },
    { key: 'agent-teams-v3', icon: 'users' as IconName, label: t('sidebar.agentTeamsV3'), onOpen: onOpenAgentTeamsV3 },
    { key: 'group', icon: 'chat' as IconName, label: t('sidebar.groupChat'), onOpen: onOpenGroupChat },
    { key: 'channels', icon: 'radio' as IconName, label: t('sidebar.channels'), onOpen: onOpenChannels },
    { key: 'skills', icon: 'spark' as IconName, label: t('sidebar.skills'), onOpen: onOpenSkills },
    { key: 'memory', icon: 'memory' as IconName, label: t('sidebar.memory'), onOpen: onOpenMemory },
    { key: 'canvas', icon: 'canvas' as IconName, label: t('sidebar.canvas'), onOpen: onOpenCanvas },
    { key: 'tools', icon: 'tools' as IconName, label: t('sidebar.tools'), onOpen: onOpenTools },
    { key: 'internet-data', icon: 'globe' as IconName, label: t('sidebar.internetData'), onOpen: onOpenInternetData },
    { key: 'eventlog', icon: 'scroll' as IconName, label: t('sidebar.eventLog'), onOpen: onOpenEventLog },
    // v1.08 (Team T5): voice v7 sessions panel.
    { key: 'voice-sessions', icon: 'mic' as IconName, label: t('sidebar.voiceSessions'), onOpen: onOpenVoiceSessions },
    { key: 'runlog', icon: 'replay' as IconName, label: t('sidebar.runLog'), onOpen: onOpenRunLog },
    { key: 'event-stream', icon: 'radio' as IconName, label: t('sidebar.eventStream'), onOpen: onOpenEventStream },
    { key: 'eval-harness', icon: 'flask' as IconName, label: t('sidebar.evalHarness'), onOpen: onOpenEvalHarness },
    // v1.11 (Team T2): Harbor eval + training data.
    { key: 'eval-v111', icon: 'flask' as IconName, label: t('sidebar.evalV111'), onOpen: onOpenEvalV111 },
    { key: 'eval-fleet', icon: 'chart' as IconName, label: t('sidebar.evalFleet'), onOpen: onOpenEvalFleet },
    { key: 'agui', icon: 'bolt' as IconName, label: t('sidebar.activityFeed'), onOpen: onOpenAgUi },
    { key: 'connected-apps', icon: 'puzzle' as IconName, label: t('sidebar.connectedApps'), onOpen: onOpenConnectedApps },
    { key: 'automations', icon: 'alarm' as IconName, label: t('sidebar.automations'), onOpen: onOpenAutomations },
    { key: 'harness2', icon: 'plug' as IconName, label: t('sidebar.harness2'), onOpen: onOpenHarness2 },
    { key: 'settings', icon: 'gear' as IconName, label: t('sidebar.settings'), onOpen: onOpenSettings },
    // v1.06 (Team T5): appended at the end of the nav list.
    { key: 'mcp-tasks-monitor', icon: 'chart' as IconName, label: t('sidebar.mcpTasksMonitor'), onOpen: onOpenMcpTasksMonitor },
    { key: 'doctor-team', icon: 'health' as IconName, label: t('sidebar.doctorTeam'), onOpen: onOpenDoctorTeam },
  ];
  const primaryNavItems = [
    { key: 'chat', icon: 'chat' as IconName, label: t('workspace.chat'), onOpen: onOpenChat },
    { key: 'dashboard', icon: 'dashboard' as IconName, label: t('sidebar.dashboard'), onOpen: onOpenDashboard },
    { key: 'plans', icon: 'plans' as IconName, label: t('sidebar.plans'), onOpen: onOpenPlanner },
    { key: 'computers', icon: 'monitor' as IconName, label: t('sidebar.computers'), onOpen: onOpenComputers },
    { key: 'automations', icon: 'alarm' as IconName, label: t('sidebar.automations'), onOpen: onOpenAutomations },
    { key: 'memory', icon: 'memory' as IconName, label: t('sidebar.memory'), onOpen: onOpenMemory },
    { key: 'settings', icon: 'gear' as IconName, label: t('sidebar.settings'), onOpen: onOpenSettings },
  ];
  const toolGroups = [
    { key: 'build', label: t('workspace.groupBuild'), keys: ['canvas', 'skills', 'tools'] },
    { key: 'operate', label: t('workspace.groupOperate'), keys: ['fleet', 'acp-control', 'fleet-console', 'agent-teams', 'agent-teams-v2', 'agent-teams-v3', 'mcp-tasks', 'mcp-tasks-monitor', 'doctor-team'] },
    { key: 'connect', label: t('workspace.groupConnect'), keys: ['marketplace', 'bot-marketplace', 'plugin-marketplace', 'mcp', 'mcp-apps', 'a2a', 'team', 'group', 'channels', 'connected-apps', 'internet-data'] },
    { key: 'observe', label: t('workspace.groupObserve'), keys: ['runlog', 'eventlog', 'event-stream', 'voice-sessions', 'eval-harness', 'eval-v111', 'eval-fleet', 'agui'] },
    { key: 'automate', label: t('workspace.groupAutomate'), keys: ['automations', 'harness2'] },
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
    <aside className={'sidebar workspace-sidebar' + (collapsed ? ' collapsed' : '')} data-testid="sidebar">
      <header className="workspace-sidebar-header">
        <div className="workspace-brand">
          <span className="workspace-brand-mark" aria-hidden="true"><Icon name="bot" size={18} /></span>
          <span className="workspace-brand-copy">
            <strong>Open Bot</strong>
            <small>{t('workspace.localWorkspace')}</small>
          </span>
        </div>
        <button
          className="icon-btn-quiet sidebar-collapse-toggle"
          data-testid="sidebar-collapse-toggle"
          title={collapsed ? t('sidebar.expand') : t('sidebar.collapse')}
          aria-label={collapsed ? t('sidebar.expand') : t('sidebar.collapse')}
          aria-expanded={!collapsed}
          aria-controls="workspace-sidebar-scroll"
          onClick={() => {
            if (!collapsed) {
              onToggleCollapse();
              return;
            }
            // The region is display:none while collapsed; resetting before
            // React reveals it can be discarded by scroll restoration. Reset
            // on the next frame so every primary route starts in the visible
            // portion of the opened drawer.
            onToggleCollapse();
            requestAnimationFrame(() => {
              const scrollRegion = document.getElementById('workspace-sidebar-scroll');
              if (scrollRegion) scrollRegion.scrollTop = 0;
            });
          }}
        >
          <Icon name={collapsed ? 'chevronRight' : 'chevronLeft'} size={16} />
        </button>
      </header>

      <button
        className="workspace-new-agent"
        onClick={onCreate}
        data-testid="workspace-new-agent"
        aria-label={t('sidebar.createBot')}
      >
        <Icon name="plus" size={16} />
        <span>{t('sidebar.createBot')}</span>
      </button>

      <button
        type="button"
        className="workspace-quick-find"
        data-testid="sidebar-quick-find"
        onClick={() => onOpenQuickFind?.()}
        aria-label={t('palette.title')}
        aria-keyshortcuts="Control+K Meta+K"
        title={t('palette.title') + ' · ⌘K / Ctrl+K'}
      >
        <Icon name="search" size={16} />
        <span className="workspace-quick-find-label">{t('palette.title')}</span>
        <span className="workspace-quick-find-shortcut" aria-hidden="true">
          <kbd>⌘K</kbd><span>/</span><kbd>Ctrl+K</kbd>
        </span>
      </button>

      <div className="workspace-sidebar-scroll" id="workspace-sidebar-scroll" data-testid="workspace-nav-scroll">
        <nav className="workspace-primary-nav" aria-label={t('workspace.primaryNav')}>
          <div className="workspace-section-label">{t('workspace.sectionWorkspace')}</div>
          {primaryNavItems.map((item) => (
            <button
              key={item.key}
              type="button"
              className={'workspace-nav-row' + (activeView === item.key ? ' active' : '')}
              data-workspace-nav={item.key}
              data-nav-key={item.key}
              aria-current={activeView === item.key ? 'page' : undefined}
              aria-label={item.label}
              title={item.label}
              onClick={(event) => {
                const toolsDisclosure = event.currentTarget
                  .closest('.workspace-sidebar-scroll')
                  ?.querySelector('details.workspace-tools');
                toolsDisclosure?.removeAttribute('open');
                setToolFilter('');
                item.onOpen();
              }}
            >
              <Icon name={item.icon} size={16} />
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        <section className="workspace-agents" aria-labelledby="workspace-agents-heading">
          <div className="workspace-section-heading">
            <h2 id="workspace-agents-heading">{t('workspace.agents')}</h2>
            <span className="workspace-count">{bots.length}</span>
          </div>
          <label className="workspace-search">
            <Icon name="search" size={14} />
            <input
              type="search"
              value={botQuery}
              onChange={(e) => setBotQuery(e.target.value)}
              placeholder={t('sidebar.searchBotsPlaceholder')}
              aria-label={t('sidebar.searchBotsPlaceholder')}
              data-testid="bot-search"
            />
          </label>
          {bots.length === 0 && <p className="empty">{t('sidebar.noBots')}</p>}
          {bots.length > 0 && visibleBots.length === 0 && <p className="empty">{t('sidebar.noBotResults')}</p>}
          <div className="workspace-agent-list">
            {visibleBots.map((bot) => (
              <div
                key={bot.id}
                className={'workspace-agent-row' + (bot.id === selectedBotId ? ' active' : '')}
                data-testid="bot-row"
                data-bot-id={bot.id}
              >
                <button
                  className="workspace-agent-select"
                  type="button"
                  data-bot-id={bot.id}
                  data-testid="bot-select"
                  onClick={() => onSelect(bot.id)}
                  title={bot.description?.trim() ? bot.name + ' — ' + bot.description.trim() : bot.name}
                  aria-label={bot.description?.trim() ? bot.name + '. ' + bot.description.trim() : bot.name}
                  aria-current={bot.id === selectedBotId ? 'true' : undefined}
                >
                  <span
                    className={'workspace-agent-avatar' + (runningBotIds.has(bot.id) ? ' running' : '')}
                    data-testid="bot-avatar"
                    style={{ background: botColor(bot.color) }}
                  >
                    {botInitial(bot.name)}
                  </span>
                  <span className="workspace-agent-copy">
                    <strong>{bot.name}</strong>
                    {bot.description?.trim() && <small data-testid="bot-description">{bot.description.trim()}</small>}
                    <small className="workspace-agent-meta">{bot.providerId} · {bot.model || t('sidebar.defaultModel')}</small>
                  </span>
                  {runningBotIds.has(bot.id) && <span className="bot-status workspace-running-dot" data-testid="bot-status" role="status" aria-label={t('sidebar.botRunning')} title={t('sidebar.botRunning')} />}
                  {(pendingCounts[bot.id] ?? 0) > 0 && (
                    <span className="badge approval" data-testid="bot-approval-badge" aria-label={t('sidebar.pendingApprovals', { count: String(pendingCounts[bot.id] ?? 0) })}>{pendingCounts[bot.id]}</span>
                  )}
                  {botMeta[bot.id]?.unread === true && <span className="workspace-unread-dot" aria-label={t('botMgmt.unread')} />}
                  {botMeta[bot.id]?.pinned === true && <Icon name="pin" size={12} />}
                </button>
                <details className="workspace-agent-actions">
                  <summary data-testid="bot-actions" aria-label={t('sidebar.botActions')} title={t('sidebar.botActions')}>
                    <Icon name="dots" size={15} />
                  </summary>
                  <div className="workspace-agent-action-list">
                    <button type="button" title={botMeta[bot.id]?.pinned ? t('botMgmt.unpin') : t('botMgmt.pin')} onClick={(e) => { e.currentTarget.closest('details')?.removeAttribute('open'); onTogglePin(bot.id); }}>
                      <Icon name="pin" size={14} />{botMeta[bot.id]?.pinned ? t('botMgmt.unpin') : t('botMgmt.pin')}
                    </button>
                    <button type="button" title={t('sidebar.editBot')} onClick={(e) => { e.currentTarget.closest('details')?.removeAttribute('open'); onEdit(bot); }}>
                      <Icon name="pencil" size={14} />{t('sidebar.editBot')}
                    </button>
                    <button type="button" title={t('sidebar.cloneBot')} onClick={(e) => { e.currentTarget.closest('details')?.removeAttribute('open'); onClone(bot); }}>
                      <Icon name="copy" size={14} />{t('sidebar.cloneBot')}
                    </button>
                    <button type="button" title={t('botMgmt.copyId')} onClick={(e) => { e.currentTarget.closest('details')?.removeAttribute('open'); onCopyConversationId(bot.id); }}>
                      <Icon name="link" size={14} />{t('botMgmt.copyId')}
                    </button>
                    <button type="button" title={t('botMgmt.hide')} onClick={(e) => { e.currentTarget.closest('details')?.removeAttribute('open'); onToggleHide(bot.id); }}>
                      <Icon name="eyeOff" size={14} />{t('botMgmt.hide')}
                    </button>
                    <button type="button" className="danger" title={t('sidebar.deleteBot')} data-testid="bot-delete-trigger" onClick={(event) => onDelete(bot, event.currentTarget)}>
                      <Icon name="trash" size={14} />{t('sidebar.deleteBot')}
                    </button>
                  </div>
                </details>
              </div>
            ))}
          </div>
          {hidden.length > 0 && (
            <details className="workspace-hidden-agents">
              <summary>{t('botMgmt.showHidden', { count: String(hidden.length) })}</summary>
              {hidden.map((bot) => (
                <div key={bot.id} className="workspace-hidden-row" data-testid="bot-row-hidden">
                  <span>{bot.name}</span>
                  <button className="icon-btn-quiet" title={t('botMgmt.unhide')} aria-label={t('botMgmt.unhide')} onClick={() => onToggleHide(bot.id)}>
                    <Icon name="eye" size={14} />
                  </button>
                </div>
              ))}
            </details>
          )}
        </section>

        <section className="workspace-conversations" aria-labelledby="workspace-conversations-heading">
          <div className="workspace-section-heading">
            <h2 id="workspace-conversations-heading">{t('workspace.conversations')}</h2>
            <button
              ref={newThreadButtonRef}
              className="icon-btn-quiet"
              onClick={onCreateThread}
              aria-label={t('thread.new')}
              title={t('thread.new')}
              data-testid="thread-new"
              disabled={!selectedBot}
            >
              <span className="workspace-thread-new-glyph" aria-hidden="true">+</span>
            </button>
          </div>
          <label className="workspace-search">
            <Icon name="search" size={14} />
            <input
              type="search"
              value={query}
              onChange={(e) => handleSearch(e.target.value)}
              placeholder={t('thread.searchPlaceholder')}
              aria-label={t('thread.searchPlaceholder')}
              data-testid="thread-search"
              disabled={!selectedBot}
            />
          </label>
          {!selectedBot && <p className="workspace-empty-note">{t('workspace.selectAgentForConversations')}</p>}
          {selectedBot && searching && (
            <div className="workspace-conversation-list">
              {threadSearchResults !== null && threadSearchResults.length === 0 && <p className="empty">{t('thread.noResults')}</p>}
              {(threadSearchResults ?? []).map((hit) => (
                <button
                  key={hit.thread.id}
                  type="button"
                  className={'workspace-conversation-row' + (hit.thread.id === selectedThreadId ? ' active' : '')}
                  data-testid="thread-row"
                  data-thread-id={hit.thread.id}
                  aria-current={hit.thread.id === selectedThreadId ? 'true' : undefined}
                  onClick={() => {
                    onSelectThread(hit.thread.id);
                    setQuery('');
                    onSearchThreads('');
                  }}
                >
                  <span className="workspace-conversation-title">{hit.thread.title}</span>
                  <small>{hit.snippet}</small>
                </button>
              ))}
            </div>
          )}
          {selectedBot && !searching && (
            <div className="workspace-conversation-list">
              {threads.length === 0 && <p className="empty">{t('thread.noThreads')}</p>}
              {threads.map((thread) => (
                <div
                  key={thread.id}
                  className={'workspace-conversation-wrap' + (thread.id === selectedThreadId ? ' active' : '')}
                  data-testid="thread-row"
                  data-thread-id={thread.id}
                >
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
                    <button
                      type="button"
                      className="workspace-conversation-row"
                      onClick={() => onSelectThread(thread.id)}
                      title={thread.title}
                      aria-current={thread.id === selectedThreadId ? 'true' : undefined}
                    >
                      <span className="workspace-conversation-title">{thread.title}</span>
                      <small>{t('workspace.conversationMeta', { count: String(thread.messageCount), date: threadDate(thread) })}</small>
                    </button>
                  )}
                  <div className="workspace-conversation-actions">
                    <button className="icon-btn-quiet" title={t('thread.rename')} aria-label={t('thread.rename')} onClick={() => {
                      setRenamingId(thread.id);
                      setRenameValue(thread.title);
                    }}>
                      <Icon name="pencil" size={13} />
                    </button>
                    <button
                      className="icon-btn-quiet"
                      title={t('thread.delete')}
                      aria-label={t('thread.delete')}
                      onClick={(event) => {
                        deleteTriggerRef.current = event.currentTarget;
                        setDeleteTarget(thread);
                      }}
                    >
                      <Icon name="trash" size={13} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <details className="workspace-tools" data-testid="workspace-tools">
          <summary data-testid="workspace-tools-toggle" aria-label={t('workspace.allTools')}>
            <span><Icon name="tools" size={15} />{t('workspace.allTools')}</span>
          </summary>
          <label className="workspace-search">
            <Icon name="search" size={14} />
            <input
              type="search"
              value={toolFilter}
              onChange={(e) => setToolFilter(e.target.value)}
              placeholder={t('workspace.searchTools')}
              aria-label={t('workspace.searchTools')}
              data-testid="workspace-tool-search"
            />
          </label>
          <div className="workspace-tool-groups">
            {toolGroups.map((group) => {
              const items = navItems.filter((item) =>
                group.keys.includes(item.key) &&
                item.label.toLocaleLowerCase().includes(toolFilter.trim().toLocaleLowerCase()),
              );
              if (items.length === 0) return null;
              return (
                <section key={group.key} className="workspace-tool-group" data-nav-group={group.key}>
                  <h3>{group.label}</h3>
                  {items.map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      className={'workspace-tool-row' + (activeView === item.key ? ' active' : '')}
                      data-nav-key={item.key}
                      aria-current={activeView === item.key ? 'page' : undefined}
                      onClick={(event) => {
                        event.currentTarget.closest('details.workspace-tools')?.removeAttribute('open');
                        setToolFilter('');
                        item.onOpen();
                      }}
                    >
                      <Icon name={item.icon} size={14} />
                      <span>{item.label}</span>
                    </button>
                  ))}
                </section>
              );
            })}
          </div>
        </details>
      </div>

      <footer className="workspace-sidebar-footer">
        <span className="workspace-local-indicator"><span />{t('workspace.localMode')}</span>
        <small>{t('sidebar.localFirstNote')}</small>
      </footer>

      {deleteTarget && (
        <div className="modal-backdrop" onClick={() => setDeleteTarget(null)}>
          <div
            className="modal"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="workspace-thread-delete-heading"
            aria-describedby="workspace-thread-delete-description"
            data-testid="thread-delete-dialog"
            ref={deleteDialogRef}
            tabIndex={-1}
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="workspace-thread-delete-heading">{t('thread.deleteTitle')}</h2>
            <p id="workspace-thread-delete-description">{t('thread.deleteConfirm', { title: deleteTarget.title })}</p>
            <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
              <button className="btn secondary" autoFocus onClick={() => setDeleteTarget(null)}>{t('botForm.cancel')}</button>
              <button className="btn danger" onClick={() => {
                // The triggering row is removed after deletion; return focus
                // to the persistent new-thread action when the dialog closes.
                deleteTriggerRef.current = null;
                onDeleteThread(deleteTarget.id);
                setDeleteTarget(null);
              }}>{t('thread.delete')}</button>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
