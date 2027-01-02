import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/AgentMarketplaceView.tsx', import.meta.url),
  'utf8',
);
const helperSource = readFileSync(
  new URL('../apps/desktop/src/renderer/components/displayValueRedaction.ts', import.meta.url),
  'utf8',
);

const compiledHelper = ts.transpileModule(helperSource, {
  compilerOptions: {
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;
const helperUrl = `data:text/javascript;base64,${Buffer.from(compiledHelper).toString('base64')}`;
const { redactDisplayValue, REDACTED_DISPLAY_VALUE } = await import(helperUrl);

test('Agent Marketplace routes every caught exception through display-only redaction', () => {
  assert.ok(source.includes("import { redactDisplayValue } from './displayValueRedaction';"));
  const safeError = "setError(String(redactDisplayValue(e instanceof Error ? e.message : t('marketplace.loadError'))));";
  assert.equal(source.split(safeError).length - 1, 5, 'load, create, install, uninstall and publish errors are guarded');
  assert.doesNotMatch(source, /setError\(e instanceof Error \? e\.message/);
});

test('Agent Marketplace error and success feedback are announced with stable live-region semantics', () => {
  assert.ok(source.includes('data-testid="agent-marketplace-error"'));
  assert.ok(source.includes('role="alert"'));
  assert.ok(source.includes('aria-live="assertive"'));
  assert.ok(source.includes('aria-atomic="true"'));
  assert.ok(source.includes('data-testid="agent-marketplace-status"'));
  assert.ok(source.includes('role="status"'));
  assert.ok(source.includes('aria-live="polite"'));
  const statusId = source.indexOf('data-testid="agent-marketplace-status"');
  const statusOpen = source.lastIndexOf('<p', statusId);
  const statusClose = source.indexOf('</p>', statusId);
  assert.ok(statusId >= 0 && statusOpen >= 0 && statusClose > statusId);
  const statusMarkup = source.slice(statusOpen, statusClose + 4);
  assert.ok(statusMarkup.includes('aria-live="polite"'));
  assert.ok(statusMarkup.includes("{loading ? t('marketplace.loading') : notice}"));
  assert.ok(!source.includes('{notice && ('),
    'the live region must not be mounted conditionally with its message');
  assert.ok(source.includes('const hasLoadedRef = useRef(false);'));
  assert.ok(source.includes('if (!hasLoadedRef.current) setLoading(true);'));
  assert.ok(source.includes('hasLoadedRef.current = true;'),
    'refreshes must not unmount the status region after initial load');
  const loadStart = source.indexOf('const load = async');
  const loadedAfterSuccess = source.indexOf('hasLoadedRef.current = true;', loadStart);
  const loadCatch = source.indexOf('} catch (e) {', loadStart);
  assert.ok(loadedAfterSuccess > loadStart && loadedAfterSuccess < loadCatch,
    'failed initial loads remain retryable with the loading indicator');});

test('canonical display redaction removes credential-like diagnostics and keeps ordinary errors readable', () => {
  const credentialMessages = [
    'Marketplace request failed: Bearer INLINE_MARKETPLACE_TOKEN',
    'Provider returned api_key=INLINE_MARKETPLACE_KEY',
    'https://user:INLINE_MARKETPLACE_PASSWORD@service.example/marketplace',
    'Authorization: Basic INLINE_MARKETPLACE_AUTH',
    'AWS access key AKIAABCDEFGHIJKLMNOP',
  ];
  for (const message of credentialMessages) {
    assert.equal(String(redactDisplayValue(message)), REDACTED_DISPLAY_VALUE, message);
  }
  const ordinary = 'Marketplace service is unavailable. Please retry.';
  assert.equal(redactDisplayValue(ordinary), ordinary);
});
