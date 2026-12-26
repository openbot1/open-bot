import { createRoot, type Root } from 'react-dom/client';
import '../../apps/desktop/src/renderer/styles.css';
import AgentTeamsV3View from '../../apps/desktop/src/renderer/components/AgentTeamsV3View';
import type { TeamV3Dashboard } from '@open-bot/core';

const stamp = Date.parse('2026-12-23T09:00:00.000Z');
const primitives = [
  'team-create', 'task-spawn', 'send-message', 'task-lifecycle',
  'file-lock', 'dependency-wave', 'lead-control',
];
const first: TeamV3Dashboard = {
  teamId: 'team-v3-release',
  teamName: 'Release readiness',
  status: 'active',
  goal: 'Review the desktop release, validate platform packaging, and return a concise evidence-backed handoff.',
  leadMode: 'delegate',
  leadName: 'Orchestrator',
  leadWorkerId: 'worker-lead',
  primitives,
  currentWaveIndex: 1,
  waves: [
    { index: 0, status: 'done', closedCount: 3, taskIds: ['task-a', 'task-b', 'task-c'], claimable: true },
    { index: 1, status: 'active', closedCount: 1, taskIds: ['task-d', 'task-e'], claimable: true },
    { index: 2, status: 'pending', closedCount: 0, taskIds: ['task-f'], claimable: false, blockedBy: 'Wave 2 chưa xong.' },
  ],
  leadBoard: [
    { id: 'lead-1', name: 'Orchestrator', role: 'lead', status: 'working', specialty: 'coordination', currentTaskId: 'task-d', currentTaskTitle: 'Coordinate the final review', currentWave: 1, tasksDone: 2, tasksFailed: 0, unreadMessages: 2, openChallenges: 0, paneRow: 0, paneCol: 0 },
    { id: 'worker-1', name: 'Build verifier', role: 'teammate', status: 'working', specialty: 'packaging', currentTaskId: 'task-e', currentTaskTitle: 'Validate packaged Electron startup', currentWave: 1, tasksDone: 1, tasksFailed: 0, unreadMessages: 0, openChallenges: 1, paneRow: 0, paneCol: 1 },
    { id: 'worker-2', name: 'Accessibility reviewer', role: 'teammate', status: 'idle', specialty: 'accessibility', currentTaskId: undefined, currentTaskTitle: undefined, currentWave: undefined, tasksDone: 0, tasksFailed: 0, unreadMessages: 1, openChallenges: 0, paneRow: 1, paneCol: 0 },
  ],
  paneGrid: { rows: 2, cols: 2 },
  panes: [
    { teammateId: 'lead-1', name: 'Orchestrator', role: 'lead', status: 'working', row: 0, col: 0, currentTaskTitle: 'Coordinate the final review', logLines: [{ at: stamp, line: 'Reviewing exact-head CI and open gates.' }, { at: stamp + 60_000, line: 'Debug output: Authorization: Bearer pane-secret-fixture-2026 ghp_abcdefghijklmnopqrstuvwxyz123456' }], focused: true, updatedAt: stamp + 60_000 },
    { teammateId: 'worker-1', name: 'Build verifier', role: 'teammate', status: 'working', row: 0, col: 1, currentTaskTitle: 'Validate packaged Electron startup', logLines: [{ at: stamp, line: 'Linux package launch: passed.' }, { at: stamp + 60_000, line: 'Windows package launch: passed.' }], focused: false, updatedAt: stamp + 60_000 },
    { teammateId: 'worker-2', name: 'Accessibility reviewer', role: 'teammate', status: 'idle', row: 1, col: 0, currentTaskTitle: undefined, logLines: [], focused: false, updatedAt: stamp },
  ],
  cost: {
    teammates: 3, tasks: 6, messages: 3, forks: 0,
    byTeammate: 24_000, byTask: 24_000, byMessage: 900, byFork: 0,
    estimatedTokens: 52_900, budget: 200_000, usageRatio: 0.2645, 
    level: 'ok', warnings: [],
    baseTokens: 4_000, multiplier: 4, 
    perTeammateBreakdown: [
      { teammates: 1, estimatedTokens: 8_000 },
      { teammates: 2, estimatedTokens: 16_000 },
      { teammates: 3, estimatedTokens: 24_000 },
    ],
  },
  sizeWarnings: ['One teammate is still collecting platform diagnostics.'],
  challenges: [
    { id: 'challenge-1', teamId: 'team-v3-release', taskId: 'task-e', taskTitle: 'Native acceptance', challengerId: 'worker-1', challengerName: 'Build verifier', targetId: 'lead-1', targetName: 'Orchestrator', conclusion: 'Automated AX evidence is ready.', body: 'Please confirm whether spoken screen-reader acceptance is available for this release.', status: 'open', createdAt: stamp, updatedAt: stamp },
  ],
  challengeSummary: '1 open',
  conversation: [
    { at: stamp, kind: 'message', fromName: 'Orchestrator', fromId: 'lead-1', body: 'The release review is underway.' },
    { at: stamp + 120_000, kind: 'lifecycle', fromName: 'Build verifier', fromId: 'worker-1', taskId: 'task-e', body: 'Linux and Windows package startup checks are green.' },
    { at: stamp + 240_000, kind: 'challenge', fromName: 'Accessibility reviewer', fromId: 'worker-2', taskId: 'task-e', body: 'Automated AX evidence is ready; human spoken acceptance remains required.' },
  ],
  backgroundSessions: [
    { sessionId: 'session-local-001', teamId: 'team-v3-release', teamName: 'Release readiness', leadName: 'Orchestrator', status: 'active', leadMode: 'delegate', teammateCount: 3, workingCount: 2, currentWave: 1, totalWaves: 3, tasksDone: 3, tasksTotal: 6, createdAt: stamp, updatedAt: stamp + 240_000 },
  ],
  fileHolds: [],
  lifecycleCounts: { open: 2, inProgress: 2, closed: 2 },
  updatedAt: stamp + 240_000,
};
const second: TeamV3Dashboard = {
  ...first,
  teamId: 'team-v3-docs',
  teamName: 'Documentation review',
  status: 'paused',
  goal: 'Check that the operator documentation accurately describes the current local-first workflows.',
  leadMode: 'implement',
  leadName: 'Docs lead',
  leadWorkerId: undefined,
  currentWaveIndex: 0,
  cost: {
    teammates: 1, tasks: 1, messages: 0, forks: 0,
    byTeammate: 8_000, byTask: 4_000, byMessage: 0, byFork: 0,
    estimatedTokens: 16_000, budget: 200_000, usageRatio: 0.08, 
    level: 'ok', warnings: [], baseTokens: 4_000, multiplier: 2,
    perTeammateBreakdown: [{ teammates: 1, estimatedTokens: 8_000 }],
  },
  sizeWarnings: [],
  leadBoard: [
    { id: 'docs-lead', name: 'Docs lead', role: 'lead', status: 'idle', specialty: 'documentation', currentTaskId: undefined, currentTaskTitle: 'Verify release notes', currentWave: 0, tasksDone: 0, tasksFailed: 0, unreadMessages: 0, openChallenges: 0, paneRow: 0, paneCol: 0 },
  ],
  waves: [{ index: 0, status: 'pending', closedCount: 0, taskIds: ['docs-a'], claimable: true }],
  paneGrid: { rows: 1, cols: 1 },
  panes: [{ teammateId: 'docs-lead', name: 'Docs lead', role: 'lead', status: 'idle', row: 0, col: 0, currentTaskTitle: 'Verify release notes', logLines: [{ at: stamp, line: 'Documentation snapshot loaded.' }], focused: true, updatedAt: stamp }],
  challenges: [],
  challengeSummary: '0 open',
  conversation: [],
  backgroundSessions: [],
  fileHolds: [],
  lifecycleCounts: { open: 1, inProgress: 0, closed: 0 },
  updatedAt: stamp,
};
const target = window as unknown as {
  openBot: Record<string, unknown>;
  __mountAgentTeamsV3?: () => boolean;
  __agentTeamsV3ShowEmptyWaves?: () => void;
  __agentTeamsV3RestoreDashboard?: () => void;
  __agentTeamsV3Back?: boolean;
};
target.openBot = {
  'agent-teams-v3:dashboard': async () => [first, second] as TeamV3Dashboard[],
};
target.__agentTeamsV3Back = false;
target.__agentTeamsV3ShowEmptyWaves = () => {
  const emptyWaveDashboard: TeamV3Dashboard = {
    ...first,
    teamId: 'team-v3-empty-waves',
    teamName: 'Empty wave state',
    currentWaveIndex: 0,
    waves: [],
    challenges: first.challenges.map((challenge) => ({
      ...challenge,
      teamId: 'team-v3-empty-waves',
    })),
    leadBoard: first.leadBoard.map((member) => ({ ...member, currentWave: 0 })),
    backgroundSessions: first.backgroundSessions.map((session) => ({
      ...session,
      teamId: 'team-v3-empty-waves',
      teamName: 'Empty wave state',
      currentWave: 0,
      totalWaves: 0,
    })),
  };
  target.openBot['agent-teams-v3:dashboard'] = async () => [emptyWaveDashboard] as TeamV3Dashboard[];
};
target.__agentTeamsV3RestoreDashboard = () => {
  target.openBot['agent-teams-v3:dashboard'] = async () => [first, second] as TeamV3Dashboard[];
};
let root: Root | null = null;
target.__mountAgentTeamsV3 = () => {
  const host = document.getElementById('root');
  if (!host) return false;
  root = createRoot(host);
  root.render(<AgentTeamsV3View onBack={() => { target.__agentTeamsV3Back = true; }} />);
  return true;
};