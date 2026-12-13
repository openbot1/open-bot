import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const helperSource = readFileSync(
  new URL('../apps/desktop/src/renderer/components/connectedAppErrorRedaction.ts', import.meta.url),
  'utf8',
);
const compiledHelper = ts.transpileModule(helperSource, {
  compilerOptions: {
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;
const helperUrl = `data:text/javascript;base64,${Buffer.from(compiledHelper).toString('base64')}`;
const { redactConnectedAppError } = await import(helperUrl);

const root = new URL('../apps/desktop/src/renderer/components/', import.meta.url);
const read = (name) => readFileSync(new URL(name, root), 'utf8');

test('Connected Apps display redactor removes common credential, URL user-info, private-key and host-path material', () => {
  const cases = [
    ['provider said Authorization: Bearer abcdef123456', 'abcdef123456'],
    ['Composio rejected api_key=cmp_abcdefghijklmnop', 'cmp_abcdefghijklmnop'],
    ['request failed for https://alice:very-secret@example.com/v1', 'alice:very-secret'],
    ['provider returned -----BEGIN PRIVATE KEY-----secret-----END PRIVATE KEY-----', 'secret-----END'],
    ['workspace error at /home/alice/open-bot/private/config.json', '/home/alice/open-bot/private/config.json'],
    ['filesystem error at C:\\Users\\alice\\AppData\\secret.json', 'C:\\Users\\alice\\AppData\\secret.json'],
    ['token=sk_test_12345678901234567890', 'sk_test_12345678901234567890'],
    ['OpenAI request: sk-proj_ABCDEFGHIJKLMNOP', 'sk-proj_ABCDEFGHIJKLMNOP'],
    ['Slack request: xoxb-1234567890-abcdef', 'xoxb-1234567890-abcdef'],
    ['GitLab request: glpat-abcdefghijklmnopqrst', 'glpat-abcdefghijklmnopqrst'],
    ['AWS request: AKIAABCDEFGHIJKLMNOP', 'AKIAABCDEFGHIJKLMNOP'],
  ];
  for (const [message, secret] of cases) {
    const displayed = redactConnectedAppError(message);
    assert.ok(!displayed.includes(secret), 'display must not contain: ' + secret);
    assert.ok(displayed.includes('<redacted>') || displayed.includes('[private key redacted]') || displayed.includes('[local path redacted]'));
  }
  assert.equal(redactConnectedAppError('Composio request failed: rate limit'), 'Composio request failed: rate limit');
  assert.equal(redactConnectedAppError(null), 'Operation failed.');
});

test('all Connected Apps and Composio error text crosses the display redaction boundary', () => {
  const view = read('ConnectedAppsView.tsx');
  const apps = read('ComposioAppsSection.tsx');
  const polling = read('ComposioPollingSection.tsx');

  for (const expression of [
    'redactConnectedAppError(appsError)',
    'redactConnectedAppError(a.authStatusDetail)',
    'redactConnectedAppError(appTokenError)',
    'redactConnectedAppError(connectorMessage)',
    'redactConnectedAppError(composioError)',
  ]) assert.ok(view.includes(expression), 'ConnectedAppsView must sanitize ' + expression);

  assert.ok(apps.includes('redactConnectedAppError(props.error)'));
  assert.ok(apps.includes('redactConnectedAppError(props.connectionError)'));
  assert.ok(polling.includes('redactConnectedAppError(props.error)'));
  assert.ok(polling.includes('redactConnectedAppError(status.lastError)'));
  assert.match(polling, /className="composio-poll-last-error"[\s\S]*?role="alert"[\s\S]*?data-testid=\{`composio-poll-error-\$\{status\.name\}`\}/);
  assert.ok(polling.includes("t('settings.composioPoll.failures'"), 'failure count remains visible alongside the alert');
});

test('redaction is display-only and does not rewrite Connected Apps hook or IPC values', () => {
  const hook = read('settings/useConnectedApps.ts');
  assert.match(hook, /setComposioPollError\(e instanceof Error \? e\.message/);
  assert.match(hook, /setComposioError\(e instanceof Error \? e\.message/);
  assert.match(hook, /callOpenBot<\{ ok: boolean; providerId: string; displayName\?: string; error\?: string \}>/);
  assert.ok(!hook.includes('redactConnectedAppError'), 'do not mutate provider/IPC values used by the hook');
});
