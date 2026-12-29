import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function attributes(tag) {
  return Object.fromEntries(
    [...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map((match) => [match[1], match[2]]),
  );
}

test('approval cards render unique alert context and a controlled JSON editor disclosure', async () => {
  const server = await createServer({
    configFile: false,
    root: repo,
    plugins: [react()],
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });

  try {
    const { default: ApprovalCard } = await server.ssrLoadModule(
      '/apps/desktop/src/renderer/components/ApprovalCard.tsx',
    );
    const makeApproval = (callId, overrides = {}) => ({
      botId: 'bot-a',
      callId,
      call: {
        id: callId,
        name: 'read_file',
        args: {
          path: '/tmp/report.txt',
          api_key: 'SSR_SECRET_API_KEY',
          nested: { sessionId: 'SSR_SECRET_SESSION_ID' },
          diagnostic: 'client_secret=SSR_SECRET_INLINE',
        },
      },
      ...overrides,
    });
    const html = renderToStaticMarkup(React.createElement(
      React.Fragment,
      null,
      React.createElement(ApprovalCard, {
        approval: makeApproval('approval-a', {
          reason: 'The agent needs to inspect a report.',
          risk: {
            level: 'high',
            score: 87,
            reasons: ['Reads a local document'],
            matchedRuleIds: ['rule-a'],
            denied: false,
            toolName: 'read_file',
            assessedAtMs: 1000,
          },
        }),
        onRespond: () => {},
      }),
      React.createElement(ApprovalCard, {
        approval: makeApproval('approval-b'),
        onRespond: () => {},
      }),
    ));

    const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
    const idSet = new Set(ids);
    assert.equal(ids.length, idSet.size, 'all per-instance context and disclosure IDs are unique');

    const alerts = [...html.matchAll(/<div\b[^>]*role="alert"[^>]*>/g)].map((match) => attributes(match[0]));
    assert.equal(alerts.length, 2);
    for (const alert of alerts) {
      assert.ok(alert['aria-labelledby'] && idSet.has(alert['aria-labelledby']));
      assert.ok(alert['aria-describedby']);
      for (const id of alert['aria-describedby'].split(' ')) {
        assert.ok(idSet.has(id), 'every alert description reference resolves');
      }
    }

    const disclosureButtons = [...html.matchAll(/<button\b[^>]*aria-controls="([^"]+)"[^>]*>/g)]
      .map((match) => attributes(match[0]));
    assert.equal(disclosureButtons.length, 2);
    for (const button of disclosureButtons) {
      assert.equal(button['aria-expanded'], 'false');
      assert.ok(idSet.has(button['aria-controls']), 'aria-controls points to an editor region that exists');
    }
    assert.match(html, /hidden=""/);

    const textareas = [...html.matchAll(/<textarea\b[^>]*>/g)].map((match) => attributes(match[0]));
    assert.equal(textareas.length, 2);
    for (const textarea of textareas) {
      assert.ok(textarea['aria-label'], 'JSON editor has a localized accessible name');
      assert.equal(textarea['aria-invalid'], 'false');
      assert.ok(textarea['aria-describedby'] && idSet.has(textarea['aria-describedby']));
    }

    assert.match(html, /The agent needs to inspect a report\./);
    assert.match(html, /Reads a local document/);
    for (const secret of ['SSR_SECRET_API_KEY', 'SSR_SECRET_SESSION_ID', 'SSR_SECRET_INLINE']) {
      assert.ok(!html.includes(secret), 'approval markup leaked raw secret: ' + secret);
    }
    assert.ok(html.includes('&lt;redacted&gt;'), 'hidden JSON editor contains redaction placeholders');
  } finally {
    await server.close();
  }
});

test('JSON validation remains associated with the editor and approval payloads are unchanged', () => {
  const source = readFileSync(
    resolve(repo, 'apps/desktop/src/renderer/components/ApprovalCard.tsx'),
    'utf8',
  );
  assert.ok(source.includes('aria-describedby={jsonError ?'));
  assert.ok(source.includes('jsonErrorId}'));
  assert.ok(source.includes('aria-invalid={Boolean(jsonError)}'));
  assert.ok(source.includes('<p id={jsonErrorId}'));
  assert.ok(source.includes('onRespond(approval.callId, true)'));
  assert.ok(source.includes('onRespond(approval.callId, true, undefined, true)'));
  assert.ok(source.includes('onRespond(approval.callId, false)'));
  assert.ok(source.includes('onRespond(approval.callId, true, restoreRedactedApprovalArgs(parsed, callArgs) as Record<string, unknown>)'));
  assert.ok(source.includes("throw new Error('args must be a JSON object')"));
});
