import { createRoot, type Root } from 'react-dom/client';
import DoctorPanel from '../../apps/desktop/src/renderer/components/DoctorPanel';
import { setLocale } from '../../apps/desktop/src/renderer/i18n';

type Mode = 'success' | 'report-fail' | 'reject' | 'pending' | 'missing';
type Report = {
  ok: boolean;
  summary: { ok: number; warn: number; fail: number };
  checks: Array<{ id: string; label: string; status: 'ok' | 'warn' | 'fail'; detail: string; hint?: string }>;
  checkedAt: string;
  durationMs: number;
};
const successReport: Report = {
  ok: true,
  summary: { ok: 3, warn: 1, fail: 0 },
  checks: [
    { id: 'runtime', label: 'Runtime', status: 'ok', detail: 'Node runtime available' },
    { id: 'storage', label: 'Storage', status: 'ok', detail: 'Local storage writable' },
    { id: 'network', label: 'Network', status: 'warn', detail: 'Optional provider is not configured', hint: 'Configure it in Settings if needed.' },
  ],
  checkedAt: '2027-01-02T00:00:00.000Z',
  durationMs: 24,
};
const failureReport: Report = {
  ...successReport,
  ok: false,
  summary: { ok: 2, warn: 1, fail: 1 },
  checks: [{ id: 'runtime', label: 'Runtime', status: 'fail', detail: 'A required runtime check failed', hint: 'Review the local runtime configuration.' }],
};
let root: Root | null = null;
let mode: Mode = 'success';
let pendingResolve: ((value: Report) => void) | null = null;
const api: { runDoctor?: () => Promise<Report> } = {};
function runDoctor(): Promise<Report> {
  if (mode === 'reject') return Promise.reject(new Error('DOCTOR_FIXTURE_SECRET_SHOULD_NOT_RENDER'));
  if (mode === 'pending') return new Promise((resolve) => { pendingResolve = resolve; });
  return Promise.resolve(mode === 'report-fail' ? failureReport : successReport);
}
function setMode(next: Mode): void {
  mode = next;
  api.runDoctor = next === 'missing' ? undefined : runDoctor;
}
function mount(): boolean {
  setLocale('vi');
  const element = document.getElementById('root');
  if (!element) return false;
  api.runDoctor = runDoctor;
  (window as unknown as { openBot: unknown }).openBot = api;
  root?.unmount();
  root = createRoot(element);
  root.render(<div className="app app-shell" style={{ display: 'block', minHeight: '100vh', padding: 24 }}>
    <main style={{ maxWidth: 760, margin: '0 auto', padding: 24 }}>
      <h1>System Doctor acceptance</h1>
      <DoctorPanel />
    </main>
  </div>);
  return true;
}
(window as unknown as {
  __mountDoctor: () => boolean;
  __unmountDoctor: () => void;
  __setDoctorMode: (mode: Mode) => void;
  __resolveDoctor: () => void;
}).__mountDoctor = mount;
(window as unknown as { __unmountDoctor: () => void }).__unmountDoctor = () => { root?.unmount(); root = null; };
(window as unknown as { __setDoctorMode: (mode: Mode) => void }).__setDoctorMode = setMode;
(window as unknown as { __resolveDoctor: () => void }).__resolveDoctor = () => {
  const resolve = pendingResolve;
  pendingResolve = null;
  if (resolve) resolve(successReport);
};
mount();
