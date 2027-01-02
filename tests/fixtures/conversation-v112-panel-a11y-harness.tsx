import { createRoot, type Root } from 'react-dom/client';
import ConversationV112Panel from '../../apps/desktop/src/renderer/components/ConversationV112Panel';

type Scenario = 'loading' | 'error' | 'empty' | 'populated';
type FixtureWindow = Window & {
  __mountConversationV112Scenario?: (scenario: Scenario) => boolean;
  __conversationV112RetryClicked?: boolean;
};

const populatedState = {
  conversationId: 'conversation-a11y-fixture',
  branchId: 'main',
  botId: 'fixture-bot',
  title: 'Accessibility fixture',
  status: 'active',
  lastSeq: 0,
  lastHash: '',
  messages: [],
  pendingToolCalls: [],
  pendingCodeAct: [],
  loadedSkills: [],
  codeActRuns: 0,
  codeActBlocked: 0,
  toolCallsCompleted: 0,
  eventCounts: {},
  branches: [],
};

let root: Root | null = null;

const fixtureWindow = window as FixtureWindow;
fixtureWindow.__conversationV112RetryClicked = false;
fixtureWindow.__mountConversationV112Scenario = (scenario) => {
  const element = document.getElementById('root');
  if (!element) return false;
  if (!root) root = createRoot(element);
  fixtureWindow.__conversationV112RetryClicked = false;

  root.render(
    <ConversationV112Panel
      state={scenario === 'populated' ? populatedState : null}
      events={[]}
      loading={scenario === 'loading'}
      loadError={scenario === 'error' ? 'Fixture load failed.' : null}
      onRefresh={() => {
        fixtureWindow.__conversationV112RetryClicked = true;
      }}
    />,
  );
  return true;
};
