import assert from 'node:assert/strict';
import test from 'node:test';

import { renderAppComponentV2 } from '../packages/core/dist/mcp/appsComponentsV2.js';

test('MCP Apps v2 progressbar exposes its label as an escaped accessible name', () => {
  const label = 'CPU "usage" <script>alert</script>';
  const html = renderAppComponentV2({
    type: 'progressBar',
    label,
    value: 3,
    max: 4,
    showPercent: true,
  });

  assert.match(html, /role="progressbar"/);
  assert.ok(html.includes('aria-label="CPU &quot;usage&quot; &lt;script&gt;alert&lt;\/script&gt;"'));
  assert.ok(html.includes('aria-valuenow="75"'));
  assert.ok(html.includes('CPU &quot;usage&quot; &lt;script&gt;alert&lt;\/script&gt; — 75%'));
  assert.ok(!html.includes('aria-label="CPU "usage"'));
});
