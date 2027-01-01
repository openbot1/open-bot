import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import TaskPanel from '../../apps/desktop/src/renderer/components/TaskPanel';
import { setLocale } from '../../apps/desktop/src/renderer/i18n';
import type { TaskView } from '../../apps/desktop/src/renderer/types';

let root: Root | null = null;
let refreshCount = 0;
const rootElement = () => document.getElementById('root');

function render(loading: boolean, tasks: TaskView[], error = false): boolean {
  const element = rootElement();
  if (!element) return false;
  if (!root) root = createRoot(element);
  flushSync(() => {
    root?.render(<TaskPanel tasks={tasks} loading={loading} error={error} onRefresh={() => { refreshCount += 1; }} />);
  });
  return true;
}

function mountTaskPanelHarness(): boolean {
  setLocale('vi');
  refreshCount = 0;
  return render(true, []);
}

function settleTaskPanelLoad(): boolean {
  return render(false, []);
}

function failTaskPanelLoad(): boolean {
  return render(false, [], true);
}

function showTaskPanelRows(): boolean {
  return render(false, [{
    id: 'task-evidence-1',
    title: 'Prepare local workspace report',
    status: 'running',
    detail: 'Collecting local runtime diagnostics.',
  }]);
}

function getTaskPanelRefreshCount(): number {
  return refreshCount;
}

const target = window as unknown as Record<string, unknown>;
target.__mountTaskPanelHarness = mountTaskPanelHarness;
target.__settleTaskPanelLoad = settleTaskPanelLoad;
target.__failTaskPanelLoad = failTaskPanelLoad;
target.__showTaskPanelRows = showTaskPanelRows;
target.__getTaskPanelRefreshCount = getTaskPanelRefreshCount;
