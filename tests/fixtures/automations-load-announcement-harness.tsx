/**
 * Real-renderer harness for AutomationsView's initial load live region.
 * IPC is local and deterministic; the automation-list promise stays pending
 * until the test resolves it, so the loading state can be inspected.
 */
import { createRoot, type Root } from 'react-dom/client';
import AutomationsView from '../../apps/desktop/src/renderer/components/AutomationsView';
import type { BotConfigLike, AutomationLike } from '../../apps/desktop/src/renderer/types';

let root: Root | null = null;
let resolveList: ((items: AutomationLike[]) => void) | null = null;

function mountAutomationsLoadHarness(): boolean {
  const element = document.getElementById('root');
  if (!element) return false;

  resolveList = null;
  (window as unknown as Record<string, unknown>).openBot = {
    listAutomations: () => new Promise<AutomationLike[]>((resolve) => {
      resolveList = resolve;
    }),
    listAutomationRuns: async () => [],
    onAutomationRunsChanged: () => () => undefined,
  };

  if (root) {
    root.unmount();
    root = null;
  }
  root = createRoot(element);
  root.render(
    <AutomationsView
      bots={[{ id: 'bot-1', name: 'Evidence Bot' } as BotConfigLike]}
      botId="bot-1"
      onBack={() => undefined}
      onSelectBot={() => undefined}
    />,
  );
  return true;
}

function resolveAutomationList(): boolean {
  const resolve = resolveList;
  if (!resolve) return false;
  resolve([]);
  resolveList = null;
  return true;
}

const target = window as unknown as Record<string, unknown>;
target.__mountAutomationsLoadHarness = mountAutomationsLoadHarness;
target.__resolveAutomationList = resolveAutomationList;
