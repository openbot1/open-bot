import { createRoot, type Root } from 'react-dom/client';
import FleetConsoleView from '../../apps/desktop/src/renderer/components/FleetConsoleView';
import { setLocale } from '../../apps/desktop/src/renderer/i18n';

const BASE_TIME = Date.UTC(2026, 11, 19, 4, 0, 0);
const EVENTS = [
  {
    id: 'audit-requested-1',
    seq: 1,
    at: BASE_TIME,
    actor: 'operator-one',
    action: 'quota.set.requested',
    target: 'workspace:alpha',
    detail: { phase: 'requested', transactionId: 'tx-committed', internalContext: 'DO_NOT_RENDER_AUDIT_DETAIL_SECRET' },
  },
  {
    id: 'audit-applied-1',
    seq: 2,
    at: BASE_TIME + 1_000,
    actor: 'system',
    action: 'quota.set.applied',
    target: 'workspace:alpha',
    detail: { phase: 'applied', transactionId: 'tx-committed', apiKey: 'DO_NOT_RENDER_APPLIED_SECRET' },
  },
  {
    id: 'audit-requested-2',
    seq: 3,
    at: BASE_TIME + 2_000,
    actor: 'operator-two',
    action: 'workspace.start.requested',
    target: 'workspace:beta',
    detail: { phase: 'requested', transactionId: 'tx-unresolved', privatePath: '/private/DO_NOT_RENDER_PATH' },
  },
];

let root: Root | null = null;
const calls: Array<{ channel: string; args: unknown[] }> = [];

function installMockApi(): void {
  const api: Record<string, (...args: unknown[]) => Promise<unknown>> = {
    'fleet:console-overview': async (...args) => {
      calls.push({ channel: 'fleet:console-overview', args });
      return { bots: [], alerts: [], quotas: [] };
    },
    'fleet:console-users': async (...args) => {
      calls.push({ channel: 'fleet:console-users', args });
      return [];
    },
    'fleet:audit': async (...args) => {
      calls.push({ channel: 'fleet:audit', args });
      return EVENTS;
    },
    'fleet:audit-verify': async (...args) => {
      calls.push({ channel: 'fleet:audit-verify', args });
      return { ok: true, checked: EVENTS.length };
    },
  };
  Object.defineProperty(window, 'openBot', { configurable: true, value: api });
}

function mountFleetAudit(): boolean {
  setLocale('en');
  installMockApi();
  const element = document.getElementById('root');
  if (!element) return false;
  root?.unmount();
  root = createRoot(element);
  root.render(<FleetConsoleView onBack={() => undefined} />);
  return true;
}

(window as unknown as { __mountFleetAudit: () => boolean }).__mountFleetAudit = mountFleetAudit;
(window as unknown as { __getFleetAuditCalls: () => typeof calls }).__getFleetAuditCalls = () => calls;
