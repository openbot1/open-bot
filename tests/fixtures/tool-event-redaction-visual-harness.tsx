/**
 * Minimal real-renderer fixture for AG-UI ActivityFeed display redaction.
 * Synthetic credential-shaped values verify display-only masking while the
 * local answer callback proves option/default values remain unchanged.
 */
import { createRoot, type Root } from 'react-dom/client';
import ActivityFeed from '../../apps/desktop/src/renderer/components/agui/ActivityFeed';
import type { AgUiFeedItem } from '../../apps/desktop/src/renderer/components/agui/aguiFeed';

let root: Root | null = null;

const stamp = '2026-12-29T00:00:00.000Z';
const ITEMS: AgUiFeedItem[] = [
  {
    id: 'activity-credentials',
    kind: 'activity',
    runId: 'redaction-demo-run',
    startedAt: stamp,
    updatedAt: stamp,
    title: 'Deployment request context',
    detail: 'Authorization: Bearer BEARER_RENDERER_LEAK_SECRET',
    activityKind: 'note',
  },
  {
    id: 'text-credentials',
    kind: 'text',
    runId: 'redaction-demo-run',
    startedAt: stamp,
    updatedAt: stamp,
    title: 'Assistant message',
    detail: 'clientSecret=CLIENT_SECRET_RENDERER_LEAK',
    text: 'Ordinary prose remains visible in this separate assistant response.',
  },
  {
    id: 'tool-credentials',
    kind: 'tool',
    runId: 'redaction-demo-run',
    startedAt: stamp,
    updatedAt: stamp,
    title: 'Tool result preview',
    toolName: 'http_get',
    toolStatus: 'ok',
    argKeys: ['api_key=ARG_KEY_RENDERER_LEAK_SECRET', 'region'],
    detail: 'Response status 200',
    outputPreview: 'sessionId=SESSION_ID_RENDERER_LEAK',
  },
  {
    id: 'state-credentials',
    kind: 'state',
    runId: 'redaction-demo-run',
    startedAt: stamp,
    updatedAt: stamp,
    title: 'Shared state snapshot',
    state: {
      sessionId: 'STATE_SESSION_RENDERER_LEAK',
      config: { secretKey: 'STATE_SECRET_KEY_RENDERER_LEAK', region: 'eu-west' },
    },
  },
  {
    id: 'genui-options-credentials',
    kind: 'genui',
    runId: 'redaction-demo-run',
    startedAt: stamp,
    updatedAt: stamp,
    title: 'Deploy choice clientSecret=GENUI_TITLE_SECRET',
    component: {
      componentId: 'redaction-options',
      kind: 'options',
      title: 'Choose deployment region clientSecret=GENUI_TITLE_SECRET',
      description: 'Select a target; accessToken=GENUI_DESCRIPTION_SECRET',
      props: {
        options: [
          {
            value: 'GENUI_INTERNAL_OPTION_VALUE_123456',
            label: 'Production',
            hint: 'clientSecret=GENUI_OPTION_HINT_SECRET',
          },
          { value: 'staging', label: 'Staging' },
        ],
      },
    },
  },
  {
    id: 'genui-form-credentials',
    kind: 'genui',
    runId: 'redaction-demo-run',
    startedAt: stamp,
    updatedAt: stamp,
    title: 'Service credentials',
    component: {
      componentId: 'redaction-form',
      kind: 'form',
      title: 'Service credentials',
      description: 'Enter the token required for this step.',
      props: {
        submitLabel: 'Submit password=GENUI_SUBMIT_LABEL_SECRET',
        fields: [
          {
            name: 'api_token',
            label: 'Access token',
            type: 'text',
            placeholder: 'api_key=GENUI_PLACEHOLDER_SECRET',
            defaultValue: 'GENUI_FORM_DEFAULT_SECRET_123456',
            required: true,
          },
          {
            name: 'api_key',
            label: 'API key choice',
            type: 'select',
            options: [
              'GENUI_SELECT_OPTION_SECRET_123456',
              'GENUI_SELECT_OPTION_SECRET_654321',
            ],
            defaultValue: 'GENUI_SELECT_OPTION_SECRET_123456',
            required: true,
          },
        ],
      },
    },
  },
  {
    id: 'genui-table-credentials',
    kind: 'genui',
    runId: 'redaction-demo-run',
    startedAt: stamp,
    updatedAt: stamp,
    title: 'Credential table',
    component: {
      componentId: 'redaction-table',
      kind: 'table',
      title: 'Credential table',
      props: {
        columns: [
          { key: 'api_key', label: 'API key' },
          { key: 'region', label: 'Region' },
        ],
        rows: [{ api_key: 'GENUI_TABLE_SECRET_VALUE_123456', region: 'eu-west' }],
      },
    },
  },
  {
    id: 'genui-response-credentials',
    kind: 'genui',
    runId: 'redaction-demo-run',
    startedAt: stamp,
    updatedAt: stamp,
    title: 'Completed response',
    component: {
      componentId: 'redaction-response',
      kind: 'message',
      title: 'Completed response',
      props: { body: 'Export complete' },
      answered: true,
      response: {
        apiToken: 'GENUI_RESPONSE_SECRET_123456',
        status: 'complete',
      },
    },
  },
];

function recordGenUiAnswer(
  componentId: string,
  response: Record<string, unknown>,
  action: string,
): void {
  (window as unknown as Record<string, unknown>).__lastGenUiAnswer = {
    componentId,
    response,
    action,
  };
}

function mountActivityFeedRedactionHarness(): boolean {
  const element = document.getElementById('root');
  if (!element) return false;
  if (root) {
    root.unmount();
    root = null;
  }
  root = createRoot(element);
  root.render(
    <main className="panel activity-redaction-evidence" style={{ maxWidth: 980, margin: '0 auto' }}>
      <h1>Activity feed — safe display preview</h1>
      <p className="hint">Credential-like values are masked before they enter the visible renderer.</p>
      <ActivityFeed items={ITEMS} botId="redaction-demo-bot" onAnswerComponent={recordGenUiAnswer} />
    </main>,
  );
  return true;
}

(window as unknown as Record<string, unknown>).__mountActivityFeedRedactionHarness = mountActivityFeedRedactionHarness;
