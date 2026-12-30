/**
 * Real-renderer fixture for AskUserCard's per-instance accessible context.
 * Requests are synthetic and the response callback stays local to the page.
 */
import { createRoot, type Root } from 'react-dom/client';
import AskUserCard from '../../apps/desktop/src/renderer/components/AskUserCard';
import type { AskUserRequest } from '../../apps/desktop/src/renderer/types';

let root: Root | null = null;

function mountAskUserEvidence(): boolean {
  const element = document.getElementById('root');
  if (!element) return false;
  (window as unknown as Record<string, unknown>).__askUserResponses = [];
  if (root) {
    root.unmount();
    root = null;
  }
  const recordResponse = (requestId: string, answer: string) => {
    const target = window as unknown as Record<string, unknown>;
    const calls = target.__askUserResponses as Array<{ requestId: string; answer: string }>;
    calls.push({ requestId, answer });
  };
  root = createRoot(element);
  root.render(
    <main className="panel ask-user-evidence">
      <h1>Questions from your assistant</h1>
      <p className="hint">Review the question and context before responding.</p>
      <AskUserCard
        request={{
          botId: 'research-bot',
          requestId: 'ask-evidence-a',
          question: 'Which deployment region should the staging environment use?',
          options: ['US East', 'EU West'],
        } as AskUserRequest}
        onRespond={recordResponse}
      />
      <AskUserCard
        request={{
          botId: 'planning-bot',
          requestId: 'ask-evidence-b',
          question: 'How long should the exported audit report be retained?',
        } as AskUserRequest}
        onRespond={recordResponse}
      />
    </main>,
  );
  return true;
}

(window as unknown as Record<string, unknown>).__mountAskUserEvidence = mountAskUserEvidence;
