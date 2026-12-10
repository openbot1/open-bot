import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VIEW = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/ToolsView.tsx'),
  'utf8',
);

test('Tools and Skills errors are exposed as atomic alerts', () => {
  assert.match(
    VIEW,
    /<p className="error" role="alert" aria-atomic="true" data-testid="tools-error">\{error\}<\/p>/,
  );
  assert.match(
    VIEW,
    /<p className="error" role="alert" aria-atomic="true" data-testid="tools-skills-error">\{skillsError\}<\/p>/,
  );
});

test('error announcements preserve existing list retries and toggle handlers', () => {
  assert.match(VIEW, /data-testid="tools-retry" onClick=\{\(\) => botId && void load\(botId\)\}/);
  assert.match(VIEW, /data-testid="tools-skills-retry" onClick=\{\(\) => botId && void load\(botId\)\}/);
  assert.match(VIEW, /await window\.openBot\.setBotToolEnabled\(botId, tool\.name, nextEnabled\)/);
  assert.match(VIEW, /await window\.openBot\.setBotSkillEnabled\(botId, skill\.name, nextEnabled\)/);
});
