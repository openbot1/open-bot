import { createRoot, type Root } from 'react-dom/client';
import '../../apps/desktop/src/renderer/styles.css';
import AcpControlCenterView from '../../apps/desktop/src/renderer/components/AcpControlCenterView';

const today = { totalTokens: 84200, costUsd: 1.48, calls: 19, wallMs: 412000 };
const agent = (id: string, name: string, status: string, enabled: boolean, tokenFraction: number) => ({
  id, name, status, enabled, loggedIn: true, loginLabel: 'local session', agentVersion: '1.4.2',
  lastError: null, blocked: false, reasons: [],
  budget: { maxTokensPerDay: 100000, maxCostUsdPerDay: 5, maxCallsPerDay: 80, maxWallMsPerDay: 1200000 },
  dimensions: [
    { dimension: 'tokens', used: Math.round(100000 * tokenFraction), limit: 100000, fractionUsed: tokenFraction },
    { dimension: 'cost', used: 1.48, limit: 5, fractionUsed: 0.296 },
    { dimension: 'calls', used: 19, limit: 80, fractionUsed: 0.2375 },
    { dimension: 'wallMs', used: 0, limit: 1200000, fractionUsed: null },
  ],
  today,
  total: { totalTokens: 242000, costUsd: 4.12, calls: 61, wallMs: 1210000 },
});
const snapshot = {
  today,
  total: { totalTokens: 242000, costUsd: 4.12, calls: 61, wallMs: 1210000 },
  agents: [
    agent('acp-claude', 'Claude Code', 'running', true, 0.82),
    agent('acp-codex', 'Codex CLI', 'registered', true, 0.45),
  ],
} as any;

const target = window as unknown as {
  openBot: Record<string, (...args: any[]) => Promise<any>>;
  __mountAcpControlV1?: () => boolean;
  __acpControlBack?: boolean;
};
target.__acpControlBack = false;
target.openBot = {
  'acp-control:list': async () => snapshot,
  getAcpControlSnapshot: async () => snapshot,
  'acp-control:discover': async () => [{
    backendId: 'opencode', name: 'OpenCode', installed: true,
    resolvedPath: '/usr/local/bin/opencode', command: 'opencode', speaksAcp: true,
    loggedIn: true, loginLabel: 'local session', alreadyRegistered: false,
    error: 'Provider probe failed: api_token=sk-test_ABCDEFGHIJKLMNOPQRSTUV',
  }],
  discoverAcpControlAgents: async () => [],
  'acp-control:start': async () => { throw new Error('Provider rejected request: api_key=sk-test_ABCDEFGHIJKLMNOPQRSTUV'); },
  startAcpControlAgent: async () => { throw new Error('Provider rejected request: api_key=sk-test_ABCDEFGHIJKLMNOPQRSTUV'); },
  'acp-control:stop': async () => snapshot,
  'acp-control:set-enabled': async () => snapshot,
  'acp-control:set-budget': async () => snapshot,
  'acp-control:usage': async () => [],
  'acp-control:report': async () => ({
    days: [{
      day: '2026-12-24', blocked: false,
      summary: { totalTokens: 84200, costUsd: 1.48, calls: 19, wallMs: 412000 },
    }],
    alerts: [],
  }),
};
let root: Root | null = null;
target.__mountAcpControlV1 = () => {
  const host = document.getElementById('root');
  if (!host) return false;
  root = createRoot(host);
  root.render(<AcpControlCenterView snapshot={snapshot} onBack={() => { target.__acpControlBack = true; }} />);
  return true;
};
