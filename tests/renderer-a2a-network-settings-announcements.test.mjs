import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VIEW = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/A2aNetworkSettings.tsx'),
  'utf8',
);

test('A2A external-network warning and policy failures are announced assertively', () => {
  assert.match(
    VIEW,
    /<p className="error" role="alert" aria-atomic="true" data-testid="a2a-network-warning">\{t\('a2a\.v097\.networkWarning'\)\}<\/p>/,
    'the external-network consent warning is announced when it appears',
  );
  assert.match(
    VIEW,
    /\{error && <p className="error" role="alert" aria-atomic="true" data-testid="a2a-network-error">\{error\}<\/p>\}/,
    'policy load and save failures are announced assertively',
  );
});

test('successful A2A network-policy save is a polite atomic status', () => {
  assert.match(
    VIEW,
    /\{notice && <p className="notice ok" role="status" aria-live="polite" aria-atomic="true" data-testid="a2a-network-saved">\{notice\}<\/p>\}/,
    'saved policy is announced politely and atomically',
  );
  assert.match(VIEW, /disabled=\{saving \|\| \(allowExternal && !acknowledged\)\}/,
    'external access still requires explicit warning acknowledgement');
});
