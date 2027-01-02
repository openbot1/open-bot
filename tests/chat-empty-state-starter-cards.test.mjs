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
  const focusHandlers = [...component.matchAll(/onClick=\{\(\) => \{ onInputChange\(t\('workspace\.starterPrompt(?:Plan|Review|Summarize)'\)\); textareaRef\.current\?\.focus\(\); \}\}/g)];
  assert.equal(focusHandlers.length, 3, 'each card inserts its prompt and immediately restores focus to the composer');
});

function contrastRatio(foreground, background) {
  const luminance = (hex) => {
    const channels = hex.match(/[0-9a-f]{2}/gi).map((value) => parseInt(value, 16) / 255);
    const linear = channels.map((value) =>
      value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
    );
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
  };
  const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

test('starter-card Signal interactions meet contrast in light, Paper, and dark themes', () => {
  const light = styles.match(/:root,\s*:root\[data-theme="light"\]\s*\{([\s\S]*?)\n\}/)?.[1] ?? '';
  const manualDark = [...styles.matchAll(/:root\[data-theme="dark"\]\s*\{([\s\S]*?)\n\}/g)].at(-1)?.[1] ?? '';
  const systemDark = styles.match(/@media \(prefers-color-scheme: dark\)\s*\{\s*:root:not\(\[data-theme\]\)\s*\{([\s\S]*?)\n\s*\}/)?.[1] ?? '';
  const paper = [...styles.matchAll(/:root\[data-theme="paper"\]\s*\{([\s\S]*?)\n\}/g)].at(-1)?.[1] ?? '';

  assert.ok(light.includes('--signal: #C8F169;'), 'Light keeps the Signal brand token');
  assert.ok(light.includes('--signal-interactive: #526B1B;'), 'Light uses a readable interactive Signal shade');
  assert.ok(manualDark.includes('--signal: #C8F169;'));
  assert.ok(manualDark.includes('--signal-interactive: #C8F169;'), 'manual Dark keeps luminous Signal interactions');
  assert.ok(systemDark.includes('--signal: #C8F169;'));
  assert.ok(systemDark.includes('--signal-interactive: #C8F169;'), 'system Dark keeps luminous Signal interactions');
  assert.ok(paper.includes('--signal: #A98A3D;'), 'Paper keeps its warm Signal brand token');
  assert.ok(paper.includes('--signal-interactive: #71571B;'), 'Paper uses a readable warm interactive shade');

  assert.ok(contrastRatio('#526B1B', '#F3F0E8') >= 4.5, 'Light hover arrow and focus indicator exceed 4.5:1');
  assert.ok(contrastRatio('#71571B', '#F3ECDB') >= 4.5, 'Paper hover arrow and focus indicator exceed 4.5:1');
  assert.ok(contrastRatio('#C8F169', '#131315') >= 3, 'Dark focus indicator exceeds 3:1');
  assert.ok(styles.includes('color: var(--signal-interactive);'));
  assert.ok(styles.includes('outline: 2px solid var(--signal-interactive);'));
  assert.ok(styles.includes('border-color: var(--signal-interactive);'));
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
