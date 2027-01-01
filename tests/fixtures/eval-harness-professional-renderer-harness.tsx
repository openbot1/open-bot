import { createRoot, type Root } from 'react-dom/client';
import EvalHarnessView from '../../apps/desktop/src/renderer/components/EvalHarnessView';

let root: Root | null = null;
let reportCalls: Array<Record<string, unknown>> = [];

const suite = {
  id: 'suite-smoke',
  name: 'Release regression',
  description: 'Recorded-run production acceptance',
  cases: [{
    id: 'case-smoke',
    name: 'Recorded run has no errors',
    description: '',
    prompt: 'Verify a saved run',
    checks: [{ kind: 'no-errors' }],
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  }],
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

const runs = [{
  runId: 'run-smoke-001',
  botId: 'bot-smoke',
  title: 'Recorded Linux smoke run',
  status: 'completed',
  startedAt: '2026-12-01T00:00:00.000Z',
  endedAt: '2026-12-01T00:00:02.000Z',
  eventCount: 4,
  lastSeq: 4,
  toolCalls: 1,
  fileChanges: 0,
  errors: 0,
}];

const PRIVATE_KEY_TEXT = '-----BEGIN PRIVATE KEY-----\\nrecorded-run-fixture-secret\\n-----END PRIVATE KEY-----';

const report = {
  suiteId: suite.id,
  suiteName: suite.name,
  at: Date.now(),
  results: [{
    caseId: 'case-smoke',
    caseName: 'Recorded run has no errors',
    runId: 'run-smoke-001',
    passed: true,
    checks: [{ check: { kind: 'no-errors' }, passed: true, detail: 'No recorded errors' }],
    score: 1,
  }],
  passed: 1,
  failed: 0,
  skipped: [],
  passRate: 1,
  totalTokens: 123,
  slowestMs: 250,
};

function installMock(scenario: string): void {
  reportCalls = [];
  const api: Record<string, unknown> = {
    'evals:list': () => scenario === 'load-fails' || scenario === 'load-fails-secret'
      ? Promise.reject(new Error(scenario === 'load-fails-secret' ? PRIVATE_KEY_TEXT : 'evals list failed'))
      : Promise.resolve(
        scenario === 'redaction'
          ? [{ ...suite, name: PRIVATE_KEY_TEXT, cases: suite.cases.map((item) => ({ ...item, name: PRIVATE_KEY_TEXT })) }]
          : [suite],
      ),
    'runlog:list': () => Promise.resolve(
      scenario === 'redaction' ? [{ ...runs[0], title: PRIVATE_KEY_TEXT }] : runs,
    ),
    'evals:run-suite': (payload: Record<string, unknown>) => {
      reportCalls.push(payload);
      if (scenario !== 'redaction') return Promise.resolve(report);
      return Promise.resolve({
        ...report,
        suiteName: PRIVATE_KEY_TEXT,
        skipped: [PRIVATE_KEY_TEXT],
        results: report.results.map((result) => ({
          ...result,
          caseName: PRIVATE_KEY_TEXT,
          checks: result.checks.map((check) => ({ ...check, detail: PRIVATE_KEY_TEXT })),
        })),
      });
    },
    'evals:create-suite': (payload: { name: string }) => Promise.resolve({
      ...suite,
      id: 'suite-created',
      name: payload.name,
      cases: [],
    }),
    'evals:add-case': (payload: Record<string, unknown>) => Promise.resolve({
      id: 'case-created',
      name: String(payload.name ?? 'New case'),
      description: '',
      prompt: String(payload.prompt ?? ''),
      checks: Array.isArray(payload.checks) ? payload.checks : [],
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    }),
  };
  (window as unknown as { openBot: unknown }).openBot = api;
}

function mountEvalHarness(scenario = 'loaded'): boolean {
  installMock(scenario);
  const element = document.getElementById('root');
  if (!element) return false;
  if (root) {
    root.unmount();
    root = null;
  }
  root = createRoot(element);
  root.render(<EvalHarnessView onBack={() => {
    (window as unknown as { __evalHarnessBack?: boolean }).__evalHarnessBack = true;
  }} />);
  return true;
}

(window as unknown as {
  __mountEvalHarness: (scenario?: string) => boolean;
  __evalHarnessReportCalls: () => Array<Record<string, unknown>>;
}).__mountEvalHarness = mountEvalHarness;
(window as unknown as { __evalHarnessReportCalls: () => Array<Record<string, unknown>> }).__evalHarnessReportCalls = () => reportCalls;
