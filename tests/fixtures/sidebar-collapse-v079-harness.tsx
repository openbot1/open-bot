/**
 * Real-component Electron harness for the persistent workspace sidebar.
 *
 * Mounts the actual Sidebar in Chromium with two sample agents and one
 * conversation. Every meaningful navigation / conversation action records
 * a callback event so the renderer test can verify behavior, not just markup.
 */
import { useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import Sidebar from '../../apps/desktop/src/renderer/components/Sidebar';
import type { BotConfigLike, ThreadView } from '../../apps/desktop/src/renderer/types';

let root: Root | null = null;

const BOTS: BotConfigLike[] = [
  { id: 'bot-a', name: 'Bot A', providerId: 'ollama', model: 'llama3', systemPrompt: '', workspaceDir: '/tmp', autoApprove: false },
  { id: 'bot-b', name: 'Bot B', providerId: 'ollama', model: 'llama3', systemPrompt: '', workspaceDir: '/tmp', autoApprove: false },
];

const THREADS: ThreadView[] = [
  {
    id: 'thread-a',
    botId: 'bot-a',
    title: 'Conversation A',
    titleCustom: true,
    messageCount: 3,
    createdAt: '2026-12-22T12:00:00.000Z',
    updatedAt: '2026-12-22T12:05:00.000Z',
  },
];

type SidebarCall = { type: string; [key: string]: unknown };
type HarnessWindow = Window & {
  __selectedBot?: string | null;
  __sidebarCalls?: SidebarCall[];
  __mountSidebar?: (collapsed: boolean) => boolean;
};

const record = (type: string, fields: Record<string, unknown> = {}) => {
  (window as HarnessWindow).__sidebarCalls?.push({ type, ...fields });
};
const noop = () => undefined;

function SidebarHarness({ initialCollapsed }: { initialCollapsed: boolean }) {
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const harness = window as HarnessWindow;
  return (
    <Sidebar
      activeView="chat"
      onOpenChat={() => record('openChat')}
      bots={BOTS}
      selectedBotId="bot-a"
      onSelect={(id) => {
        harness.__selectedBot = id;
        record('selectBot', { botId: id });
      }}
      onCreate={() => record('createBot')}
      onEdit={(bot) => record('editBot', { botId: bot.id })}
      onDelete={(bot) => record('deleteBot', { botId: bot.id })}
      onClone={(bot) => record('cloneBot', { botId: bot.id })}
      botMeta={{ 'bot-b': { pinned: true, unread: true } }}
      onTogglePin={(id) => record('togglePin', { botId: id })}
      onToggleHide={(id) => record('toggleHide', { botId: id })}
      onCopyConversationId={(id) => record('copyConversationId', { botId: id })}
      onOpenDashboard={() => record('openDashboard')}
      onOpenPlanner={() => record('openPlanner')}
      onOpenSettings={() => record('openSettings')}
      onOpenMarketplace={() => record('openMarketplace')}
      onOpenMcpMarketplace={() => record('openMcpMarketplace')}
      onOpenMcpApps={noop}
      onOpenMcpTasks={noop}
      onOpenMcpTasksMonitor={noop}
      onOpenDoctorTeam={noop}
      onOpenA2a={noop}
      onOpenTeam={noop}
      onOpenComputers={noop}
      onOpenFleet={noop}
      onOpenAcpControl={noop}
      onOpenAgentTeams={noop}
      onOpenAgentTeamsV2={noop}
      onOpenAgentTeamsV3={noop}
      onOpenFleetConsole={noop}
      onOpenBotMarketplace={noop}
      onOpenPluginMarketplace={noop}
      onOpenGroupChat={noop}
      onOpenChannels={noop}
      onOpenSkills={noop}
      onOpenMemory={noop}
      onOpenCanvas={() => record('openCanvas')}
      onOpenAutomations={() => record('openAutomations')}
      onOpenTools={noop}
      onOpenInternetData={noop}
      onOpenEventLog={noop}
      onOpenVoiceSessions={noop}
      onOpenEventStream={noop}
      onOpenEvalHarness={noop}
      onOpenEvalV111={noop}
      onOpenEvalFleet={noop}
      onOpenRunLog={noop}
      onOpenAgUi={noop}
      onOpenHarness2={noop}
      onOpenConnectedApps={noop}
      threads={THREADS}
      selectedThreadId="thread-a"
      threadSearchResults={null}
      onSelectThread={(id) => record('selectThread', { threadId: id })}
      onCreateThread={() => record('createThread')}
      onRenameThread={(id, title) => record('renameThread', { threadId: id, title })}
      onDeleteThread={(id) => record('deleteThread', { threadId: id })}
      onSearchThreads={(query) => record('searchThreads', { query })}
      runningBotIds={new Set(['bot-a'])}
      pendingCounts={{ 'bot-b': 2 }}
      collapsed={collapsed}
      onToggleCollapse={() => setCollapsed((value) => !value)}
    />
  );
}

function mountSidebar(collapsed: boolean): boolean {
  const el = document.getElementById('root');
  if (!el) return false;
  if (root) {
    root.unmount();
    root = null;
  }
  const harness = window as HarnessWindow;
  harness.__selectedBot = null;
  harness.__sidebarCalls = [];
  root = createRoot(el);
  root.render(<SidebarHarness initialCollapsed={collapsed} />);
  return true;
}

(window as HarnessWindow).__mountSidebar = mountSidebar;
