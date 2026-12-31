import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const component = readFileSync(
  new URL('../apps/desktop/src/renderer/components/ChatView.tsx', import.meta.url),
  'utf8',
);
const styles = readFileSync(
  new URL('../apps/desktop/src/renderer/styles.css', import.meta.url),
  'utf8',
);

test('empty Chat workbench presents the existing starter prompts as three task cards', () => {
  const start = component.indexOf('<section className="chat-starter-prompts"');
  const end = component.indexOf('</section>', start);
  assert.ok(start >= 0 && end > start, 'starter prompt section is present');
  const section = component.slice(start, end);
  assert.ok(section.includes('chat-starter-prompts-heading'));
  assert.ok(section.includes('chat-starter-prompts-grid'));
  assert.ok(section.includes('01 / PLAN'));
  assert.ok(section.includes('02 / REVIEW'));
  assert.ok(section.includes('03 / SUMMARY'));
  for (const id of ['plan', 'review', 'summarize']) {
    assert.ok(section.includes(`data-testid="chat-starter-prompt-${id}"`), `missing ${id} prompt`);
  }
});

test('starter prompt cards preserve their original insert-and-focus behavior', () => {
  for (const key of ['Plan', 'Review', 'Summarize']) {
    assert.ok(component.includes(`onInputChange(t('workspace.starterPrompt${key}'))`));
  }
  assert.equal(
    (component.match(/requestAnimationFrame\(\(\) => textareaRef\.current\?\.focus\(\)\)/g) || []).length >= 3,
    true,
    'each card returns keyboard focus to the composer after inserting its prompt',
  );
});

test('Signal focus and hover token resolves in manual and system dark themes', () => {
  const manualDark = styles.match(/:root\[data-theme="dark"\]\s*\{([\s\S]*?)\n\}/)?.[1] ?? '';
  const systemDark = styles.match(/@media \(prefers-color-scheme: dark\)\s*\{\s*:root:not\(\[data-theme\]\)\s*\{([\s\S]*?)\n\s*\}/)?.[1] ?? '';
  const paper = styles.match(/:root\[data-theme="paper"\]\s*\{\s*--accent: #4A3220;([\s\S]*?)\n\}/)?.[0] ?? '';
  assert.ok(manualDark.includes('--signal: #C8F169;'), 'manual dark theme defines the Signal accent');
  assert.ok(systemDark.includes('--signal: #C8F169;'), 'system dark theme defines the Signal accent');
  assert.ok(paper.includes('--signal: #A98A3D;'), 'Paper theme keeps its warm Signal accent');
});

test('starter prompt cards have responsive Obsidian & Signal styling and keyboard focus', () => {
  assert.ok(styles.includes('.command-palette-search > .command-palette-count {'), 'stacked child preserves parent Command Palette result-count styling');
  assert.ok(styles.includes('.chat-starter-prompts-grid {'));
  assert.ok(styles.includes('grid-template-columns: repeat(3, minmax(0, 1fr))'));
  assert.ok(styles.includes('@media (max-width: 1060px)'));
  assert.ok(styles.includes('@media (max-width: 720px)'));
  assert.ok(styles.includes('.chat-starter-prompts-grid .chat-starter-prompt:focus-visible'));
  assert.ok(styles.includes('outline: 2px solid var(--signal)'));
  assert.ok(styles.includes('prefers-reduced-motion: reduce'));
});

test('Chat empty-state styling preserves the parent Command Palette result-count status', () => {
  assert.ok(styles.includes('.command-palette-search > .command-palette-count {'));
  assert.ok(styles.includes('font-variant-numeric: tabular-nums'));
  assert.ok(styles.includes('white-space: nowrap'));
});
