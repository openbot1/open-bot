import { createRoot, type Root } from 'react-dom/client';
import A2aClientView from '../../apps/desktop/src/renderer/components/A2aClientView';
import { setLocale } from '../../apps/desktop/src/renderer/i18n';

let root: Root | null = null;
let calls: Array<Record<string, unknown>> = [];
let nextTaskNumber = 1;

const sampleAgent = {
  baseUrl: 'http://127.0.0.1:9001/',
  url: 'http://127.0.0.1:9001/',
  name: 'Local research peer',
  description: 'Deterministic local renderer-test agent.',
  skills: [{ id: 'research', name: 'Research', description: 'Research task' }],
  streaming: true,
  trustedAt: '2026-12-18T10:00:00.000Z',
};

const secondaryAgent = {
  ...sampleAgent,
  baseUrl: 'http://127.0.0.1:9002/',
  url: 'http://127.0.0.1:9002/',
  name: 'Secondary research peer',
};

function mountA2aTaskResultCopy(): boolean {
  setLocale('en');
  const target = document.getElementById('root');
  if (!target) return false;
  if (root) {
    root.unmount();
    root = null;
  }
  calls = [];
  nextTaskNumber = 1;

  const api = {
    listTrustedA2aAgents: async () => {
      calls.push({ method: 'listTrustedA2aAgents' });
      return [sampleAgent, secondaryAgent];
    },
    addTrustedA2aAgent: async (baseUrl: string, token?: string) => {
      calls.push({ method: 'addTrustedA2aAgent', baseUrl, token: token ?? null });
      return { ...sampleAgent, baseUrl, url: baseUrl };
    },
    removeTrustedA2aAgent: async (baseUrl: string) => {
      calls.push({ method: 'removeTrustedA2aAgent', baseUrl });
      return [];
    },
    verifyA2aCard: async (baseUrl: string) => {
      calls.push({ method: 'verifyA2aCard', baseUrl });
      return {
        baseUrl,
        name: sampleAgent.name,
        url: baseUrl,
        version: { ok: true, cardVersion: '1.0', negotiated: '1.0', warnings: [] },
        signature: {
          present: true,
          valid: true,
          keyId: 'verified-test-key-123456',
          trustedBefore: true,
          firstSeen: false,
          reason: null,
        },
        trusted: true,
      };
    },
    sendToTrustedA2aAgent: async (baseUrl: string, message: string) => {
      const taskNumber = nextTaskNumber++;
      calls.push({ method: 'sendToTrustedA2aAgent', baseUrl, message, taskNumber });
      const taskResult = {
        taskId: 'task-copy-evidence-' + taskNumber,
        state: 'completed',
        text: taskNumber === 1
          ? 'Deterministic A2A task result.'
          : 'Updated A2A task result.',
        artifacts: [],
      };
      if (message === 'deferred A2A trial') {
        return new Promise<typeof taskResult>((resolve) => {
          (window as unknown as { __resolveDeferredA2aSend?: () => void }).__resolveDeferredA2aSend =
            () => resolve(taskResult);
        });
      }
      return taskResult;
    },
    getA2aNetworkPolicy: async () => ({
      allowExternal: false,
      warningAcknowledged: false,
    }),
    setA2aNetworkPolicy: async (policy: { allowExternal: boolean; warningAcknowledged: boolean }) => {
      calls.push({ method: 'setA2aNetworkPolicy', ...policy });
      return { localApiStillLoopback: true };
    },
  };

  (window as unknown as { openBot: unknown }).openBot = api;
  root = createRoot(target);
  root.render(<A2aClientView onBack={() => calls.push({ method: 'back' })} />);
  return true;
}

(window as unknown as {
  __mountA2aTaskResultCopy: () => boolean;
  __getA2aTaskResultCopyCalls: () => Array<Record<string, unknown>>;
}).__mountA2aTaskResultCopy = mountA2aTaskResultCopy;
(window as unknown as { __getA2aTaskResultCopyCalls: () => Array<Record<string, unknown>> })
  .__getA2aTaskResultCopyCalls = () => calls;
