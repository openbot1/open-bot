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

test('Permission cards render unique alert names and only resolvable context descriptions', async () => {
  const server = await createServer({
    configFile: false,
    root: repo,
    plugins: [react()],
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });

  try {
    const { default: PermissionCard } = await server.ssrLoadModule(
      '/apps/desktop/src/renderer/components/PermissionCard.tsx',
    );
    const html = renderToStaticMarkup(React.createElement(
      React.Fragment,
      null,
      React.createElement(PermissionCard, {
        request: {
          requestId: 'permission-a',
          botId: 'bot-a',
          engine: 'Codex',
          method: 'filesystem.write',
          detail: '/workspace/report.txt',
          allowable: true,
        },
        botName: 'Research Bot',
        onRespond: () => {},
      }),
      React.createElement(PermissionCard, {
        request: {
          requestId: 'permission-b',
          botId: 'bot-b',
          engine: 'ACP',
          method: 'shell.exec',
          allowable: false,
        },
        onRespond: () => {},
      }),
    ));

    const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
    const idSet = new Set(ids);
    assert.equal(ids.length, idSet.size, 'each card has unique heading/context/detail IDs');

    const alerts = [...html.matchAll(/<div\b[^>]*role="alert"[^>]*>/g)].map((match) => attributes(match[0]));
    assert.equal(alerts.length, 2);
    for (const alert of alerts) {
      assert.ok(alert['aria-labelledby'] && idSet.has(alert['aria-labelledby']));
      assert.ok(alert['aria-describedby']);
      for (const id of alert['aria-describedby'].split(' ')) {
        assert.ok(idSet.has(id), 'all alert description references resolve');
      }
    }

    const descriptionIds = alerts.map((alert) => alert['aria-describedby'].split(' '));
    assert.equal(descriptionIds[0].length, 2, 'detail is described when present');
    assert.equal(descriptionIds[1].length, 1, 'absent detail is not referenced');

    const allowButtons = [...html.matchAll(/<button\b[^>]*class="btn ok"[^>]*>/g)];
    const denyButtons = [...html.matchAll(/<button\b[^>]*class="btn danger"[^>]*>/g)];
    assert.equal(allowButtons.length, 1, 'allowable requests expose one Allow action');
    assert.equal(denyButtons.length, 2, 'both requests retain a Deny action');

    assert.match(html, /Research Bot/);
    assert.match(html, /Codex/);
    assert.match(html, /filesystem\.write/);
    assert.match(html, /\/workspace\/report\.txt/);
    assert.match(html, /ACP/);
    assert.match(html, /shell\.exec/);
  } finally {
    await server.close();
  }
});

test('permission decision guards and fail-closed timeout remain unchanged', () => {
  const source = readFileSync(
    resolve(repo, 'apps/desktop/src/renderer/components/PermissionCard.tsx'),
    'utf8',
  );
  assert.ok(source.includes('{request.allowable && ('));
  assert.ok(source.includes('onRespond(request.requestId, true)'));
  assert.ok(source.includes('onRespond(request.requestId, false)'));
  assert.ok(source.includes("t('permission.notAllowable')"));
  assert.ok(source.includes("t('permission.timeoutHint')"));
});
