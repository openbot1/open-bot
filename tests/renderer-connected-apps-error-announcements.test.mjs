import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), 'utf8');

const connectedApps = read('apps', 'desktop', 'src', 'renderer', 'components', 'ConnectedAppsView.tsx');
const composioApps = read('apps', 'desktop', 'src', 'renderer', 'components', 'ComposioAppsSection.tsx');
const composioPolling = read('apps', 'desktop', 'src', 'renderer', 'components', 'ComposioPollingSection.tsx');

test('Connected Apps list and token-save errors are announced as alerts', () => {
  assert.match(connectedApps, /<p className="error" role="alert">\{appsError\}<\/p>/);
  assert.match(connectedApps, /\{appTokenError && <p className="error" role="alert">\{appTokenError\}<\/p>\}/);
});

test('Composio configuration and connection-check errors are announced as alerts', () => {
  assert.match(composioApps, /\{props\.error && <p className="error" role="alert">\{props\.error\}<\/p>\}/);
  assert.match(composioApps, /\{props\.connectionError && <p className="error" role="alert">\{props\.connectionError\}<\/p>\}/);
});

test('Composio polling failures are announced as alerts', () => {
  assert.match(composioPolling, /\{props\.error && <p className="error" role="alert">\{props\.error\}<\/p>\}/);
});
