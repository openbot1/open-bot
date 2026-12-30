import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VIEW = readFileSync(path.join(REPO, 'apps/desktop/src/renderer/components/RunReplayView.tsx'), 'utf8');
const CSS = readFileSync(path.join(REPO, 'apps/desktop/src/renderer/components/RunReplayView.css'), 'utf8');

function visit(root) {
  const nodes = [];
  const walk = (node) => { nodes.push(node); ts.forEachChild(node, walk); };
  walk(root);
  return nodes;
}
function tag(node, source) {
  if (ts.isJsxElement(node)) return node.openingElement.tagName.getText(source);
  if (ts.isJsxSelfClosingElement(node)) return node.tagName.getText(source);
  return '';
}
function props(node) {
  if (ts.isJsxElement(node)) return node.openingElement.attributes.properties;
  if (ts.isJsxSelfClosingElement(node)) return node.attributes.properties;
  return [];
}
function prop(node, name, source) {
  return props(node).find((item) => ts.isJsxAttribute(item) && item.name.getText(source) === name);
}
function textProp(node, name, source) {
  const value = prop(node, name, source)?.initializer;
  return value && ts.isStringLiteral(value) ? value.text : undefined;
}
function exprProp(node, name, source) {
  const value = prop(node, name, source)?.initializer;
  return value && ts.isJsxExpression(value) ? value.expression : undefined;
}
function hasIdentifier(node, name) {
  return Boolean(node) && visit(node).some((item) => ts.isIdentifier(item) && item.text === name);
}
function elementClass(node, tagName, className, source) {
  return ts.isJsxElement(node) && tag(node, source) === tagName &&
    textProp(node, 'className', source) === className;
}
function parse() {
  const source = ts.createSourceFile('RunReplayView.tsx', VIEW, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  assert.equal(source.parseDiagnostics.length, 0, 'Run Replay TSX parses without diagnostics');
  return source;
}
test('Run Replay has a persistent polite status announcer for loading, no runs, empty and settled count', () => {
  const source = parse();
  const nodes = visit(source);
  const root = nodes.find((node) => elementClass(node, 'div', 'panel run-replay-workspace', source));
  assert.ok(root, 'workspace root exists');
  const announcer = root.children.find((node) => elementClass(node, 'p', 'run-replay-announcement', source));
  assert.ok(announcer, 'persistent announcer is a direct workspace child');
  const statusRegions = nodes.filter((node) =>
    (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) &&
    textProp(node, 'role', source) === 'status'
  );
  assert.equal(statusRegions.length, 1, 'the persistent announcer is the only status role in Run Replay');
  assert.equal(textProp(announcer, 'role', source), 'status');
  assert.equal(textProp(announcer, 'aria-live', source), 'polite');
  assert.equal(textProp(announcer, 'aria-atomic', source), 'true');
  assert.ok(hasIdentifier(announcer.children.find(ts.isJsxExpression)?.expression, 'eventStatusAnnouncement'));
  for (const fragment of ['runsLoading || loading || loadingMore', "t('runlog.noRuns')", "t('runlog.empty')", "t('runlog.count'", 'notice', 'verification.ok']) {
    assert.ok(VIEW.includes(fragment), 'announcement covers ' + fragment);
  }
  assert.ok(CSS.includes('.run-replay-announcement {') && CSS.includes('clip-path: inset(50%)'));
});
test('Run Replay marks the event timeline busy and connects Load More to the actual list', () => {
  const source = parse();
  const nodes = visit(source);
  const timeline = nodes.find((node) => elementClass(node, 'section', 'run-replay-timeline', source));
  const list = nodes.find((node) => elementClass(node, 'ol', 'run-replay-event-list', source));
  assert.ok(timeline && list);
  assert.equal(hasIdentifier(exprProp(timeline, 'aria-busy', source), 'loading'), true);
  assert.equal(hasIdentifier(exprProp(timeline, 'aria-busy', source), 'loadingMore'), true);
  assert.equal(textProp(list, 'id', source), 'run-replay-event-list');
  const loadButton = nodes.find((node) => ts.isJsxElement(node) && tag(node, source) === 'button' &&
    textProp(node, 'aria-controls', source) === 'run-replay-event-list');
  assert.ok(loadButton, 'Load More button specifically controls the event list');
  assert.equal(hasIdentifier(exprProp(loadButton, 'disabled', source), 'loadingMore'), true);
});
test('Run Replay loading cards do not mount additional conditional status regions', () => {
  const source = parse();
  const nodes = visit(source);
  const visualLoading = nodes.filter((node) => elementClass(node, 'p', 'run-replay-loading', source));
  assert.ok(visualLoading.length >= 2, 'sidebar and detail loading affordances remain visible');
  for (const node of visualLoading) {
    assert.equal(textProp(node, 'aria-hidden', source), 'true');
    assert.equal(textProp(node, 'role', source), undefined);
    assert.equal(textProp(node, 'aria-live', source), undefined);
  }
  const count = nodes.find((node) => elementClass(node, 'span', 'run-replay-event-count', source));
  assert.ok(count);
  assert.equal(textProp(count, 'role', source), undefined);
  assert.equal(textProp(count, 'aria-live', source), undefined);
});
