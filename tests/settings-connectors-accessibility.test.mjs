import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/SettingsConnectionsTab.tsx', import.meta.url),
  'utf8',
);
const styles = readFileSync(
  new URL('../apps/desktop/src/renderer/components/SettingsView.css', import.meta.url),
  'utf8',
);

test('Settings connector loading announcement is persistently mounted and populated after loading starts', () => {
  assert.match(
    source,
    /<p className="hint" role="status" aria-live="polite" aria-atomic="true" data-testid="connectors-loading">\s*\{authLoading \? t\('settings\.authLoading'\) : ''\}\s*<\/p>/,
  );
  assert.doesNotMatch(source, /authLoading\s*&&\s*\([\s\S]{0,300}data-testid="connectors-loading"/);
  assert.ok(source.includes("!authLoading && !authError && <p>{t('settings.connectorNotConnected')}</p>"));
});

test('Settings connector failure announcement is persistent and retry remains conditional on error', () => {
  assert.match(
    source,
    /<p className="error" role="alert" aria-live="assertive" aria-atomic="true" data-testid="connectors-load-error">\s*\{authError \|\| ''\}\s*<\/p>/,
  );
  assert.doesNotMatch(source, /authError\s*&&\s*\(\s*<>\s*<p className="error"/);
  assert.match(source, /authError\s*&&\s*\(\s*<button className="btn secondary" data-testid="connectors-retry"/);
});


test('empty persistent connector live regions reserve no visible vertical space', () => {
  assert.match(
    styles,
    /\[data-testid="connectors-loading"\]:empty,[\s\S]*\[data-testid="connectors-load-error"\]:empty\s*\{[^}]*height:\s*0;[^}]*margin:\s*0;[^}]*padding:\s*0;[^}]*overflow:\s*hidden;/,
  );
  assert.match(source, /data-testid="connectors-loading"/);
  assert.match(source, /data-testid="connectors-load-error"/);
});
