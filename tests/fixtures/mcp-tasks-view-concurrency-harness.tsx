/**
 * Bare Electron renderer harness for McpTasksView concurrency regressions.
 * The mocked openBot API exposes deferred list/cancel promises and the
 * mcp-tasks:changed callback so tests can control event ordering exactly.
 */
import { createRoot, type Root } from 'react-dom/client';
import McpTasksView from '../../apps/desktop/src/renderer/components/McpTasksView';
import type { McpTaskViewLike } from '../../apps/desktop/src/renderer/types';

type HarnessWindow = Window & {
  __mountMcpTasksView?: () => boolean;
  __unmountMcpTasksView?: () => boolean;
  __pendingMcpTaskListCount?: () => number;
  __resolveMcpTaskList?: (index: number, tasks: McpTaskViewLike[]) => boolean;
  __pushMcpTasks?: (tasks: McpTaskViewLike[]) => boolean;
  __mcpTaskCancelCalls?: () => string[];
  __resolveMcpTaskCancel?: () => boolean;
};

let root: Root | null = null;
let pendingListResolvers: Array<(tasks: McpTaskViewLike[]) => void> = [];
let changeListener: ((tasks: McpTaskViewLike[]) => void) | null = null;
let cancelCalls: string[] = [];
let resolveCancel: (() => void) | null = null;

function installMock(): void {
  pendingListResolvers = [];
  changeListener = null;
  cancelCalls = [];
  resolveCancel = null;

  const api: Record<string, unknown> = {
    listMcpTasks: () => new Promise<McpTaskViewLike[]>((resolve) => {
      pendingListResolvers.push(resolve);
    }),
    onMcpTasksChanged: (callback: (tasks: McpTaskViewLike[]) => void) => {
      changeListener = callback;
      return () => {
        if (changeListener === callback) changeListener = null;
      };
    },
    cancelMcpTask: async (_workspaceDir: string, taskKey: string) => {
      cancelCalls.push(taskKey);
      await new Promise<void>((resolve) => {
        resolveCancel = resolve;
      });
    },
  };
  (window as unknown as { openBot: unknown }).openBot = api;
}

function mount(): boolean {
  const element = document.getElementById('root');
  if (!element) return false;
  if (root) {
    root.unmount();
    root = null;
  }
  installMock();
  root = createRoot(element);
  root.render(<McpTasksView onBack={() => undefined} />);
  return true;
}

function unmount(): boolean {
  if (!root) return false;
  root.unmount();
  root = null;
  return true;
}

const harnessWindow = window as HarnessWindow;
harnessWindow.__mountMcpTasksView = mount;
harnessWindow.__unmountMcpTasksView = unmount;
harnessWindow.__pendingMcpTaskListCount = () => pendingListResolvers.length;
harnessWindow.__resolveMcpTaskList = (index, tasks) => {
  const resolve = pendingListResolvers[index];
  if (!resolve) return false;
  resolve(tasks);
  return true;
};
harnessWindow.__pushMcpTasks = (tasks) => {
  if (!changeListener) return false;
  changeListener(tasks);
  return true;
};
harnessWindow.__mcpTaskCancelCalls = () => [...cancelCalls];
harnessWindow.__resolveMcpTaskCancel = () => {
  if (!resolveCancel) return false;
  const resolve = resolveCancel;
  resolveCancel = null;
  resolve();
  return true;
};
