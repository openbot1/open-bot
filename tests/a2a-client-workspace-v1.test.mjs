import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('the professional A2A workspace is mounted by the active desktop route', () => {
  const app = read('apps/desktop/src/renderer/App.tsx');
  const view = read('apps/desktop/src/renderer/components/A2aClientView.tsx');

  assert.ok(
    app.includes("import A2aClientView from './components/A2aClientView'") ||
      app.includes("lazy(() => import('./components/A2aClientView'))"),
    'App must load the active A2aClientView component (static or lazy import)',
  );
  assert.ok(app.includes("view === 'a2a'"), 'A2aClientView must remain on the active A2A route');
  assert.ok(app.includes("<A2aClientView onBack={() => setView('chat')} />"));
  assert.ok(view.includes("import './A2aClientView.css'"));
  assert.ok(view.includes('className="main a2a-client-workspace"'));
  assert.ok(!view.includes('A2A / NETWORK'));
  assert.ok(!view.includes('YOUR TRUSTED NETWORK'));
  assert.ok(view.includes('const [loadFailed, setLoadFailed] = useState(false)'));
  assert.ok(view.includes('data-testid="a2a-retry"'));
  assert.ok(view.includes("onClick={() => void load()}"));
});

test('A2A client forms and state messages have explicit accessible semantics', () => {
  const view = read('apps/desktop/src/renderer/components/A2aClientView.tsx');
  const network = read('apps/desktop/src/renderer/components/A2aNetworkSettings.tsx');

  assert.ok(view.includes('const urlInputId = useId()'));
  assert.ok(view.includes('htmlFor={urlInputId}'));
  assert.ok(view.includes('htmlFor={tokenInputId}'));
  assert.ok(view.includes('htmlFor={messageInputId}'));
  assert.ok(view.includes('role="alert"'));
  assert.ok(view.includes('aria-live="polite"'));
  assert.ok(network.includes('aria-describedby={warningId}'));
  assert.ok(network.includes('role="note"'));
});

test('A2A IPC exceptions are rendered as localized stable copy, not raw exception details', () => {
  const view = read('apps/desktop/src/renderer/components/A2aClientView.tsx');
  const network = read('apps/desktop/src/renderer/components/A2aNetworkSettings.tsx');

  assert.ok(!view.includes('e instanceof Error ? e.message'));
  assert.ok(!network.includes('e instanceof Error ? e.message'));
  assert.ok(view.includes("setError(t('a2a.loadError'))"));
  assert.ok(view.includes("setError(t('a2a.actionError'))"));
  assert.ok(network.includes("setError(t('a2a.v097.networkLoadError'))"));
  assert.ok(network.includes("setError(t('a2a.v097.networkSaveError'))"));
});

test('A2A desktop trust and send IPC enforce the persisted network opt-in', () => {
  const main = read('apps/desktop/src/main/main.ts');
  const trustedAddStart = main.indexOf("registerMainWindowIpcHandler('a2a:trusted-add'");
  const trustedSendStart = main.indexOf("registerMainWindowIpcHandler('a2a:trusted-send'");
  const policyGetStart = main.indexOf("registerMainWindowIpcHandler('a2a:network-policy-get'");
  assert.ok(trustedAddStart >= 0 && trustedSendStart > trustedAddStart && policyGetStart > trustedSendStart);

  const trustedAddHandler = main.slice(trustedAddStart, trustedSendStart);
  const trustedSendHandler = main.slice(trustedSendStart, policyGetStart);
  assert.match(trustedAddHandler, /const policy = readA2aNetworkPolicy\(\);[\s\S]*fetchAgentCard\(baseUrl, \{ token, networkPolicy: policy \}\)/);
  assert.match(trustedSendHandler, /const policy = readA2aNetworkPolicy\(\);[\s\S]*new A2aClient\(\{ baseUrl, timeoutMs, networkPolicy: policy \}\)/);
});

test('A2A package tools propagate the effective fail-closed network policy to discovery and send', () => {
  const tools = read('packages/tools/src/a2aTools.ts');
  assert.ok(tools.includes('const networkPolicy = opts.networkPolicy ?? A2A_DEFAULT_NETWORK_POLICY;'));
  assert.ok(tools.includes('return new A2aClient({ baseUrl: agent.baseUrl, timeoutMs, networkPolicy: networkPolicy });'));
  assert.ok(tools.includes('fetchAgentCard(url, { timeoutMs: defaultTimeoutMs, token, networkPolicy: networkPolicy })'));
});

test('A2A workspace styling covers narrow screens, forced colors and reduced motion', () => {
  const styles = read('apps/desktop/src/renderer/components/A2aClientView.css');

  assert.ok(styles.includes('@media (max-width: 760px)'));
  assert.ok(styles.includes('@media (max-width: 520px)'));
  assert.ok(styles.includes('@media (forced-colors: active)'));
  assert.ok(styles.includes('@media (prefers-reduced-motion: reduce)'));
  assert.ok(styles.includes(':focus-visible'));
});

test('A2A fallback messages are present in every supported locale', () => {
  for (const locale of ['en', 'es', 'fr', 'ja', 'vi', 'zh']) {
    const translations = JSON.parse(read('apps/desktop/src/renderer/i18n/locales/' + locale + '.json'));
    assert.ok(translations['a2a.actionError'], locale + ' missing a2a.actionError');
    assert.ok(translations['a2a.v097.networkSaveError'], locale + ' missing a2a.v097.networkSaveError');
  }
});
