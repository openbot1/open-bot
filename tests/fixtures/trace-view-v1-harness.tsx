import { createRoot, type Root } from 'react-dom/client';
import '../../apps/desktop/src/renderer/styles.css';
import TraceView from '../../apps/desktop/src/renderer/components/TraceView';
import type { TraceDetailView, TraceSpanView, TraceSummaryView } from '../../apps/desktop/src/renderer/types';

const startedAt = Date.parse('2026-12-23T09:00:00.000Z');
const traceId = 'trace-production-inspector-20261223';
const runId = 'run-trace-inspector-001';
const botId = 'bot-production-agent';

const spans: TraceSpanView[] = [
  {
    id: 'span-llm', traceId, runId, botId, kind: 'llm', name: 'Model response',
    startedAt, endedAt: startedAt + 1250, durationMs: 1250, status: 'ok',
    inputSummary: 'User asked for a review of the local workspace.',
    outputSummary: 'I will inspect the workspace and summarize the findings.',
    attributes: { model: 'local-model', inputTokens: 125, outputTokens: 88 },
  },
  {
    id: 'span-router', traceId, runId, botId, kind: 'router', name: 'Select execution route',
    startedAt: startedAt + 500, endedAt: startedAt + 900, durationMs: 400, status: 'ok',
    inputSummary: 'Choose the local execution route for this request.',
    outputSummary: 'Selected local model and tools.',
  },
  {
    id: 'span-tool', traceId, runId, botId, kind: 'tool', name: 'Read workspace files',
    startedAt: startedAt + 1300, endedAt: startedAt + 2380, durationMs: 1080, status: 'ok',
    inputSummary: 'paths=README.md, package.json', outputSummary: 'Read 2 files.',
    attributes: { tool: 'read_file', approval: 'not_required' },
  },
  {
    id: 'span-handoff', traceId, runId, botId, kind: 'handoff', name: 'Delegate repository scan',
    startedAt: startedAt + 2400, endedAt: startedAt + 3650, durationMs: 1250, status: 'ok',
    inputSummary: 'Delegate a focused scan of project configuration.',
    outputSummary: 'Subtask completed and returned 3 findings.',
  },
  {
    id: 'span-guardrail', traceId, runId, botId, kind: 'guardrail', name: 'Policy check',
    startedAt: startedAt + 3700, endedAt: startedAt + 3820, durationMs: 120, status: 'ok',
    inputSummary: 'Validate the requested read-only operation.',
    outputSummary: 'Allowed by the current workspace policy.',
  },
  {
    id: 'span-approval', traceId, runId, botId, kind: 'approval', name: 'Approval decision',
    startedAt: startedAt + 3900, endedAt: startedAt + 4020, durationMs: 120, status: 'blocked',
    inputSummary: 'A destructive operation was requested by a tool.',
    outputSummary: 'The operation remained blocked pending user approval.',
  },
  {
    id: 'span-error', traceId, runId, botId, kind: 'error', name: 'Optional remote lookup',
    startedAt: startedAt + 4100, endedAt: startedAt + 4550, durationMs: 450, status: 'error',
    inputSummary: 'Remote lookup request api_key=TRACE_GH_TOKEN_12345678901234567890',
    outputSummary: 'Provider response carried eyJabcdefghijk.abcdefghijk.abcdefghijk',
    error: 'The optional lookup failed with credential ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890; local analysis continued.',
    attributes: { credential: 'AKIAABCDEFGHIJKLMNOP', retry: 1 },
  },
];

const summary: TraceSummaryView = {
  traceId,
  runId,
  botId,
  startedAt,
  endedAt: startedAt + 4600,
  durationMs: 4600,
  status: 'ok',
  spanCount: spans.length,
  kinds: ['llm', 'router', 'tool', 'handoff', 'guardrail', 'approval', 'error'],
  totalInputTokens: 325,
  totalOutputTokens: 214,
};

const detail: TraceDetailView = {
  ...summary,
  spans,
};

const target = window as unknown as {
  openBot: Record<string, unknown>;
  __mountTraceView?: () => boolean;
  __traceBack?: boolean;
};
target.openBot = {
  'traces:list': async () => [summary],
  'traces:get': async (input: { traceId: string }) =>
    input.traceId === traceId ? detail : null,
};
target.__traceBack = false;

let root: Root | null = null;
target.__mountTraceView = () => {
  const host = document.getElementById('root');
  if (!host) return false;
  root = createRoot(host);
  root.render(<TraceView onBack={() => { target.__traceBack = true; }} />);
  return true;
};
