/**
 * Harness entry for tests/sidebar-collapse-v079-renderer.test.mjs.
 *
 * Bundled with esbuild and mounted in a bare Electron window — no
 * main process, no preload. `__mountSidebar(collapsed)` mounts the
 * real `Sidebar` with two bots (one running, one with a pending
 * approval) in expanded or collapsed mode, so the test can check the
 * icon rail: names visible when expanded, hidden when collapsed, and
 * the avatar still selects the bot while collapsed.
 *
 * The mock data holds no secret and no real account. The sidebar reads
 * the real vi.json through useT (default locale is vi).
 */
import { createRoot, type Root } from 'react-dom/client';
import { useState } from 'react';
import Sidebar from '../../apps/desktop/src/renderer/components/Sidebar';
import type { BotConfigLike, ThreadSearchHitView, ThreadView } from '../../apps/desktop/src/renderer/types';

let root: Root | null = null;

const BOTS: BotConfigLike[] = [
  { id: 'bot-a', name: 'Bot A', providerId: 'ollama', model: 'llama3', systemPrompt: '', workspaceDir: '/tmp', autoApprove: false },
  { id: 'bot-b', name: 'Bot B', providerId: 'ollama', model: 'llama3', systemPrompt: '', workspaceDir: '/tmp', autoApprove: false },
];

const THREADS: ThreadView[] = [{
  id: 'thread-a',
  botId: 'bot-a',
  title: 'Thread A',
  titleCustom: true,
  messageCount: 1,
  createdAt: '2026-12-09T00:00:00.000Z',
  updatedAt: '2026-12-09T00:00:00.000Z',
}, {
  id: 'thread-b',
  botId: 'bot-a',
  title: 'Thread B',
  titleCustom: true,
  messageCount: 2,
  createdAt: '2026-12-08T00:00:00.000Z',
  updatedAt: '2026-12-08T00:00:00.000Z',
}];

const noop = () => undefined;

function SidebarHarness({ collapsed }: { collapsed: boolean }) {
  const [currentCollapsed, setCurrentCollapsed] = useState(collapsed);
  const [selectedBotId, setSelectedBotId] = useState('bot-a');
  const [selectedThreadId, setSelectedThreadId] = useState('thread-a');
  const [threadSearchResults, setThreadSearchResults] = useState<ThreadSearchHitView[] | null>(null);
  return (
<Sidebar
      bots={BOTS}
      selectedBotId={selectedBotId}
      onSelect={(id) => {
        (window as unknown as { __selectedBot: string | null }).__selectedBot = id;
        setSelectedBotId(id);
      }}
      onCreate={() => {
        const state = window as unknown as { __createBotCount: number };
        state.__createBotCount += 1;
      }}
      onEdit={noop}
      onDelete={noop}
      onClone={noop}
      botMeta={{ 'bot-b': { pinned: true, unread: true } }}
      onTogglePin={noop}
      onToggleHide={noop}
      onCopyConversationId={noop}
      onOpenDashboard={noop}
      onOpenPlanner={noop}
      onOpenSettings={noop}
      onOpenMarketplace={noop}
      onOpenMcpMarketplace={noop}
      onOpenMcpApps={noop}
      onOpenMcpTasks={noop}
      onOpenA2a={noop}
      onOpenTeam={noop}
      onOpenComputers={noop}
      onOpenFleet={noop}
      onOpenGroupChat={noop}
      onOpenSkills={noop}
      onOpenMemory={noop}
      onOpenCanvas={noop}
      onOpenAutomations={noop}
      onOpenTools={noop}
      onOpenInternetData={noop}
      onOpenEventLog={noop}
      onOpenConnectedApps={noop}
      threads={THREADS}
      selectedThreadId={selectedThreadId}
      threadSearchResults={threadSearchResults}
      onSelectThread={setSelectedThreadId}
      onCreateThread={noop}
      onRenameThread={noop}
      onDeleteThread={noop}
      onSearchThreads={(query) => {
        const needle = query.trim().toLowerCase();
        setThreadSearchResults(needle
          ? THREADS.filter((thread) => thread.title.toLowerCase().includes(needle)).map((thread) => ({
              thread,
              snippet: 'matching title',
              matchCount: 1,
            }))
          : null);
      }}
      runningBotIds={new Set(['bot-a'])}
      pendingCounts={{ 'bot-b': 2 }}
      collapsed={currentCollapsed}
      onToggleCollapse={() => setCurrentCollapsed((value) => !value)}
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
  (window as unknown as { __selectedBot: string | null }).__selectedBot = null;
  (window as unknown as { __createBotCount: number }).__createBotCount = 0;
  (window as unknown as { __createBotCount: number }).__createBotCount = 0;
  root = createRoot(el);
  root.render(<SidebarHarness collapsed={collapsed} />);
  return true;
}

(window as unknown as { __mountSidebar: (c: boolean) => boolean }).__mountSidebar = mountSidebar;
