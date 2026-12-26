import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import ts from 'typescript';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VIEW = readFileSync(path.join(REPO, 'apps/desktop/src/renderer/components/EventStreamView.tsx'), 'utf8');
const CSS = readFileSync(path.join(REPO, 'apps/desktop/src/renderer/components/EventStreamView.css'), 'utf8');
const PRESENTATION = readFileSync(path.join(REPO, 'apps/desktop/src/renderer/components/eventStreamPresentation.ts'), 'utf8');
const REDACTION = readFileSync(path.join(REPO, 'apps/desktop/src/renderer/components/runReplayRedaction.ts'), 'utf8');
const compiled = ts.transpileModule(PRESENTATION, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const helperUrl = 'data:text/javascript;base64,' + Buffer.from(compiled).toString('base64');
const { eventPayloadPreview, eventTone, formatEventTimestamp } = await import(helperUrl);
const redactionCompiled = ts.transpileModule(REDACTION, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const redactionUrl = 'data:text/javascript;base64,' + Buffer.from(redactionCompiled).toString('base64');
const { redactRunReplayPayload } = await import(redactionUrl);

test('Event Stream is a scoped, accessible production route', () => {
  assert.ok(VIEW.includes("import './EventStreamView.css'"));
  assert.ok(VIEW.includes('className="panel event-stream-view" data-testid="event-stream-view" aria-labelledby="event-stream-title"'));
  assert.ok(VIEW.includes('<main'));
  assert.ok(VIEW.includes('export default function EventStreamView('));
  assert.doesNotMatch(VIEW, /export default function runStatusLabel/);
  assert.ok(VIEW.includes('<header className="event-stream-header">'));
  assert.ok(VIEW.includes('data-testid="event-stream-event-list"'));
  assert.ok(VIEW.includes('data-testid="event-stream-event"'));
  assert.ok(VIEW.includes('aria-pressed={selected}'));
  assert.ok(VIEW.includes('role="group" aria-label={t(\'eventStream.runs\')}'));
  assert.ok(VIEW.includes('role="status"'));
  assert.ok(VIEW.includes('role="alert"'));
  assert.ok(VIEW.includes('aria-label={t(\'eventStream.textPlaceholder\')}'));
  assert.ok(VIEW.includes('aria-label={t(\'eventStream.typeLabel\')}'));
  assert.ok(VIEW.includes('role="img"'));
  assert.ok(VIEW.includes('<time dateTime={event.at}>'));
});

test('Existing read-only IPC contract, bounded result size and newest-first window stay intact', () => {
  assert.ok(VIEW.includes("'runlog:list'"));
  assert.ok(VIEW.includes("'runlog:event-stream'"));
  assert.ok(VIEW.includes("'readEventStream'"));
  assert.ok(VIEW.includes('limit: 500'));
  assert.ok(VIEW.includes('events.slice(-100).reverse()'));
  assert.ok(VIEW.includes('redactRunReplayPayload(event.payload)'), 'event payloads receive the same renderer credential redaction as Run Replay');
  assert.ok(VIEW.includes('eventPayloadPreview(redactRunReplayPayload(event.payload))'));
  assert.ok(VIEW.includes("t('eventStream.errorsShort')"), 'per-bucket errors remain visibly counted');
  assert.match(CSS, /\.event-stream-bucket__error-count\s*\{[^}]*color:\s*var\(--text\)/s, 'per-bucket error text uses the high-contrast foreground token');
  assert.match(CSS, /\.event-stream-bucket__error-count\s*\{[^}]*text-decoration-color:\s*var\(--danger\)/s, 'danger remains a non-text decorative cue');
  assert.doesNotMatch(VIEW, /setError\(\(err as Error\)\.message/);
});

test('Run and stream loaders discard stale responses and invalidate on cleanup', () => {
  assert.match(VIEW, /const runsRequestId = useRef\(0\)/);
  assert.match(VIEW, /const streamRequestId = useRef\(0\)/);
  assert.match(VIEW, /const requestId = \+\+runsRequestId\.current/);
  assert.match(VIEW, /requestId !== runsRequestId\.current/);
  assert.match(VIEW, /const requestId = \+\+streamRequestId\.current/);
  assert.match(VIEW, /if \(requestId !== streamRequestId\.current\) return;/);
  assert.match(VIEW, /streamRequestId\.current \+= 1/);
  assert.match(VIEW, /if \(requestId === streamRequestId\.current\) setLoading\(false\)/);
  assert.ok(VIEW.includes('useLocale'));
  assert.ok(VIEW.includes('runStatusLabel(t, run.status)'));
});

test('Event Stream payload previews redact credentials and internal run identifiers', () => {
  const raw = {
    text: 'A safe summary remains visible.',
    apiKey: 'sk-live-1234567890abcdef',
    authorization: 'Bearer secret-access-token',
    repository: 'https://alice:private-password@example.test/repo.git',
    jwt: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyIn0.signaturepayload',
    runId: 'internal-run-identifier',
    run_id: 'internal-snake-run-identifier',
    bot_id: 'internal-bot-identifier',
    nested: {
      sessionId: 'internal-session-identifier',
      session_id: 'internal-snake-session-identifier',
      parentRunId: 'internal-parent-identifier',
      parent_run_id: 'internal-snake-parent-identifier',
      childRunId: 'internal-child-identifier',
      'child-run-id': 'internal-hyphen-child-identifier',
      other_run_id: 'internal-other-run-identifier',
      output: 'token=another-secret-value',
    },
  };
  const safe = redactRunReplayPayload(raw);
  const serialized = JSON.stringify(safe);
  for (const secret of [
    'sk-live-1234567890abcdef',
    'secret-access-token',
    'alice:private-password',
    'eyJhbGciOiJIUzI1NiJ9',
    'internal-run-identifier',
    'internal-session-identifier',
    'internal-parent-identifier',
    'internal-snake-run-identifier',
    'internal-bot-identifier',
    'internal-snake-session-identifier',
    'internal-snake-parent-identifier',
    'internal-child-identifier',
    'internal-hyphen-child-identifier',
    'internal-other-run-identifier',
    'another-secret-value',
  ]) {
    assert.equal(serialized.includes(secret), false, 'sensitive value remains in Event Stream payload: ' + secret);
  }
  assert.equal(safe.text, 'A safe summary remains visible.');
  assert.equal(Object.hasOwn(safe, 'runId'), false);
  assert.equal(Object.hasOwn(safe, 'run_id'), false);
  assert.equal(Object.hasOwn(safe, 'bot_id'), false);
  assert.equal(Object.hasOwn(safe.nested, 'sessionId'), false);
  assert.equal(Object.hasOwn(safe.nested, 'session_id'), false);
  assert.equal(Object.hasOwn(safe.nested, 'parentRunId'), false);
  assert.equal(Object.hasOwn(safe.nested, 'parent_run_id'), false);
  assert.equal(Object.hasOwn(safe.nested, 'childRunId'), false);
  assert.equal(Object.hasOwn(safe.nested, 'child-run-id'), false);
  assert.equal(Object.hasOwn(safe.nested, 'other_run_id'), false);
});

test('Presentation helpers classify event tone, format locale time and bound payload previews', () => {
  assert.equal(eventTone('run.failed'), 'danger');
  assert.equal(eventTone('compile.error'), 'danger');
  assert.equal(eventTone('approval.request'), 'warning');
  assert.equal(eventTone('run.paused'), 'warning');
  assert.equal(eventTone('run.completed'), 'success');
  assert.equal(eventTone('tool.call'), 'neutral');
  const payload = eventPayloadPreview({ text: 'x'.repeat(400) }, 40);
  assert.equal(payload.length, 40);
  assert.ok(payload.endsWith('…'));
  assert.equal(eventPayloadPreview({ safe: 'ordinary' }), '{"safe":"ordinary"}');
  assert.equal(formatEventTimestamp('en', 'not-a-date'), '—');
  assert.ok(formatEventTimestamp('en', '2026-12-26T06:00:00.000Z').length > 0);
});

test('Obsidian, Paper and Signal styling uses theme tokens and responsive layouts', () => {
  for (const token of ['--text', '--text-dim', '--bg-panel', '--surface-muted', '--surface-hover', '--border', '--signal', '--warn', '--danger', '--ok', '--accent']) {
    assert.ok(CSS.includes('var(' + token + ')'), 'missing theme token ' + token);
  }
  assert.match(CSS, /@media\s*\(max-width:\s*960px\)/);
  assert.match(CSS, /@media\s*\(max-width:\s*600px\)/);
  assert.match(CSS, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(CSS, /@media\s*\(forced-colors:\s*active\)/);
  assert.match(CSS, /outline:\s*2px solid Highlight/);
  assert.doesNotMatch(CSS, /#[0-9a-f]{3,8}\b/i);
  assert.doesNotMatch(VIEW, /#[0-9a-f]{3,8}\b/i);
});

function parseThemeTokens(css) {
  const blocks = [...css.matchAll(/(:root(?:[^{]*)?)\s*\{([^{}]*)\}/g)];
  const base = blocks.find((match) => match[1].trim() === ':root');
  assert.ok(base, 'base theme tokens exist');
  const read = (body) => Object.fromEntries(
    [...body.matchAll(/(--[\w-]+)\s*:\s*(#[0-9a-f]{6})\s*;/gi)]
      .map((match) => [match[1], match[2]]),
  );
  const baseTokens = read(base[2]);
  return blocks.map((match) => ({
    selector: match[1].trim(),
    tokens: { ...baseTokens, ...read(match[2]) },
  }));
}

function relativeLuminance(hex) {
  const channels = [1, 3, 5].map((offset) => {
    const value = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(foreground, background) {
  const a = relativeLuminance(foreground);
  const b = relativeLuminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

test('Secondary labels meet WCAG AA contrast on the actual bundled theme surfaces', () => {
  const themeCss = readFileSync(path.join(REPO, 'apps/desktop/src/renderer/styles.css'), 'utf8');
  const themes = parseThemeTokens(themeCss);
  assert.ok(themes.length >= 5, 'base, Light, Dark, system Dark and Paper selectors are inspected');
  for (const { selector, tokens } of themes) {
    for (const foregroundToken of ['--text-dim', '--text']) {
      const foreground = tokens[foregroundToken];
      for (const backgroundToken of ['--surface-muted', '--bg-panel']) {
        const background = tokens[backgroundToken];
        if (!foreground || !background) continue;
        const ratio = contrastRatio(foreground, background);
        assert.ok(ratio >= 4.5, selector + ' ' + foregroundToken + ' on ' + backgroundToken + ': ' + ratio.toFixed(2) + ':1 is below 4.5:1');
      }
    }
  }
});

test('Every Event Stream label key exists in all six shipped locales', () => {
  const keys = [
    'eventStream.title', 'eventStream.subtitle', 'eventStream.textPlaceholder',
    'eventStream.typeLabel', 'eventStream.typeAll', 'eventStream.runs',
    'eventStream.allRuns', 'eventStream.loadError', 'eventStream.noEvents',
    'eventStream.total', 'eventStream.runsCount', 'eventStream.errors',
    'eventStream.errorsShort', 'eventStream.toolCalls', 'eventStream.tokens',
    'eventStream.activityLabel', 'eventStream.eventsLabel', 'eventStream.runsLabel',
    'eventStream.errorsLabel', 'eventStream.toolCallsLabel', 'eventStream.tokensLabel',
    'eventStream.status.running', 'eventStream.status.paused', 'eventStream.status.completed',
    'eventStream.status.failed', 'eventStream.status.aborted', 'eventStream.status.forked',
    'marketplace.back', 'fleet.refresh', 'marketplace.loading',
  ];
  for (const locale of ['en', 'es', 'fr', 'ja', 'vi', 'zh']) {
    const messages = JSON.parse(readFileSync(
      path.join(REPO, 'apps/desktop/src/renderer/i18n/locales/' + locale + '.json'),
      'utf8',
    ));
    for (const key of keys) {
      assert.equal(typeof messages[key], 'string', locale + ' is missing ' + key);
      assert.ok(messages[key].trim().length > 0, locale + ' has an empty ' + key);
    }
  }
});


test('Event Stream announces loading and filtered summaries outside/inside the busy results boundary', () => {
  const loadingIndex = VIEW.indexOf('className="event-stream-feedback"');
  const errorIndex = VIEW.indexOf('className="event-stream-feedback event-stream-feedback--error"');
  const dataStart = VIEW.indexOf('className="event-stream-data"');
  const summaryIndex = VIEW.indexOf('className="event-stream-overview"');
  const metricsIndex = VIEW.indexOf('className="event-stream-metrics"');
  const eventsIndex = VIEW.indexOf('className="event-stream-events"');
  assert.match(VIEW, /className="event-stream-feedback" role="status" aria-live="polite" aria-atomic="true"/);
  assert.match(VIEW, /className="event-stream-feedback event-stream-feedback--error" role="alert"/);
  assert.match(VIEW, /className="event-stream-data" aria-busy=\{loading\}/);
  assert.match(VIEW, /className="event-stream-metrics" role="status" aria-live="polite" aria-atomic="true"/);
  assert.ok(loadingIndex >= 0 && errorIndex > loadingIndex, 'loading and error status regions stay outside the results boundary');
  assert.ok(dataStart > errorIndex && dataStart < summaryIndex, 'the busy boundary begins after the error alert and before settled data');
  assert.ok(metricsIndex > dataStart && eventsIndex > dataStart, 'summary and event list are inside the busy results boundary');
  assert.match(CSS, /\.event-stream-event\s*\{[^}]*background:\s*var\(--bg-panel\)/s, 'the dedicated stylesheet retains event-card styling');
});
