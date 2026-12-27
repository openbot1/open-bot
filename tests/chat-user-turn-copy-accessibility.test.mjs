import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const chat = read('apps/desktop/src/renderer/components/ChatView.tsx');
const styles = read('apps/desktop/src/renderer/styles.css');

function walk(root) {
  const nodes = [];
  const visit = (node) => { nodes.push(node); ts.forEachChild(node, visit); };
  visit(root);
  return nodes;
}
function attributes(node) {
  if (ts.isJsxElement(node)) return node.openingElement.attributes.properties;
  if (ts.isJsxSelfClosingElement(node)) return node.attributes.properties;
  return [];
}
function attribute(node, name) {
  return attributes(node).find((item) => ts.isJsxAttribute(item) && item.name.getText() === name);
}
function literalAttribute(node, name) {
  const value = attribute(node, name)?.initializer;
  return value && ts.isStringLiteral(value) ? value.text : undefined;
}
function parse() {
  const source = ts.createSourceFile('ChatView.tsx', chat, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  assert.equal(source.parseDiagnostics.length, 0, 'ChatView TSX parses without diagnostics');
  return { source, nodes: walk(source) };
}

test('Chat mounts one persistent polite atomic status region for copy feedback', () => {
  const { nodes } = parse();
  const regions = nodes.filter((node) =>
    (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) &&
    literalAttribute(node, 'data-testid') === 'user-turn-copy-announcement',
  );
  assert.equal(regions.length, 1, 'one persistent copy announcement region is mounted');
  assert.equal(literalAttribute(regions[0], 'role'), 'status');
  assert.equal(literalAttribute(regions[0], 'aria-live'), 'polite');
  assert.equal(literalAttribute(regions[0], 'aria-atomic'), 'true');
  assert.equal(literalAttribute(regions[0], 'data-testid'), 'user-turn-copy-announcement');
  assert.ok(chat.includes("setUserTurnCopyStatus(null);"),
    'clear-before-result allows repeated identical copy outcomes to be announced');
});

test('user-turn action is a real button and clipboard outcomes are surfaced', () => {
  const { nodes } = parse();
  const buttons = nodes.filter((node) => ts.isJsxElement(node) &&
    node.openingElement.tagName.getText() === 'button' &&
    literalAttribute(node, 'className') === 'msg-action msg-copy');
  assert.equal(buttons.length, 1, 'one user-turn copy button template exists');
  const button = buttons[0];
  assert.ok(attribute(button, 'onClick'), 'button invokes a click handler');
  assert.ok(chat.includes('navigator.clipboard.writeText(text)'));
  assert.ok(chat.includes("result: 'copied' | 'error'"));
  assert.ok(chat.includes("t('canvas.copyError')") && chat.includes("t('canvas.copied')"));
});

test('copy action keeps theme foreground contrast and a visible keyboard focus outline', () => {
  assert.match(styles, /\.msg\.user \.msg-action\s*\{[^}]*color:\s*var\(--bubble-user-text\)/s);
  assert.match(styles, /\.msg\.user \.msg-action:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--bubble-user-text\)/s);
  assert.match(styles, /\.chat-copy-announcement\s*\{[^}]*clip:\s*rect\(0,\s*0,\s*0,\s*0\)/s);
});
