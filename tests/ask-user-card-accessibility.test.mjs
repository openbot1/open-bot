import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function attributes(tag) {
  return Object.fromEntries(
    [...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map((match) => [match[1], match[2]]),
  );
}

test('AskUser cards render unique accessible alert names and question descriptions', async () => {
  const server = await createServer({
    configFile: false,
    root: repo,
    plugins: [react()],
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });

  try {
    const { default: AskUserCard } = await server.ssrLoadModule(
      '/apps/desktop/src/renderer/components/AskUserCard.tsx',
    );
    const request = (requestId, question, options) => ({
      botId: 'bot-a',
      requestId,
      question,
      options,
    });
    const html = renderToStaticMarkup(React.createElement(
      React.Fragment,
      null,
      React.createElement(AskUserCard, {
        request: request('ask-a', 'Choose a deployment region.', ['US East', 'EU West']),
        onRespond: () => {},
      }),
      React.createElement(AskUserCard, {
        request: request('ask-b', 'Choose a retention period.', ['30 days']),
        onRespond: () => {},
      }),
    ));

    const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
    const idSet = new Set(ids);
    assert.equal(ids.length, idSet.size, 'every per-instance heading and question ID is unique');

    const alerts = [...html.matchAll(/<div\b[^>]*role="alert"[^>]*>/g)].map((match) => attributes(match[0]));
    assert.equal(alerts.length, 2);
    for (const alert of alerts) {
      assert.ok(alert['aria-labelledby'] && idSet.has(alert['aria-labelledby']));
      assert.ok(alert['aria-describedby'] && idSet.has(alert['aria-describedby']));
    }

    const headings = [...html.matchAll(/<h3\b[^>]*>/g)].map((match) => attributes(match[0]));
    const questions = [...html.matchAll(/<p\b[^>]*>/g)].map((match) => attributes(match[0])).filter((p) => p.id);
    assert.equal(headings.length, 2);
    assert.equal(questions.length, 2);

    const inputs = [...html.matchAll(/<input\b[^>]*>/g)].map((match) => attributes(match[0]));
    assert.equal(inputs.length, 2);
    for (let index = 0; index < 2; index++) {
      const heading = headings[index];
      const question = questions[index];
      const alert = alerts[index];
      const input = inputs[index];
      assert.equal(alert['aria-labelledby'], heading.id, 'each alert is named by its own localized heading');
      assert.equal(alert['aria-describedby'], question.id, 'each alert is described by its own question');
      assert.equal(input['aria-describedby'], question.id, 'each answer field is described by its own question');
      assert.ok(input['aria-label'], 'answer field has a localized accessible name');
      assert.equal(input['aria-label'], input.placeholder, 'answer field name reuses the localized placeholder text');
      assert.ok(input.placeholder, 'existing localized placeholder is preserved');
    }

    assert.match(html, /Choose a deployment region\./);
    assert.match(html, /Choose a retention period\./);
    assert.match(html, /US East/);
    assert.match(html, /EU West/);
  } finally {
    await server.close();
  }
});

test('AskUser answer and option actions preserve the existing response contract', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(
    resolve(repo, 'apps/desktop/src/renderer/components/AskUserCard.tsx'),
    'utf8',
  );
  assert.ok(source.includes('onRespond(request.requestId, value)'));
  assert.ok(source.includes('onClick={() => submit(opt)}'));
  assert.ok(source.includes("if (e.key === 'Enter') submit(answer)"));
  assert.ok(source.includes('onClick={() => submit(answer)}'));
  assert.ok(source.includes("onClick={() => submit('')}"));
});
