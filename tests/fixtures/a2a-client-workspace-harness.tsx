import { createRoot, type Root } from 'react-dom/client';
import A2aClientView from '../../apps/desktop/src/renderer/components/A2aClientView';
import { setLocale } from '../../apps/desktop/src/renderer/i18n';

let root: Root | null = null;
let calls: Array<Record<string, unknown>> = [];
let failNextA2aVerification = false;

const sampleAgent = {
  baseUrl: 'http://127.0.0.1:9001/',
  url: 'http://127.0.0.1:9001/',
  name: 'Local research peer',
  description: 'Deterministic local renderer-test agent.',
  skills: [{ id: 'research', name: 'Research', description: 'Research task' }],
  streaming: true,
  trustedAt: '2026-12-18T10:00:00.000Z',
};

function mountA2aClientWorkspace(scenario: 'ready' | 'retry'): boolean {
  // Force a non-English renderer locale so host-default formatting cannot mask regressions.
  setLocale('vi');
  const target = document.getElementById('root');
  if (!target) return false;
  if (root) {
    root.unmount();
    root = null;
  }
  calls = [];
  let listAttempts = 0;

  const api = {
    listTrustedA2aAgents: async () => {
      listAttempts += 1;
      calls.push({ method: 'listTrustedA2aAgents', attempt: listAttempts });
      if (scenario === 'retry' && listAttempts === 1) {
        throw new Error('PRIVATE /home/runner/.open-bot/secrets.json');
      }
      return [sampleAgent];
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
      if (failNextA2aVerification) {
        failNextA2aVerification = false;
        throw new Error('PRIVATE /home/runner/.open-bot/secrets.json');
      }
      return {
        baseUrl,
        name: sampleAgent.name,
        url: baseUrl,
        version: {
          ok: true,
          cardVersion: '1.0',
          negotiated: '1.0',
          warnings: [],
        },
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
      calls.push({ method: 'sendToTrustedA2aAgent', baseUrl, message });
      return {
        taskId: 'task-renderer-test-1',
        state: 'completed',
        text: 'Deterministic A2A test response.',
        artifacts: [],
      };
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
  __mountA2aClientWorkspace: (scenario: 'ready' | 'retry') => boolean;
  __getA2aClientCalls: () => Array<Record<string, unknown>>;
}).__mountA2aClientWorkspace = mountA2aClientWorkspace;
(window as unknown as { __getA2aClientCalls: () => Array<Record<string, unknown>> })
  .__getA2aClientCalls = () => calls;

(window as unknown as { __setA2aLocale: (locale: string) => string })
  .__setA2aLocale = (locale) => setLocale(locale);

(window as unknown as { __failNextA2aVerification: () => void })
  .__failNextA2aVerification = () => {
    failNextA2aVerification = true;
  };
