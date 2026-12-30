/**
 * Real-renderer Electron harness for HarnessV2View routine deletion.
 * All persistence and IPC calls are local in-memory mocks.
 */
import { createRoot, type Root } from 'react-dom/client';
import HarnessV2View from '../../apps/desktop/src/renderer/components/HarnessV2View';
import type { BotConfigLike } from '../../apps/desktop/src/renderer/types';

const stamp = '2026-12-01T00:00:00.000Z';
const initialRoutines = [
  { id: 'routine-one', botId: 'bot-1', name: 'Routine One', trigger: { kind: 'manual' }, action: { kind: 'notify', message: 'one' }, enabled: true, createdAt: stamp, updatedAt: stamp },
  { id: 'routine-two', botId: 'bot-1', name: 'Routine Two', trigger: { kind: 'manual' }, action: { kind: 'notify', message: 'two' }, enabled: true, createdAt: stamp, updatedAt: stamp },
  { id: 'routine-three', botId: 'bot-1', name: 'Routine Three', trigger: { kind: 'manual' }, action: { kind: 'notify', message: 'three' }, enabled: true, createdAt: stamp, updatedAt: stamp },
];

let root: Root | null = null;
let routines = [...initialRoutines];
let deleteCallCount = 0;
const pendingDeletes = new Map<string, () => void>();

function listHarnessRoutines() {
  return Promise.resolve(routines.map((routine) => ({ ...routine })));
}

function deleteHarnessRoutine(id: string): Promise<void> {
  deleteCallCount += 1;
  return new Promise((resolve) => {
    pendingDeletes.set(id, () => {
      routines = routines.filter((routine) => routine.id !== id);
      pendingDeletes.delete(id);
      resolve();
    });
  });
}

function resolveDelete(id: string): boolean {
  const resolve = pendingDeletes.get(id);
  if (!resolve) return false;
  resolve();
  return true;
}

function mountHarnessV2(): boolean {
  const el = document.getElementById('root');
  if (!el) return false;
  routines = initialRoutines.map((routine) => ({ ...routine }));
  deleteCallCount = 0;
  pendingDeletes.clear();
  (window as unknown as Record<string, unknown>).openBot = {
    listHarnessRoutines,
    listHarnessRoutineRuns: async () => [],
    getHarnessWebhookStats: async () => ({
      listening: true, port: 8800, total: 0, accepted: 0, rejected: 0, rejectedByReason: {},
    }),
    probeHarnessHealth: async () => [],
    tailHarnessEvents: async () => ({ events: [] }),
    onHarnessRunsChanged: () => () => undefined,
    onHarnessHealthChanged: () => () => undefined,
    deleteHarnessRoutine,
  };
  if (root) {
    root.unmount();
    root = null;
  }
  root = createRoot(el);
  root.render(
    <HarnessV2View
      bots={[{ id: 'bot-1', name: 'Test Bot' } as BotConfigLike]}
      onBack={() => undefined}
    />,
  );
  return true;
}

(window as unknown as Record<string, unknown>).__mountHarnessV2 = mountHarnessV2;
(window as unknown as Record<string, unknown>).__resolveHarnessDelete = resolveDelete;
(window as unknown as Record<string, unknown>).__pendingHarnessDeletes = () => [...pendingDeletes.keys()];
(window as unknown as Record<string, unknown>).__harnessDeleteCallCount = () => deleteCallCount;
