import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function attributes(tag) {
  return Object.fromEntries(
    [...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map((match) => [match[1], match[2]]),
  );
}

test('MCP Elicitation fields render with programmatic labels, descriptions and named choice groups', async () => {
  const server = await createServer({
    configFile: false,
    root: repo,
    plugins: [react()],
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });

  try {
    const { default: ElicitationModal } = await server.ssrLoadModule(
      '/apps/desktop/src/renderer/components/ElicitationModal.tsx',
    );
    const html = renderToStaticMarkup(React.createElement(ElicitationModal, {
      request: {
        botId: 'bot-a',
        elicitationId: 'elicitation-a',
        serverName: 'Travel MCP',
        message: 'Complete the travel details.',
        mode: 'form',
        fields: [
          { name: 'destination', title: 'Destination', description: 'City or region', type: 'string', required: true },
          { name: 'days', title: 'Trip length', description: 'Number of days', type: 'integer', required: true, default: 3 },
          { name: 'style', title: 'Travel style', description: 'Choose one style', type: 'string', required: false, enum: ['leisure', 'work'] },
          { name: 'updates', title: 'Email updates', description: 'Receive status updates', type: 'boolean', required: false },
          { name: 'permissions', title: 'Requested access', description: 'Choose the minimum access', type: 'string-array', required: true, enum: ['read', 'write'] },
        ],
      },
      onRespond: () => {},
    }));

    const ids = new Set(
      [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]),
    );
    const labels = [...html.matchAll(/<label\b[^>]*>/g)].map((match) => attributes(match[0]));
    const labelledIds = new Set(labels.map((label) => label.for).filter(Boolean));
    const controls = [...html.matchAll(/<(?:input|select)\b[^>]*>/g)].map((match) => attributes(match[0]));

    assert.equal(controls.length, 6, 'text, number, select, boolean and two choice checkboxes should render');
    for (const control of controls) {
      assert.ok(control.id, 'every rendered form control has a stable field-derived id');
      assert.ok(ids.has(control.id), 'every control id exists in the rendered document');
      if (!control.id.includes('-option-')) {
        assert.ok(labelledIds.has(control.id), 'every scalar control is associated with a visible label');
      }
      if (control['aria-describedby']) {
        for (const describedId of control['aria-describedby'].split(' ')) {
          assert.ok(ids.has(describedId), 'aria-describedby points to rendered help or validation text');
        }
      }
    }

    const groupTag = html.match(/<div\b[^>]*role="group"[^>]*>/)?.[0];
    assert.ok(groupTag, 'multi-select enum options expose a named group');
    const group = attributes(groupTag);
    assert.ok(group['aria-labelledby'] && ids.has(group['aria-labelledby']));
    assert.ok(group['aria-describedby'] && ids.has(group['aria-describedby']));
    assert.equal(Object.hasOwn(group, 'aria-required'), false, 'required state must not be placed on a generic group role');
    assert.ok(html.includes('Requested access *'), 'required multi-select status remains visible in its group label');
    assert.match(html, /<label[^>]*>\s*<input[^>]*type="checkbox"/);
  } finally {
    await server.close();
  }
});

test('validation error is linked to the invalid field and announced independently', () => {
  const component = readFileSync(
    resolve(repo, 'apps/desktop/src/renderer/components/ElicitationModal.tsx'),
    'utf8',
  );
  assert.ok(component.includes('setErrorField(field.name);'));
  assert.ok(component.includes('aria-invalid={isInvalid ? true : undefined}'));
  assert.ok(component.includes('isInvalid ? errorId : null'));
  assert.ok(component.includes('role="alert"'));
  assert.ok(component.includes('if (errorField === name)'));
  assert.ok(component.includes("setError('');"));
  assert.ok(component.includes('setErrorField(null);'));
});
