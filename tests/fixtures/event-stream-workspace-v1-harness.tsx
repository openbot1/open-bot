import { createRoot, type Root } from 'react-dom/client';
import '../../apps/desktop/src/renderer/styles.css';
import EventStreamView from '../../apps/desktop/src/renderer/components/EventStreamView';

const baseTime = Date.parse('2026-12-26T05:40:00.000Z');
const selectedRunId = 'run-stream-active-001';
const completedRunId = 'run-stream-completed-002';
const pausedRunId = 'run-stream-paused-003';

const runs = [
  {
    runId: selectedRunId, botId: 'bot-workbench', title: 'ghp_abcdefghijklmnopqrstuvwxyz123456',
    status: 'running', startedAt: new Date(baseTime).toISOString(), eventCount: 7,
    lastSeq: 7, toolCalls: 1, fileChanges: 1, errors: 0,
  },
  {
    runId: completedRunId, botId: 'bot-research', title: 'Completed release audit',
    status: 'completed', startedAt: new Date(baseTime - 3_600_000).toISOString(),
    endedAt: new Date(baseTime - 3_590_000).toISOString(), eventCount: 3,
    lastSeq: 3, toolCalls: 1, fileChanges: 1, errors: 0,
  },
  {
    runId: pausedRunId, botId: 'bot-automation', title: 'Paused deployment sequence',
    status: 'paused', startedAt: new Date(baseTime - 7_200_000).toISOString(),
    eventCount: 3, lastSeq: 3, toolCalls: 0, fileChanges: 0, errors: 1,
  },
  ...Array.from({ length: 10 }, (_, index) => ({
    runId: 'run-stream-archived-' + String(index + 1).padStart(3, '0'),
    botId: 'bot-archive-' + (index + 1),
    title: index === 0 ? '   ' : 'Archived run ' + (index + 1),
    status: index === 9 ? 'future-state' : 'completed',
    startedAt: new Date(baseTime - 10_000_000 - index * 60_000).toISOString(),
    endedAt: new Date(baseTime - 9_999_000 - index * 60_000).toISOString(),
    eventCount: 2,
    lastSeq: 2,
    toolCalls: 0,
    fileChanges: 0,
    errors: 0,
  })),
];

const rawEvents = [
  ['run.started', selectedRunId, baseTime, { title: 'Production workbench review' }],
  ['run.prompt', selectedRunId, baseTime + 500, { text: 'Inspect the local release branch and summarize UI readiness.' }],
  ['model.response', selectedRunId, baseTime + 1_000, { inputTokens: 125, outputTokens: 88, text: 'I will verify the release checks.' }],
  ['tool.call', selectedRunId, baseTime + 1_500, { tool: 'read_file', argKeys: ['path', 'encoding'] }],
  ['tool.result', selectedRunId, baseTime + 2_000, { tool: 'read_file', status: 'ok', outputPreview: 'Read the requested configuration and UI files.' }],
  ['file.change', selectedRunId, baseTime + 2_500, { kind: 'modified', path: 'apps/desktop/src/renderer/App.tsx' }],
  ['run.completed', selectedRunId, baseTime + 3_000, { finalText: 'The local review completed.' }],
  ['run.started', completedRunId, baseTime - 3_600_000, { title: 'Completed release audit' }],
  ['tool.call', completedRunId, baseTime - 3_599_000, { tool: 'verify_release', argKeys: ['commit'] }],
  ['run.completed', completedRunId, baseTime - 3_598_000, { finalText: 'All release checks passed.' }],
  ['run.started', pausedRunId, baseTime - 7_200_000, { title: 'Paused deployment sequence' }],
  ['compile.error', pausedRunId, baseTime - 7_199_000, { firstError: 'Preview deployment requires owner approval.' }],
  ['run.paused', pausedRunId, baseTime - 7_198_000, { reason: 'Awaiting owner approval.' }],
] as const;

const sequenceByRun = new Map<string, number>();
const events = rawEvents.map((row, index) => {
  const seq = (sequenceByRun.get(row[1]) ?? 0) + 1;
  sequenceByRun.set(row[1], seq);
  return {
    type: row[0],
    runId: row[1],
    at: new Date(row[2]).toISOString(),
    payload: row[3],
    seq,
    prevHash: 'safe-prev-' + index,
    hash: 'safe-hash-' + index,
  };
}).sort((left, right) => Date.parse(left.at) - Date.parse(right.at));

function buildResult(input: {
  runIds?: string[];
  types?: string[];
  text?: string;
  limit?: number;
}) {
  const query = (input.text ?? '').trim().toLowerCase();
  const selected = events.filter((event) =>
    (!input.runIds?.length || input.runIds.includes(event.runId)) &&
    (!input.types?.length || input.types.includes(event.type)) &&
    (!query || JSON.stringify(event.payload).toLowerCase().includes(query)),
  );
  const counts: Record<string, number> = {};
  const byRun: Record<string, number> = {};
  for (const event of selected) {
    counts[event.type] = (counts[event.type] ?? 0) + 1;
    byRun[event.runId] = (byRun[event.runId] ?? 0) + 1;
  }
  const errors = selected.filter((event) => /error|failed|aborted/.test(event.type)).length;
  const buckets = new Map<number, { at: number; count: number; errors: number }>();
  for (const event of selected) {
    const minute = Math.floor(Date.parse(event.at) / 60_000) * 60_000;
    const bucket = buckets.get(minute) ?? { at: minute, count: 0, errors: 0 };
    bucket.count += 1;
    if (/error|failed|aborted/.test(event.type)) bucket.errors += 1;
    buckets.set(minute, bucket);
  }
  const limit = Math.min(500, Math.max(1, input.limit ?? 500));
  const visible = selected.slice(-limit);
  return {
    events: visible,
    summary: {
      total: selected.length,
      byType: counts,
      byRun,
      errors,
      errorRate: selected.length > 0 ? errors / selected.length : 0,
      tokensUsed: 1210,
      toolCalls: selected.filter((event) => event.type === 'tool.call').length,
      runs: Object.keys(byRun).length,
      firstAt: selected[0]?.at ?? null,
      lastAt: selected[selected.length - 1]?.at ?? null,
    },
    buckets: [
      ...[...buckets.values()].sort((left, right) => left.at - right.at),
      { at: Number.NaN, count: 1, errors: 0 },
      { at: Number.MAX_SAFE_INTEGER, count: 1, errors: 0 },
      { at: baseTime, count: 1, errors: 2 },
    ],
  };
}

const target = window as unknown as {
  openBot: Record<string, (...args: any[]) => Promise<any>>;
  __mountEventStreamView?: () => boolean;
  __eventStreamBack?: boolean;
};
target.__eventStreamBack = false;
target.openBot = {
  'runlog:list': async () => runs,
  listRunLogs: async () => runs,
  'runlog:event-stream': async (input: {
    runIds?: string[];
    types?: string[];
    text?: string;
    limit?: number;
  }) => buildResult(input),
  readEventStream: async (input: {
    runIds?: string[];
    types?: string[];
    text?: string;
    limit?: number;
  }) => buildResult(input),
};

let root: Root | null = null;
target.__mountEventStreamView = () => {
  const host = document.getElementById('root');
  if (!host) return false;
  root = createRoot(host);
  root.render(<EventStreamView onBack={() => { target.__eventStreamBack = true; }} />);
  return true;
};