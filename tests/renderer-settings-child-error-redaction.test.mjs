import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const componentPaths = [
  '../apps/desktop/src/renderer/components/MediaKeysSection.tsx',
  '../apps/desktop/src/renderer/components/RiskSettingsSection.tsx',
  '../apps/desktop/src/renderer/components/ProfileSection.tsx',
  '../apps/desktop/src/renderer/components/HookCommandSection.tsx',
  '../apps/desktop/src/renderer/components/SettingsSecurityTab.tsx',
  '../apps/desktop/src/renderer/components/MemoryV10View.tsx',
  '../apps/desktop/src/renderer/components/EvalFleetDashboardView.tsx',
];
const sources = componentPaths.map((path) => readFileSync(new URL(path, import.meta.url), 'utf8'));
const helperSource = readFileSync(
  new URL('../apps/desktop/src/renderer/components/settingsChildErrorRedaction.ts', import.meta.url),
  'utf8',
);
const helperBundle = await build({
  entryPoints: [fileURLToPath(new URL('../apps/desktop/src/renderer/components/settingsChildErrorRedaction.ts', import.meta.url))],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  write: false,
});
const helperUrl = `data:text/javascript;base64,${Buffer.from(helperBundle.outputFiles[0].contents).toString('base64')}`;
const { redactErrorMessage, redactDisplayValue, REDACTED_DISPLAY_VALUE } = await import(helperUrl);

test('Media keys, risk settings and profile exception messages use display redaction', () => {
  assert.equal((sources[0].match(/redactErrorMessage\(e, t\('settings\.mediaKeys\.saveError'\)\)/g) ?? []).length, 2);
  assert.equal((sources[1].match(/redactErrorMessage\(err, t\('settings\.risk\.loadError'\)\)/g) ?? []).length, 4);
  assert.ok(sources[2].includes("redactErrorMessage(e, t('profile.loadError'))"));
  assert.ok(sources[2].includes("redactErrorMessage(e, t('profile.saveError'))"));
  assert.ok(sources[2].includes('className="profile-live-region"'));
  assert.ok(sources[2].includes('role="alert"'));
  assert.ok(sources[2].includes('aria-live="assertive"'));
  assert.ok(sources[2].includes('data-testid="profile-error-live"'));
  assert.ok(sources[2].includes('{error}'));
  assert.ok(sources[2].includes('role="status"'));
  assert.ok(sources[2].includes('aria-live="polite"'));
  assert.ok(sources[2].includes('data-testid="profile-saved-live"'));
  assert.ok(sources[2].includes("{saved ? t('profile.saved') : ''}"));
  assert.doesNotMatch(sources[2], /\{error && <p[^>]*role="alert"/);
  assert.doesNotMatch(sources[2], /\{saved && <p[^>]*role="status"/);
  for (const source of sources) {
    assert.ok(source.includes("from './settingsChildErrorRedaction'"));
    assert.doesNotMatch(source, /e instanceof Error \? e\.message/);
    assert.doesNotMatch(source, /return err instanceof Error \? err\.message/);
  }
});

test('Memory V10 and Eval Fleet IPC exception messages are redacted before entering UI error state', () => {
  const memory = sources[5];
  const evalFleet = sources[6];

  assert.ok(memory.includes("import { redactErrorMessage } from './settingsChildErrorRedaction';"));
  assert.equal(
    memory.split("setError(redactErrorMessage(err, t('common.error', { message: t('memoryV10.statsTitle') })));").length - 1,
    5,
  );
  assert.doesNotMatch(memory, /setError\(\(err as Error\)\.message\)/);

  assert.ok(evalFleet.includes("import { redactErrorMessage } from './settingsChildErrorRedaction';"));
  assert.equal(
    evalFleet.split("setError(redactErrorMessage(err, t('common.error', { message: t('evalFleet.ipcUnavailable') })));").length - 1,
    2,
  );
  assert.doesNotMatch(evalFleet, /setError\(\(err as Error\)\.message\)/);
});

test('Memory V10 and Eval Fleet exception feedback masks credentials and retains ordinary errors', () => {
  assert.equal(
    redactErrorMessage(new Error('Memory storage failed: api_key=INLINE_MEMORY_V10_KEY'), 'Memory failed.'),
    REDACTED_DISPLAY_VALUE,
  );
  assert.equal(
    redactErrorMessage(new Error('Eval provider failed: Bearer INLINE_EVAL_FLEET_TOKEN'), 'Eval failed.'),
    REDACTED_DISPLAY_VALUE,
  );
  assert.equal(
    redactErrorMessage(new Error('Workspace is not available.'), 'Memory failed.'),
    'Workspace is not available.',
  );
  assert.equal(
    redactErrorMessage({ message: 'unknown exception with token=INLINE_TOKEN' }, 'Localized fallback.'),
    'Localized fallback.',
  );
});

test('child-surface error redaction hides credential material but preserves ordinary localized errors', () => {
  const cases = [
    ['Media key rejected: api_key=INLINE_MEDIA_KEY', 'Media key could not be saved.'],
    ['Risk policy error: Bearer INLINE_RISK_TOKEN', 'Risk policy could not be updated.'],
    ['Profile endpoint https://user:INLINE_PROFILE_PASSWORD@example.test', 'Profile could not be saved.'],
    ['X-API-Key: INLINE_HEADER_SECRET', 'Request failed.'],
  ];
  for (const [message, fallback] of cases) {
    assert.equal(redactErrorMessage(new Error(message), fallback), REDACTED_DISPLAY_VALUE);
  }
  assert.equal(redactErrorMessage(new Error('Network unavailable'), 'Try again.'), 'Network unavailable');
  assert.equal(redactErrorMessage('ordinary failure', 'Try again.'), 'ordinary failure');
  for (const message of [
    'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyIn0.SIGNATURE_VALUE_123456789',
    'session_id=INLINE_SESSION_IDENTIFIER',
    'https://service.example/callback?key=INLINE_QUERY_KEY',
  ]) {
    assert.equal(redactErrorMessage(new Error(message), 'Try again.'), REDACTED_DISPLAY_VALUE);
  }
  assert.equal(redactDisplayValue({ author: 'Local User', token: 'INLINE_TOKEN' }).author, 'Local User');
  assert.equal(redactDisplayValue({ author: 'Local User', token: 'INLINE_TOKEN' }).token, REDACTED_DISPLAY_VALUE);
  assert.equal(redactErrorMessage(new Error('auth: required'), 'Try again.'), 'auth: required');
  assert.equal(redactErrorMessage(new Error('author: Ada Lovelace'), 'Try again.'), 'author: Ada Lovelace');
  assert.equal(
    redactErrorMessage(
      new Error('Slack integration failed: https://hooks.slack.com/services/T00000000/B00000000/abcdefghijklmnopqrstuv'),
      'Try again.',
    ),
    REDACTED_DISPLAY_VALUE,
  );
  assert.equal(
    redactErrorMessage(
      new Error('Discord integration failed: https://discord.com/api/webhooks/123456789012345/abcdefghijklmnopqrstuvwx'),
      'Try again.',
    ),
    REDACTED_DISPLAY_VALUE,
  );
});


test('hook execution output and 1Password status reasons are redacted at their render boundary', () => {
  const hookSection = sources[3];
  const securityTab = sources[4];
  assert.ok(hookSection.includes("import { redactDisplayValue } from './settingsChildErrorRedaction'"));
  assert.ok(hookSection.includes('redactDisplayValue(result) as HookTestRunView'));
  assert.ok(hookSection.includes('redactDisplayValue(entry) as HookLogView'));
  assert.ok(hookSection.includes('{redactDisplayValue(hookCommandsError) as string}'));
  assert.ok(hookSection.includes('{redactDisplayValue(formError) as string}'));
  assert.ok(hookSection.includes('{redactDisplayValue(testGateError) as string}'));
  assert.ok(hookSection.includes('{redactDisplayValue(hookLogError) as string}'));
  assert.ok(securityTab.includes('redactDisplayValue(onePasswordStatus.reason) as string'));
});
