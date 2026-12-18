import { createRoot, type Root } from 'react-dom/client';
import ChatView, { type ChatMessageWithVision, type ToolEvent } from '../../apps/desktop/src/renderer/components/ChatView';
import type { BotConfigLike } from '../../apps/desktop/src/renderer/types';

let root: Root | null = null;
const BOT: BotConfigLike = {
  id: 'acceptance-bot', name: 'Release Reviewer', providerId: 'ollama', model: 'llama3',
  systemPrompt: '', workspaceDir: '/workspace/open-bot', autoApprove: false,
};
const fence = String.fromCharCode(96).repeat(3);
const MESSAGES: ChatMessageWithVision[] = [
  { id: 'acceptance-user', role: 'user', text: 'Please review **src/main.ts**. Keep my Markdown markers literal.', createdAt: 1_797_400_000_000 },
  {
    id: 'acceptance-assistant', role: 'assistant', createdAt: 1_797_400_005_000,
    text: [
      '## Release review summary', '',
      'This synthetic transcript demonstrates **structured Markdown** and *review context* in a populated conversation.', '',
      '### Acceptance checks', '',
      '- Keep browser automation fail-closed until native egress is verified.',
      '- Preserve the exact reviewed commit and its CI evidence.',
      '- Make tool activity inspectable without exposing credentials.', '',
      '| Surface | Expected behavior |', '| --- | --- |',
      '| Transcript | Readable, centered response column |',
      '| Code | Copyable fenced block with language label |',
      '| Tool activity | Collapsible, redacted arguments and result |', '',
      fence + 'ts',
      'export function canRelease(nativeEgressVerified: boolean, independentApproval: boolean) {',
      '  return nativeEgressVerified && independentApproval;', '}',
      fence, '',
      'See [the synthetic release checklist](https://example.invalid/release-checklist).',
    ].join('\n'),
  },
];
const TOOL_EVENTS: ToolEvent[] = [
  {
    id: 'acceptance-tool-complete',
    call: { id: 'synthetic-read-call', name: 'read_file', args: { path: 'src/main.ts', api_key: 'OPEN_BOT_SYNTHETIC_ONLY_CANARY' } },
    result: { callId: 'synthetic-read-call', ok: true, output: { summary: 'Two relevant sections inspected.', access_token: 'OPEN_BOT_SYNTHETIC_RESULT_CANARY' } },
    done: true,
  },
  {
    id: 'acceptance-tool-running',
    call: { id: 'synthetic-search-call', name: 'search_files', args: { query: 'browser process egress boundary' } },
    done: false,
  },
];
function mountPopulatedChat(): boolean {
  const noopUnsub = () => () => undefined;
  (window as unknown as { openBot: unknown }).openBot = {
    voiceAvailable: () => Promise.resolve({ available: false }),
    onVoiceTranscript: noopUnsub, onVoiceAudio: noopUnsub, onVoiceError: noopUnsub,
    onVoiceToolCall: noopUnsub, voiceDisconnect: () => Promise.resolve({ ok: true }),
    getTtsStatus: () => Promise.resolve({ available: false, engineId: null, engines: [] }),
    listTtsVoices: () => Promise.resolve([]),
    speakText: () => Promise.resolve({ spoken: false, engineId: null, reason: 'no-engine-available' }),
    stopTts: () => Promise.resolve({ stopped: false, engineId: null }),
  };
  Object.defineProperty(window, 'speechSynthesis', {
    configurable: true,
    value: { speaking: false, pending: false, getVoices: () => [], addEventListener: () => undefined,
      removeEventListener: () => undefined, onvoiceschanged: null, speak: () => undefined, cancel: () => undefined },
  });
  const element = document.getElementById('root');
  if (!element) return false;
  if (root) { root.unmount(); root = null; }
  root = createRoot(element);
  root.render(<ChatView bot={BOT} conversationKey="synthetic-release-thread" threadId="synthetic-release-thread"
    messages={MESSAGES} status="tool" toolEvents={TOOL_EVENTS} onSend={() => undefined} onStop={() => undefined} />);
  return true;
}
(window as unknown as { __mountPopulatedChat: () => boolean }).__mountPopulatedChat = mountPopulatedChat;
