/**
 * Real-renderer fixture for ApprovalCard accessibility and JSON disclosure.
 * Two requests render concurrently; decisions are recorded locally only.
 */
import { createRoot, type Root } from 'react-dom/client';
import ApprovalCard from '../../apps/desktop/src/renderer/components/ApprovalCard';
import type { ApprovalRequest } from '../../apps/desktop/src/renderer/types';

let root: Root | null = null;

function mountApprovalCardEvidence(): boolean {
  const element = document.getElementById('root');
  if (!element) return false;
  (window as unknown as Record<string, unknown>).__approvalResponses = [];
  if (root) {
    root.unmount();
    root = null;
  }
  const recordResponse = (...args: unknown[]) => {
    const target = window as unknown as Record<string, unknown>;
    const calls = target.__approvalResponses as unknown[][];
    calls.push(args);
  };
  root = createRoot(element);
  root.render(
    <main className="panel approval-evidence">
      <h1>Review pending actions</h1>
      <p className="hint">Inspect the request context and arguments before choosing an action.</p>
      <ApprovalCard
        approval={{
          botId: 'research-bot',
          callId: 'approval-evidence-a',
          call: { id: 'call-a', name: 'read_file', args: { path: '/workspace/report.txt' } },
          reason: 'The agent needs to inspect the requested report.',
          risk: {
            level: 'high',
            score: 87,
            reasons: ['Reads a local document'],
            matchedRuleIds: ['rule-a'],
            denied: false,
            toolName: 'read_file',
            assessedAtMs: 1000,
          },
          argsSummary: '{ "path": "/workspace/report.txt" }',
        } as unknown as ApprovalRequest}
        botName="Research Bot"
        onRespond={recordResponse}
      />
      <ApprovalCard
        approval={{
          botId: 'planning-bot',
          callId: 'approval-evidence-b',
          call: { id: 'call-b', name: 'write_file', args: { path: '/workspace/plan.md', content: 'draft' } },
          argsSummary: '{ "path": "/workspace/plan.md", "content": "draft" }',
        } as unknown as ApprovalRequest}
        botName="Planning Bot"
        onRespond={recordResponse}
      />
    </main>,
  );
  return true;
}

(window as unknown as Record<string, unknown>).__mountApprovalCardEvidence = mountApprovalCardEvidence;
