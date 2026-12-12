import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/ApprovalTray.tsx', import.meta.url),
  'utf8',
);

test('approval tray pending count is announced as a named polite status', () => {
  const countBadge = source.match(
    /<span(?=[^>]*data-testid="approval-tray-count")[^>]*>[\s\S]*?<\/span>/,
  )?.[0];

  assert.ok(countBadge, 'approval tray count badge is present');
  assert.match(countBadge, /role="status"/);
  assert.match(countBadge, /aria-live="polite"/);
  assert.match(countBadge, /aria-atomic="true"/);
  assert.match(
    countBadge,
    /aria-label=\{\`\$\{t\('approval\.trayTitle'\)\}: \$\{total\}\`\}/,
    'the live status includes localized tray context and the current total',
  );
});
