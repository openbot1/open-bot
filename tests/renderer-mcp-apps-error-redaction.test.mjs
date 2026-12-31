import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const componentPath = new URL('../apps/desktop/src/renderer/components/McpAppsView.tsx', import.meta.url);
const componentSource = readFileSync(componentPath, 'utf8');
const helperPath = new URL('../apps/desktop/src/renderer/components/displayValueRedaction.ts', import.meta.url);
const wrapperPath = new URL('../apps/desktop/src/renderer/components/mcpAppsErrorRedaction.ts', import.meta.url);
const helperSource = readFileSync(helperPath, 'utf8');
const wrapperSource = readFileSync(wrapperPath, 'utf8');
const compile = (source) => ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const helperUrl = `data:text/javascript;base64,${Buffer.from(compile(helperSource)).toString('base64')}`;
const wrapperModule = compile(wrapperSource).replace(
  "from './displayValueRedaction'",
  `from '${helperUrl}'`,
);
const wrapperUrl = `data:text/javascript;base64,${Buffer.from(wrapperModule).toString('base64')}`;
const { redactDisplayValue, REDACTED_DISPLAY_VALUE } = await import(helperUrl);
const { safeMcpAppsErrorMessage } = await import(wrapperUrl);

test('all MCP Apps caught exception shapes flow through the tested safe wrapper', () => {
  assert.ok(componentSource.includes("import { safeMcpAppsErrorMessage } from './mcpAppsErrorRedaction';"));
  assert.equal((componentSource.match(/safeMcpAppsErrorMessage\(err\)/g) ?? []).length, 4);
  assert.doesNotMatch(componentSource, /\(err as Error\)\.message/);
  assert.equal(safeMcpAppsErrorMessage(new Error('ordinary failure')), 'ordinary failure');
  assert.equal(safeMcpAppsErrorMessage('ordinary string failure'), 'ordinary string failure');
  assert.equal(safeMcpAppsErrorMessage({ message: 'IPC ordinary failure' }), 'IPC ordinary failure');
  for (const shape of [null, undefined, {}, { message: 42 }, { message: '' }]) {
    assert.equal(safeMcpAppsErrorMessage(shape), REDACTED_DISPLAY_VALUE);
  }
});

test('MCP Apps operation failures are exposed as assertive, atomic announcements', () => {
  assert.match(
    componentSource,
    /<p className="error" role="alert" aria-live="assertive" aria-atomic="true" data-testid="mcp-apps-error">\{error\}<\/p>/,
  );
});

test('credential fixtures redact query parameters after ?, &, and # delimiters', () => {
  const fixtures = [
    'https://svc.test/path?api_key=INLINE_API_KEY',
    'https://svc.test/path?mode=ok&access_token=INLINE_ACCESS_TOKEN',
    'https://svc.test/path?mode=ok#session_id=INLINE_SESSION_ID',
    'https://svc.test/path?mode=ok&password=INLINE_PASSWORD',
    'provider error &api_key=INLINE_API_KEY',
    'provider error #access_token=INLINE_ACCESS_TOKEN',
    'https://svc.test/path?key=INLINE_QUERY_KEY',
    'https://svc.test/path?key =INLINE_QUERY_KEY',
    'https://svc.test/path?key= INLINE_QUERY_KEY',
    'https://svc.test/path?key = INLINE_QUERY_KEY',
    'https://svc.test/path?mode=ok&key=INLINE_QUERY_KEY',
    'provider error &key=INLINE_QUERY_KEY',
    'provider error api_key: INLINE_API_KEY',
    'provider error auth_token: INLINE_AUTH_TOKEN',
    'provider error auth-token: INLINE_AUTH_TOKEN',
    '{ "auth_token": "INLINE_JSON_AUTH_TOKEN" }',
    'provider error aws_secret_access_key: INLINE_AWS_SECRET',
    'provider error aws_access_key_id: INLINE_AWS_ACCESS_ID',
    'provider error aws_session_token: INLINE_AWS_SESSION',
    'provider error="api_key=INLINE_NESTED_API_KEY"',
    'provider error password: INLINE_PASSWORD',
    'provider error X-API-Key: INLINE_HEADER_KEY',
    'provider error Authorization: INLINE_AUTH_HEADER',
    '{ "api_key": "INLINE_JSON_API_KEY" }',
    "provider error 'api_key': 'INLINE SINGLE QUOTED KEY'",
    'provider error password="INLINE PASSWORD WITH SPACES"',
    "provider error 'password': 'INLINE PASSWORD WITH SPACES'",
  ];
  for (const fixture of fixtures) assert.equal(redactDisplayValue(fixture), REDACTED_DISPLAY_VALUE, fixture);
});

test('ordinary authentication and webhook setup messages remain readable', () => {
  const fixtures = [
    'Basic authentication failed',
    'Bearer token authentication failed',
    'https://svc.test/path?auth=',
    'https://svc.test/path?mode=ok&auth=#next',
    'POST /webhook/setup failed',
    'https://svc.test/webhook/setup',
    'auth: required',
    'provider error: auth required',
    'Basic authentication failed',
    'Bearer token authentication failed',
  ];
  for (const fixture of fixtures) assert.equal(redactDisplayValue(fixture), fixture, fixture);
});

test('credential fixtures redact bare assignments, provider tokens, webhook URLs and auth schemes', () => {
  const fixtures = [
    'provider failed auth=INLINE_AUTH_VALUE',
    'provider failed session=INLINE_SESSION_VALUE',
    'Google response ya29.INLINE_GOOGLE_ACCESS_TOKEN',
    'callback https://discord.com/api/webhooks/123456/INLINE_WEBHOOK_TOKEN',
    'callback https://hooks.slack.com/services/T000/B000/INLINE_WEBHOOK_TOKEN',
    'request failed Bearer: INLINE_BEARER_TOKEN',
    'request failed Basic: SU5MSU5FX0JBU0lDX1BBU1M=',
    'request failed Bearer INLINE_BEARER_TOKEN',
    'request failed Basic SU5MSU5FX0JBU0lDX1BBU1M=',
    'request failed Bearer abc123',
    'request failed Basic c2hvcnQ=',
    'request failed Bearer=abc123',
    'request failed Basic=YWJjZA==',
  ];
  for (const fixture of fixtures) assert.equal(redactDisplayValue(fixture), REDACTED_DISPLAY_VALUE, fixture);
});

test('ordinary errors stay readable and object redaction remains non-mutating', () => {
  const ordinary = 'MCP server is unavailable.';
  assert.equal(redactDisplayValue(ordinary), ordinary);
  const original = { label: 'Local app', session: 'INLINE_SESSION_VALUE' };
  const safe = redactDisplayValue(original);
  assert.equal(safe.label, 'Local app');
  assert.equal(safe.session, REDACTED_DISPLAY_VALUE);
  assert.equal(original.session, 'INLINE_SESSION_VALUE');
});

test('redaction remains display-only and does not change sandbox or execution boundaries', () => {
  assert.ok(componentSource.includes('sandbox={MCP_APP_SANDBOX}'));
  assert.ok(componentSource.includes('srcDoc={buildRendererAppSrcdoc(selected.title, selected.html)}'));
  assert.ok(componentSource.includes('window.openBot.openMcpApp({'));
  assert.ok(componentSource.includes('window.openBot.closeMcpApp(id)'));
  assert.doesNotMatch(componentSource, /redactDisplayValue\(/);
});
