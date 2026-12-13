import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VIEW = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/InternetDataView.tsx'),
  'utf8',
);

test('Internet Data load and action failures are atomic alerts', () => {
  assert.match(
    VIEW,
    /\{error && <p className="error" role="alert" aria-atomic="true" data-testid="internet-data-error">\{error\}<\/p>\}/,
  );
  assert.match(VIEW, /setError\(e instanceof Error \? e\.message : t\('internet\.loadError'\)\)/);
});

test('Internet Data success and watch-change feedback use polite atomic status regions', () => {
  assert.match(
    VIEW,
    /\{notice && <p role="status" aria-live="polite" aria-atomic="true" data-testid="internet-data-notice">\{notice\}<\/p>\}/,
  );
  assert.match(
    VIEW,
    /<p data-testid="internet-change-banner" role="status" aria-live="polite" aria-atomic="true">/,
  );
  assert.match(VIEW, /onInternetWatchChanged\(\(payload\) =>/);
});

test('Internet Data keeps its existing feed and watch actions', () => {
  assert.match(VIEW, /await window\.openBot\.subscribeInternetFeed\(/);
  assert.match(VIEW, /await window\.openBot\.unsubscribeInternetFeed\(feed\)/);
  assert.match(VIEW, /await window\.openBot\.readInternetFeed\(feed, 10\)/);
  assert.match(VIEW, /await window\.openBot\.addInternetWatch\(/);
  assert.match(VIEW, /await window\.openBot\.removeInternetWatch\(watch\)/);
  assert.match(VIEW, /await window\.openBot\.checkInternetWatches\(watch\)/);
});
