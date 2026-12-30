import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import ts from 'typescript';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAIN = readFileSync(path.join(REPO, 'apps/desktop/src/main/main.ts'), 'utf8');
const VIEW = readFileSync(path.join(REPO, 'apps/desktop/src/renderer/components/EventStreamView.tsx'), 'utf8');
const APP = readFileSync(path.join(REPO, 'apps/desktop/src/renderer/App.tsx'), 'utf8');
const CSS = readFileSync(path.join(REPO, 'apps/desktop/src/renderer/components/EventStreamView.css'), 'utf8');
const EVAL_HARNESS = readFileSync(path.join(REPO, 'apps/desktop/src/renderer/components/EvalHarnessView.tsx'), 'utf8');
const PRESENTATION = readFileSync(path.join(REPO, 'apps/desktop/src/renderer/components/eventStreamPresentation.ts'), 'utf8');
const REDACTION = readFileSync(path.join(REPO, 'apps/desktop/src/renderer/components/runReplayRedaction.ts'), 'utf8');
const EVAL_OPTION_PRESENTATION = readFileSync(path.join(REPO, 'apps/desktop/src/renderer/components/evalRunOptionPresentation.ts'), 'utf8');
const WORKFLOW = readFileSync(path.join(REPO, '.github/workflows/ui-event-stream-evidence.yml'), 'utf8');
const SURFACE_TEST = readFileSync(path.join(REPO, 'tests/event-stream-workspace-v1.test.mjs'), 'utf8');
const CORE_STREAM = readFileSync(path.join(REPO, 'packages/core/src/observability/eventStream.ts'), 'utf8');
const compiled = ts.transpileModule(PRESENTATION, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const helperUrl = 'data:text/javascript;base64,' + Buffer.from(compiled).toString('base64');
const { eventPayloadPreview, eventStreamStatusAnnouncement, eventTone, formatEventTimestamp, sanitizeEventStreamBuckets } = await import(helperUrl);
const coreCompiled = ts.transpileModule(CORE_STREAM, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const coreUrl = 'data:text/javascript;base64,' + Buffer.from(coreCompiled).toString('base64');
const { parseEventStreamQuery } = await import(coreUrl);
const redactionBundle = await build({
  entryPoints: [path.join(REPO, 'apps/desktop/src/renderer/components/runReplayRedaction.ts')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  write: false,
});
const redactionUrl = 'data:text/javascript;base64,' + Buffer.from(redactionBundle.outputFiles[0].contents).toString('base64');
const { redactRunReplayPayload, redactRunReplayValue, REDACTED_RUN_REPLAY_VALUE } = await import(redactionUrl);
const evalOptionCompiled = ts.transpileModule(EVAL_OPTION_PRESENTATION, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const evalOptionUrl = 'data:text/javascript;base64,' + Buffer.from(evalOptionCompiled).toString('base64');
const { evalRunOptionTitle, evalRunOptionStatus } = await import(evalOptionUrl);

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

test('Event Stream is reachable through the production desktop app shell', () => {
  assert.ok(APP.includes("import EventStreamView from './components/EventStreamView';"));
  assert.ok(APP.includes("onOpenEventStream={() => setView('event-stream')}"));
  assert.ok(APP.includes("view === 'event-stream' ? ("));
  assert.ok(APP.includes('<div className="main">'));
  assert.ok(APP.includes("<EventStreamView onBack={() => setView('chat')} />"));
});

test('Existing read-only IPC contract, bounded result size and newest-first window stay intact', () => {
  assert.ok(VIEW.includes("'runlog:list'"));
  assert.ok(VIEW.includes("'runlog:event-stream'"));
  assert.ok(VIEW.includes("const RUNS_PAGE_SIZE = 6;"));
  assert.ok(VIEW.includes("const recentRuns = runs.slice(0, visibleRunCount);"));
  assert.ok(VIEW.includes("const visibleRuns = [...recentRuns, ...selectedRunsOutsidePage];"));
  assert.ok(VIEW.includes("const MAX_SELECTED_RUNS = 20;"));
  assert.ok(VIEW.includes("disabled={!selected && selectedRunIds.length >= MAX_SELECTED_RUNS}"));
  assert.ok(VIEW.includes("t('eventStream.selectionLimit'"));
  assert.ok(VIEW.includes('data-testid="event-stream-show-older-runs"'));
  assert.ok(VIEW.includes('data-testid="event-stream-show-fewer-runs"'));
  assert.ok(VIEW.includes("t('eventStream.runRange'"));
  assert.ok(VIEW.includes("t('eventStream.hiddenRunTitle'"));
  assert.ok(VIEW.includes("safeTitle === REDACTED_RUN_REPLAY_VALUE"));
  assert.ok(VIEW.includes("'readEventStream'"));
  assert.ok(VIEW.includes('limit: 500'));
  assert.ok(VIEW.includes('events.slice(-100).reverse()'));
  assert.ok(VIEW.includes('redactRunReplayPayload(event.payload)'), 'event payloads receive the same renderer credential redaction as Run Replay');
  assert.doesNotMatch(VIEW, /data-run-id=\{(?:run|event)\.runId\}/, 'internal run identifiers never enter DOM data attributes');
  assert.doesNotMatch(VIEW, /run\.runId\.slice|event\.runId\.slice/, 'internal run identifiers are never shortened and displayed');
  assert.ok(VIEW.includes("t('eventStream.unnamedRun')"), 'untitled runs use a localized, descriptive fallback');
  assert.ok(VIEW.includes('eventPayloadPreview(redactRunReplayPayload(event.payload))'));
  assert.ok(VIEW.includes("import { REDACTED_RUN_REPLAY_VALUE, redactRunReplayPayload, redactRunReplayValue } from './runReplayRedaction';"));
  assert.ok(VIEW.includes('const safeTitle = redactRunReplayValue(title);'), 'run titles are passed through credential redaction');
  assert.ok(VIEW.includes('runTitleLabel(t, run.title)'), 'redacted run titles use a localized display label');
  assert.match(VIEW, /type="search"\s+maxLength=\{256\}/, 'renderer search length is bounded to the main IPC contract');
  assert.ok(EVAL_HARNESS.includes("import { redactRunReplayValue } from './runReplayRedaction';"));
  assert.ok(EVAL_HARNESS.includes("import { evalRunOptionStatus, evalRunOptionTitle } from './evalRunOptionPresentation';"));
  assert.ok(EVAL_HARNESS.includes('evalRunOptionTitle(t, r.title, redactRunReplayValue)'), 'Eval Harness run title choices use the shared redaction helper');
  assert.ok(EVAL_HARNESS.includes('evalRunOptionStatus(t, r.status)'), 'Eval Harness run status enums are localized before rendering');
  assert.ok(VIEW.includes("t('eventStream.errorsShort')"), 'per-bucket errors remain visibly counted');
  assert.match(CSS, /\.event-stream-bucket__error-count\s*\{[^}]*color:\s*var\(--text\)/s, 'per-bucket error text uses the high-contrast foreground token');
  assert.match(CSS, /\.event-stream-bucket__error-count\s*\{[^}]*text-decoration-color:\s*var\(--danger\)/s, 'danger remains a non-text decorative cue');
  assert.doesNotMatch(VIEW, /setError\(\(err as Error\)\.message/);
});

test('Eval Harness run options localize status and safely fall back for blank titles', () => {
  const messages = {
    'runlog.untitledRun': 'Untitled run',
    'runlog.status.running': 'Running',
    'runlog.status.paused': 'Paused',
    'runlog.status.completed': 'Completed',
    'runlog.status.failed': 'Failed',
    'runlog.status.aborted': 'Aborted',
    'runlog.status.forked': 'Forked',
    'runlog.status.unknown': 'Unknown status',
  };
  const t = (key) => messages[key] ?? 'missing:' + key;

  assert.equal(evalRunOptionTitle(t, undefined, redactRunReplayValue), 'Untitled run');
  assert.equal(evalRunOptionTitle(t, ' ' + String.fromCharCode(9, 10) + ' ', redactRunReplayValue), 'Untitled run');
  assert.equal(evalRunOptionTitle(t, '  Harbor acceptance  ', redactRunReplayValue), 'Harbor acceptance');
  assert.equal(evalRunOptionTitle(t, 'Bearer secret-access-token', redactRunReplayValue), REDACTED_RUN_REPLAY_VALUE);
  assert.equal(evalRunOptionTitle(t, 'A title', () => ' ' + String.fromCharCode(9) + ' '), 'Untitled run');

  for (const [status, label] of [
    ['running', 'Running'],
    ['paused', 'Paused'],
    ['completed', 'Completed'],
    ['failed', 'Failed'],
    ['aborted', 'Aborted'],
    ['forked', 'Forked'],
  ]) assert.equal(evalRunOptionStatus(t, status), label);
  assert.equal(evalRunOptionStatus(t, 'future-status'), 'Unknown status');
  assert.ok(EVAL_OPTION_PRESENTATION.includes("t('runlog.untitledRun')"));
  assert.ok(EVAL_OPTION_PRESENTATION.includes("t('runlog.status.unknown')"));
});

test('Main-process Event Stream IPC validates the parsed request before coordinator access', () => {
  const start = MAIN.indexOf("registerMainWindowIpcHandler('runlog:event-stream'");
  const end = MAIN.indexOf("  // v0.15 (L5 audit)", start);
  assert.ok(start >= 0 && end > start, 'event-stream main handler is present');
  const handler = MAIN.slice(start, end);
  const parseAt = handler.indexOf('parseEventStreamQuery(payload)');
  const coordinatorAt = handler.indexOf('getCoordinator().listRunLogs()');
  assert.ok(parseAt >= 0 && coordinatorAt > parseAt, 'IPC input is validated before coordinator or run-log access');
  assert.match(handler, /if \(!query\) return emptyResult\(\)/);
  assert.ok(handler.includes('query.hasRunFilter'));
  assert.ok(handler.includes('query.runIds'));
  assert.ok(handler.includes('query.limit'));
  assert.ok(MAIN.includes('  parseEventStreamQuery,'), 'main imports the pure query parser from core');
});

test('Event Stream query parser rejects malformed and oversized IPC payloads by behavior', () => {
  assert.deepEqual(parseEventStreamQuery(undefined), {
    runIds: [], hasRunFilter: false, limit: 500,
  });
  assert.deepEqual(parseEventStreamQuery({
    runIds: ['run-a', 'run-a', 'run-b'],
    types: ['run.started', 'tool.call'],
    fromAt: '2026-12-26T00:00:00.000Z',
    toAt: '2026-12-27T00:00:00.000Z',
    text: 'safe search',
    limit: 900,
  }), {
    runIds: ['run-a', 'run-b'], hasRunFilter: true,
    types: ['run.started', 'tool.call'],
    fromAt: '2026-12-26T00:00:00.000Z', toAt: '2026-12-27T00:00:00.000Z',
    text: 'safe search', limit: 500,
  });
  assert.equal(parseEventStreamQuery({ limit: -4 })?.limit, 0);
  assert.equal(parseEventStreamQuery({ types: ['event.redacted'] })?.types?.[0], 'event.redacted');
  for (const invalid of [
    42, [], { runIds: 'run-a' }, { types: 'tool.call' },
    { runIds: ['run-a', 7] }, { runIds: ['   '] }, { runIds: new Array(81).fill('run-a') },
    { runIds: new Array(1) }, { types: ['not.a.real.event'] },
    { types: new Array(129).fill('run.started') }, { text: 7 }, { text: 'x'.repeat(257) },
    { fromAt: 'not-a-date' }, { fromAt: '' }, { fromAt: null }, { toAt: null }, { toAt: ' '.repeat(1) }, { limit: '500' }, { limit: Number.POSITIVE_INFINITY },
  ]) assert.equal(parseEventStreamQuery(invalid), null, 'invalid IPC query is rejected: ' + String(JSON.stringify(invalid)));
});

test('Event Stream evidence workflow includes main, core and locale trigger paths', () => {
  for (const path of [
    'apps/desktop/src/main/main.ts',
    'apps/desktop/src/main/preload.ts',
    'apps/desktop/src/renderer/i18n/locales/*.json',
    'apps/desktop/src/renderer/components/runReplayRedaction.ts',
    'apps/desktop/src/renderer/components/evalRunOptionPresentation.ts',
    'packages/core/src/observability/eventStream.ts',
    'packages/core/src/observability/index.ts',
    'packages/core/src/index.ts',
    'tests/observability-v103.test.mjs',
    '.github/workflows/ui-event-stream-evidence.yml',
  ]) assert.ok(WORKFLOW.includes(path), 'Event Stream workflow must trigger for ' + path);
});

test('Core Event Stream query sorts cross-run events by timestamp and bounds string arrays', () => {
  const source = readFileSync(path.join(REPO, 'packages/core/src/observability/eventStream.ts'), 'utf8');
  assert.match(source, /export function boundedUniqueStrings\(/);
  assert.match(source, /const scanLimit = Math\.min\(value\.length, maxItems \* 4\)/);
  assert.match(source, /Date\.parse\(a\.at\)/);
  assert.match(source, /Date\.parse\(b\.at\)/);
  assert.match(source, /Sequence numbers are local to each run/);
});

test('Run and stream loaders discard stale responses and invalidate on cleanup', () => {
  assert.match(VIEW, /const SEARCH_DEBOUNCE_MS = 250/);
  assert.match(VIEW, /window\.setTimeout\(\(\) => setSettledText\(text\), SEARCH_DEBOUNCE_MS\)/);
  assert.match(VIEW, /\[selectedRunIds, typeFilter, settledText, t\]/);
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
  const validBucket = { at: 60_000, count: 3, errors: 1 };
  assert.deepEqual(sanitizeEventStreamBuckets([
    validBucket,
    { at: Number.NaN, count: 1, errors: 0 },
    { at: Number.MAX_SAFE_INTEGER, count: 1, errors: 0 },
    { at: 120_000, count: -1, errors: 0 },
    { at: 180_000, count: 1.5, errors: 0 },
    { at: 240_000, count: 1, errors: 2 },
    { at: 'not-a-time', count: 1, errors: 0 },
  ]), [validBucket], 'only unique, representable, internally consistent buckets reach Date rendering');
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
    'eventStream.unnamedRun',
    'eventStream.status.failed', 'eventStream.status.aborted', 'eventStream.status.forked',
    'runlog.untitledRun', 'runlog.status.running', 'runlog.status.paused',
    'runlog.status.completed', 'runlog.status.failed', 'runlog.status.aborted',
    'runlog.status.forked', 'runlog.status.unknown',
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

test('Event Stream live announcement reports loading and localized settled metrics without run identifiers', () => {
  const translate = (key) => key;
  assert.equal(eventStreamStatusAnnouncement(true, null, 'en', translate), 'marketplace.loading');
  assert.equal(eventStreamStatusAnnouncement(false, null, 'en', translate), '');
  assert.equal(
    eventStreamStatusAnnouncement(false, {
      total: 12, runs: 3, errors: 2, toolCalls: 4, tokensUsed: 9000,
    }, 'en', translate),
    'eventStream.eventsLabel: 12. eventStream.runsLabel: 3. eventStream.errorsLabel: 2. eventStream.toolCallsLabel: 4. eventStream.tokensLabel: 9,000',
  );
});

test('Event Stream measures and captures the overview-to-result spacing for desktop, phone, event and empty states', () => {
  assert.ok(SURFACE_TEST.includes('overviewToResultGapPx'), 'real Electron harness measures the rendered overview-to-result gap');
  assert.ok(SURFACE_TEST.includes('getComputedStyle(data)'), 'measurement reads the browser-computed result wrapper style');
  assert.ok(SURFACE_TEST.includes("expectedResult: 'events'"), 'the event-card layout is captured');
  assert.ok(SURFACE_TEST.includes("expectedResult: 'empty'"), 'the empty-state layout is captured');
  for (const file of [
    'event-stream-desktop-1440x900.png',
    'event-stream-phone-390x844.png',
    'event-stream-empty-desktop-1440x900.png',
    'event-stream-empty-phone-390x844.png',
  ]) assert.ok(WORKFLOW.includes(file) || SURFACE_TEST.includes(file), 'spacing evidence capture is present: ' + file);
  assert.match(WORKFLOW, /overviewToEventsSpacingDesktop/);
  assert.match(WORKFLOW, /overviewToEventsSpacingPhone/);
  assert.match(WORKFLOW, /overviewToEmptySpacingDesktop/);
  assert.match(WORKFLOW, /overviewToEmptySpacingPhone/);
});

test('Event Stream mounts a persistent live region and marks only retained result content busy', () => {
  const source = ts.createSourceFile(
    'EventStreamView.tsx',
    VIEW,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  assert.equal(source.parseDiagnostics.length, 0, 'Event Stream JSX parses without diagnostics');

  function descendants(root) {
    const nodes = [];
    const visit = (node) => {
      nodes.push(node);
      ts.forEachChild(node, visit);
    };
    visit(root);
    return nodes;
  }
  function tagName(node) {
    if (ts.isJsxElement(node)) return node.openingElement.tagName.getText(source);
    if (ts.isJsxSelfClosingElement(node)) return node.tagName.getText(source);
    return '';
  }
  function attributes(node) {
    if (ts.isJsxElement(node)) return node.openingElement.attributes.properties;
    if (ts.isJsxSelfClosingElement(node)) return node.attributes.properties;
    return [];
  }
  function attribute(node, name) {
    return attributes(node).find((item) =>
      ts.isJsxAttribute(item) && item.name.getText(source) === name
    );
  }
  function stringAttribute(node, name) {
    const item = attribute(node, name);
    return item && item.initializer && ts.isStringLiteral(item.initializer)
      ? item.initializer.text
      : undefined;
  }
  function attributeExpression(node, name) {
    const item = attribute(node, name);
    return item && item.initializer && ts.isJsxExpression(item.initializer)
      ? item.initializer.expression
      : undefined;
  }
  function hasIdentifier(node, name) {
    return Boolean(node) && descendants(node).some((child) =>
      ts.isIdentifier(child) && child.text === name
    );
  }
  function hasClass(node, tag, className) {
    return ts.isJsxElement(node) && tagName(node) === tag &&
      stringAttribute(node, 'className') === className;
  }
  function containsNode(root, target) {
    return descendants(root).includes(target);
  }

  const allNodes = descendants(source);
  const main = allNodes.find((node) =>
    ts.isJsxElement(node) && tagName(node) === 'main' &&
    (stringAttribute(node, 'className') || '').split(' ').includes('event-stream-view')
  );
  assert.ok(main, 'Event Stream main landmark exists');

  const announcement = main.children.find((node) =>
    hasClass(node, 'p', 'event-stream-announcement')
  );
  assert.ok(announcement, 'live region is a direct, unconditional child of main');
  assert.equal(stringAttribute(announcement, 'role'), 'status');
  assert.equal(stringAttribute(announcement, 'aria-live'), 'polite');
  assert.equal(stringAttribute(announcement, 'aria-atomic'), 'true');
  const announcementExpression = announcement.children.find(ts.isJsxExpression);
  assert.ok(announcementExpression && hasIdentifier(announcementExpression.expression, 'statusAnnouncement'));

  const busyRegion = allNodes.find((node) => hasClass(node, 'div', 'event-stream-data'));
  assert.match(
    CSS,
    /\.event-stream-data\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*column;[^}]*gap:\s*18px;/s,
    'the summary and empty/event result share an explicit 18px desktop column gap',
  );
  assert.match(
    CSS,
    /@media\s*\(max-width:\s*600px\)[\s\S]*?\.event-stream-data\s*\{[^}]*gap:\s*13px;/,
    'the inner result gap follows the 13px phone layout token',
  );
  assert.ok(busyRegion, 'result region exists');
  assert.equal(containsNode(busyRegion, announcement), false, 'the stable announcer is outside the busy result subtree');
  assert.equal(hasIdentifier(attributeExpression(busyRegion, 'aria-busy'), 'loading'), true);
  const liveRegions = allNodes.filter((node) => ts.isJsxElement(node) && attribute(node, 'aria-live'));
  assert.equal(liveRegions.length, 1, 'there is one explicit polite live region');
  const statusRegions = allNodes.filter((node) =>
    (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) &&
    stringAttribute(node, 'role') === 'status'
  );
  assert.equal(statusRegions.length, 1, 'the persistent announcer is the only status role in Event Stream');
  const visibleLoading = allNodes.find((node) => hasClass(node, 'p', 'event-stream-feedback'));
  assert.ok(visibleLoading && containsNode(main, visibleLoading), 'visual loading feedback remains available inside main');
  assert.equal(stringAttribute(visibleLoading, 'aria-hidden'), 'true', 'visual feedback does not duplicate the live announcement');
  assert.ok(CSS.includes('.event-stream-announcement {') && CSS.includes('clip-path: inset(50%)'), 'the persistent announcer remains visually hidden but exposed to assistive technology');
  const busyMount = main.children.find((node) =>
    ts.isJsxExpression(node) && containsNode(node, busyRegion)
  );
  assert.ok(busyMount && busyMount.expression, 'busy results mount only under a content condition');
  assert.equal(ts.isBinaryExpression(busyMount.expression), true);
  assert.equal(busyMount.expression.operatorToken.kind, ts.SyntaxKind.AmpersandAmpersandToken);
  const busyVisibilityCondition = busyMount.expression.left;
  assert.equal(hasIdentifier(busyVisibilityCondition, 'summary'), true);
  assert.equal(hasIdentifier(busyVisibilityCondition, 'error'), true);
  assert.equal(hasIdentifier(busyVisibilityCondition, 'loading'), false);
  assert.equal(
    allNodes.filter((node) => ts.isJsxAttribute(node) && node.name.getText(source) === 'aria-busy').length,
    1,
    'aria-busy is confined to the actual result container',
  );

  const busyNodes = descendants(busyRegion);
  const overview = busyRegion.children.find((node) =>
    hasClass(node, 'section', 'event-stream-overview')
  );
  const emptyState = busyNodes.find((node) => hasClass(node, 'div', 'event-stream-empty'));
  const eventsSection = busyNodes.find((node) => hasClass(node, 'section', 'event-stream-events'));
  assert.ok(overview, 'settled summary stays inside the busy result region');
  assert.ok(emptyState, 'empty results stay inside the busy result region');
  assert.ok(eventsSection, 'event list stays inside the busy result region');

  for (const resultNode of [emptyState, eventsSection]) {
    const condition = busyRegion.children.find((node) =>
      ts.isJsxExpression(node) && containsNode(node, resultNode)
    );
    assert.ok(condition && condition.expression, 'result content has an explicit visibility condition');
    assert.equal(hasIdentifier(condition.expression, 'loading'), false,
      'previous result content remains mounted while a refresh is busy');
  }

  const errorAlert = allNodes.find((node) =>
    ts.isJsxElement(node) && stringAttribute(node, 'role') === 'alert'
  );
  assert.ok(errorAlert && containsNode(main, errorAlert), 'error alert remains independently exposed inside main');
  assert.equal(containsNode(busyRegion, errorAlert), false, 'error alert stays outside aria-busy');
});
