import { createRoot, type Root } from 'react-dom/client';
import ChatView, { type ToolEvent } from '../../apps/desktop/src/renderer/components/ChatView';
import { setLocale } from '../../apps/desktop/src/renderer/i18n';
import type { BotConfigLike, ChatMessageView } from '../../apps/desktop/src/renderer/types';

const BOT: BotConfigLike = {
  id: 'acceptance-bot',
  name: 'Release Assistant',
  providerId: 'anthropic',
  model: 'claude-sonnet',
  systemPrompt: '',
  workspaceDir: '/tmp/open-bot-acceptance',
  autoApprove: false,
  color: 'violet',
};

const CREATED_AT = Date.UTC(2026, 11, 18, 2, 20, 0);

const MESSAGES: ChatMessageView[] = [
  {
    id: 'acceptance-user-1',
    role: 'user',
    text: 'Review the authentication middleware and report the highest-risk issue.',
    createdAt: CREATED_AT,
  },
  {
    id: 'acceptance-assistant-1',
    role: 'assistant',
    text: [
      '## Review summary',
      '',
      'The middleware validates the session before forwarding the request. One authorization edge case needs attention:',
      '| Check | Expected behavior |',
      '| --- | --- |',
      '| Tenant claim | Required before authorization |',
      '| Role check | Applied to the tenant-scoped identity |',
      '',
      '- **Finding:** the role check is skipped when the optional tenant claim is absent.',
      '- **Impact:** a tenant-scoped user could reach a route that expects an explicit tenant context.',
      '- **Suggested fix:** reject the request when the tenant claim is missing, then apply the role check.',
      '',
      '```ts',
      'if (!claims.tenantId) throw new UnauthorizedError();',
      'assertRole(claims.role, requiredRole);',
      '```',
    ].join('\n'),
    createdAt: CREATED_AT + 12_000,
    usage: { inputTokens: 1240, outputTokens: 186, costUsd: 0.0021, calls: 1 },
  },
];

const TOOL_EVENTS: ToolEvent[] = [
  {
    id: 'acceptance-tool-complete',
    call: {
      id: 'call-read-auth',
      name: 'read_file',
      args: {
        path: 'src/auth/middleware.ts',
        headers: { Authorization: 'Bearer INLINE_TOOL_REDACTION_SECRET' },
      },
    },
    done: true,
    result: {
      ok: true,
      summary: 'Read 84 lines from the authentication middleware.',
      apiKey: 'sk-inline-tool-result-secret',
    },
  },
  {
    id: 'acceptance-tool-running',
    call: {
      id: 'call-test-auth',
      name: 'run_tests',
      args: { command: 'npm test -- auth', cwd: '/workspace/open-bot' },
    },
    done: false,
  },
];

let root: Root | null = null;

function installMockApi(): void {
  // ChatView treats missing optional IPC methods as unavailable. No live
  // model, provider, microphone, filesystem or host account is contacted.
  (window as unknown as { openBot: unknown }).openBot = {};
}

function mountPopulatedChat(): boolean {
  setLocale('vi');
  const element = document.getElementById('root');
  if (!element) return false;

  installMockApi();
  root?.unmount();
  root = createRoot(element);
  root.render(
    <ChatView
      bot={BOT}
      conversationKey="acceptance-thread"
      threadId="acceptance-thread"
      messages={MESSAGES}
      status="idle"
      toolEvents={TOOL_EVENTS}
      onSend={() => undefined}
      onStop={() => undefined}
      onVoiceError={() => undefined}
      sourceLabel="Local test fixture"
      onSwitchModel={() => undefined}
    />,
  );
  return true;
}

const testWindow = window as unknown as {
  __mountPopulatedChat: () => boolean;
  __setPopulatedChatLocale: (code: string) => string;
};
testWindow.__mountPopulatedChat = mountPopulatedChat;
testWindow.__setPopulatedChatLocale = setLocale;
