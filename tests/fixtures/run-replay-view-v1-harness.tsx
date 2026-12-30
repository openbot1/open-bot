import { createRoot, type Root } from 'react-dom/client';
import '../../apps/desktop/src/renderer/styles.css';
import RunReplayView from '../../apps/desktop/src/renderer/components/RunReplayView';

const baseTime = Date.parse('2026-12-23T10:30:00.000Z');
const selectedRunId = 'run-replay-selected-001';
const completedRunId = 'run-replay-completed-002';
const pausedRunId = 'run-replay-paused-003';
const runs = [
  {
    runId: selectedRunId,
    botId: 'bot-workbench',
    title: 'Production workbench review',
    status: 'running',
    startedAt: new Date(baseTime).toISOString(),
    eventCount: 7,
    lastSeq: 7,
    toolCalls: 2,
    fileChanges: 1,
    errors: 0,
  },
  {
    runId: completedRunId,
    botId: 'bot-research',
    title: 'Completed release audit',
    status: 'completed',
    startedAt: new Date(baseTime - 86_400_000).toISOString(),
    endedAt: new Date(baseTime - 86_390_000).toISOString(),
    eventCount: 5,
    lastSeq: 5,
    toolCalls: 1,
    fileChanges: 2,
    errors: 0,
  },
  {
    runId: pausedRunId,
    botId: 'bot-automation',
    title: 'Paused deployment sequence',
    status: 'paused',
    startedAt: new Date(baseTime - 3_600_000).toISOString(),
    eventCount: 4,
    lastSeq: 4,
    toolCalls: 1,
    fileChanges: 0,
    errors: 1,
  },
];

const eventTypes = [
  ['run.started', { title: 'Production workbench review' }],
  ['run.prompt', { text: 'Inspect the local release branch and summarize the UI readiness.' }],
  ['model.response', { text: 'I will verify the release checks and review the changed workspaces.' }],
  ['tool.call', { tool: 'read_file', argKeys: ['path', 'encoding'] }],
  ['tool.result', { tool: 'read_file', status: 'ok', outputPreview: 'Read the requested configuration and UI files.' }],
  ['file.change', { kind: 'modified', path: 'apps/desktop/src/renderer/components/RunReplayView.tsx' }],
  ['run.completed', { finalText: 'The review completed with no unresolved local blockers.' }],
] as const;

const events = eventTypes.map(([type, payload], index) => ({
  seq: index + 1,
  runId: selectedRunId,
  at: new Date(baseTime + index * 850).toISOString(),
  type,
  payload,
  prevHash: 'sanitized-prev-' + index,
  hash: 'sanitized-hash-' + index,
}));

const alternateEvents = [
  {
    seq: 1, runId: completedRunId, at: new Date(baseTime - 86_400_000).toISOString(),
    type: 'run.started', payload: { title: 'Completed release audit' }, prevHash: 'safe-prev-a', hash: 'safe-hash-a',
  },
  {
    seq: 2, runId: completedRunId, at: new Date(baseTime - 86_399_000).toISOString(),
    type: 'tool.call', payload: { tool: 'verify_release', argKeys: ['commit'] }, prevHash: 'safe-prev-b', hash: 'safe-hash-b',
  },
  {
    seq: 3, runId: completedRunId, at: new Date(baseTime - 86_398_000).toISOString(),
    type: 'run.completed', payload: { finalText: 'All release checks passed.' }, prevHash: 'safe-prev-c', hash: 'safe-hash-c',
  },
];
const pausedEvents = [
  {
    seq: 1, runId: pausedRunId, at: new Date(baseTime - 3_600_000).toISOString(),
    type: 'run.started', payload: { title: 'Paused deployment sequence' }, prevHash: 'safe-prev-p1', hash: 'safe-hash-p1',
  },
  {
    seq: 2, runId: pausedRunId, at: new Date(baseTime - 3_599_000).toISOString(),
    type: 'tool.call', payload: { tool: 'deploy_preview', argKeys: ['target'] }, prevHash: 'safe-prev-p2', hash: 'safe-hash-p2',
  },
  {
    seq: 3, runId: pausedRunId, at: new Date(baseTime - 3_598_000).toISOString(),
    type: 'compile.error', payload: { firstError: 'Preview deployment requires approval.' }, prevHash: 'safe-prev-p3', hash: 'safe-hash-p3',
  },
  {
    seq: 4, runId: pausedRunId, at: new Date(baseTime - 3_597_000).toISOString(),
    type: 'run.paused', payload: { reason: 'Awaiting owner approval.' }, prevHash: 'safe-prev-p4', hash: 'safe-hash-p4',
  },
];
const eventMap = {
  [selectedRunId]: events,
  [completedRunId]: alternateEvents,
  [pausedRunId]: pausedEvents,
};

const replayState = (runId: string) => ({
  runId,
  botId: 'bot-workbench',
  status: runId === pausedRunId ? 'paused' : 'completed',
  prompt: 'Inspect the local release branch and summarize the UI readiness.',
  transcript: [{ kind: 'text', step: 1, text: 'Review the local branch.' }],
  toolCalls: [{ callId: 'call-1', tool: 'read_file', argKeys: ['path'], step: 2, status: 'ok', outputPreview: 'File read.' }],
  fileChanges: [{ kind: 'modified', path: 'RunReplayView.tsx', tool: 'write_file', callId: 'call-2' }],
  compileErrors: [],
  errors: [],
  steps: 4,
  tokensUsed: 539,
  startedAt: new Date(baseTime).toISOString(),
  endedAt: new Date(baseTime + 5000).toISOString(),
  digest: 'a'.repeat(64),
});

const target = window as unknown as {
  openBot: Record<string, (...args: any[]) => Promise<any>>;
  __mountRunReplayView?: () => boolean;
  __runReplayBack?: boolean;
  __runReplayControl?: {
    deferPause: boolean;
    pendingPauseRunId: string | null;
    resolvePause: (() => void) | null;
    deferFork: boolean;
    pendingForkRunId: string | null;
    resolveFork: (() => void) | null;
    failVerification: boolean;
    failReplay: boolean;
  };
};
target.__runReplayBack = false;
const runReplayControl = {
  deferPause: false,
  pendingPauseRunId: null as string | null,
  resolvePause: null as (() => void) | null,
  deferFork: false,
  pendingForkRunId: null as string | null,
  resolveFork: null as (() => void) | null,
  failVerification: false,
  failReplay: false,
};
target.__runReplayControl = runReplayControl;
target.openBot = {
  'runlog:list': async () => runs,
  listRunLogs: async () => runs,
  'runlog:read': async (input: { runId: string; query?: { limit?: number; offset?: number; types?: string[] } }) => {
    const list = eventMap[input.runId as keyof typeof eventMap] ?? [];
    const filtered = input.query?.types?.length
      ? list.filter((event) => input.query?.types?.includes(event.type))
      : list;
    const offset = input.query?.offset ?? 0;
    const limit = input.query?.limit ?? 100;
    return { events: filtered.slice(offset, offset + limit), total: filtered.length, corruptLines: 0 };
  },
  'runlog:verify': async (input: { runId: string }) => {
    if (runReplayControl.failVerification) {
      throw new Error('verification rejected api_key=sk-live-run-replay-fixture-secret');
    }
    return {
      runId: input.runId, ok: true,
      eventCount: (eventMap[input.runId as keyof typeof eventMap] ?? []).length,
    };
  },
  'runlog:replay': async (input: { runId: string }) => {
    if (runReplayControl.failReplay) {
      throw new Error('replay rejected auth_token: fake-run-replay-token');
    }
    return replayState(input.runId);
  },
  'runlog:pause': async (input: { runId: string }) => {
    if (runReplayControl.deferPause) {
      runReplayControl.pendingPauseRunId = input.runId;
      return await new Promise<{ runId: string; changed: boolean; seq: number }>((resolve) => {
        runReplayControl.resolvePause = () => resolve({ runId: input.runId, changed: true, seq: 8 });
      });
    }
    return { runId: input.runId, changed: true, seq: 8 };
  },
  'runlog:resume': async (input: { runId: string }) => ({ runId: input.runId, changed: true, seq: 9 }),
  'runlog:fork': async (input: { runId: string; fromSeq?: number }) => {
    if (runReplayControl.deferFork) {
      runReplayControl.pendingForkRunId = input.runId;
      return await new Promise<{ parentRunId: string; childRunId: string; forkFromSeq: number; copiedEvents: number }>((resolve) => {
        runReplayControl.resolveFork = () => resolve({
          parentRunId: input.runId,
          childRunId: 'run-replay-fork-child',
          forkFromSeq: input.fromSeq ?? 7,
          copiedEvents: input.fromSeq ?? 7,
        });
      });
    }
    return {
      parentRunId: input.runId,
      childRunId: 'run-replay-fork-child',
      forkFromSeq: input.fromSeq ?? 7,
      copiedEvents: input.fromSeq ?? 7,
    };
  },
  'runlog:export': async (input: { runId: string }) => ({
    runId: input.runId, jsonl: JSON.stringify(events[0]) + '\n',
  }),
};

let root: Root | null = null;
target.__mountRunReplayView = () => {
  const host = document.getElementById('root');
  if (!host) return false;
  root = createRoot(host);
  root.render(<main data-testid="run-replay-route" aria-label="Run Replay route"><RunReplayView onBack={() => { target.__runReplayBack = true; }} /></main>);
  return true;
};
