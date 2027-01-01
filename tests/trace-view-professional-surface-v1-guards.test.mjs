import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VIEW = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/TraceView.tsx'),
  'utf8',
);
const STYLES = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/TraceView.css'),
  'utf8',
);
const REDACTION = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/traceErrorRedaction.ts'),
  'utf8',
);

test('Trace Inspector owns a scoped, testable route shell', () => {
  assert.ok(VIEW.includes("import './TraceView.css'"));
  assert.ok(VIEW.includes('className="panel trace-view" data-testid="trace-view" aria-labelledby="trace-view-title"'));
  assert.ok(VIEW.includes('<main'));
  assert.ok(VIEW.includes('<h2 id="trace-view-title" className="trace-view__title">'));
  assert.ok(VIEW.includes('className="trace-view__header"'));
  assert.ok(VIEW.includes('className="trace-view__title"'));
  assert.match(STYLES, /\.trace-view\s*\{/);
  assert.doesNotMatch(STYLES, /(^|[\n}])\s*\.panel\s*\{/);
});

test('Trace list and span detail use responsive cards and stable semantics', () => {
  assert.ok(VIEW.includes('className="task-list trace-list"'));
  assert.ok(VIEW.includes('className="trace-list__button"'));
  assert.ok(VIEW.includes('className="task-list trace-span-list"'));
  assert.ok(VIEW.includes('className="trace-span"'));
  assert.ok(VIEW.includes('className="trace-timeline"'));
  assert.ok(VIEW.includes('role="img"'));
  assert.ok(VIEW.includes("aria-label={t('trace.timelineBarLabel'"));
  assert.ok(VIEW.includes('formatMs(t, offset)'));
  assert.ok(VIEW.includes('formatMs(t, span.durationMs)'));
  assert.match(STYLES, /grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(STYLES, /@media\s*\(max-width:\s*960px\)/);
  assert.match(STYLES, /@media\s*\(max-width:\s*600px\)/);
  assert.match(STYLES, /grid-template-columns:\s*minmax\(0,\s*1fr\)/);
});

test('Trace span kinds and run statuses use current theme tokens instead of fixed colour literals', () => {
  assert.ok(VIEW.includes('trace-kind-badge trace-kind--${span.kind}'));
  assert.ok(VIEW.includes('spanKindLabel(t, kind)'), 'span kinds use localized labels');
  assert.ok(VIEW.includes('spanKindLabel(t, span.kind)'), 'detail kind labels are localized');
  assert.ok(VIEW.includes('traceStatusLabel(t, tr.status)'), 'unknown run status is localized');
  assert.ok(VIEW.includes("return t('trace.status.unknown')"), 'unknown span status has a localized fallback');
  assert.doesNotMatch(VIEW, /default:\\s*return status/);
  assert.ok(STYLES.includes('.trace-kind--router'), 'router spans have a theme-token colour');
  assert.ok(VIEW.includes('trace-timeline__bar trace-kind--${span.kind}'));
  assert.ok(VIEW.includes('trace-span__status--${span.status}'));
  for (const token of ['--accent', '--signal', '--warn', '--focus-ring', '--ok', '--danger']) {
    assert.ok(STYLES.includes(`var(${token})`), `missing theme token ${token}`);
  }
  assert.doesNotMatch(VIEW, /KIND_COLORS|#[0-9a-fA-F]{3,8}\b/);
  assert.doesNotMatch(STYLES, /#[0-9a-fA-F]{3,8}\b/);
});



test('Trace status text keeps theme contrast; semantic colours remain non-text accents', () => {
  assert.match(STYLES, /\.trace-span__status\s*\{[\s\S]*?background:\s*var\(--surface-muted\)[\s\S]*?color:\s*var\(--text\)/);
  assert.match(STYLES, /border-left:\s*3px solid var\(--trace-status-color, var\(--border\)\)/);
  for (const token of ['--ok', '--danger', '--warn', '--signal']) {
    assert.match(STYLES, new RegExp(`\\.trace-span__status--[a-z]+\\s*\\{\\s*--trace-status-color:\\s*var\\(${token}\\);`));
  }
  assert.doesNotMatch(STYLES, /\.trace-span__status--(?:ok|error|blocked|running)\s*\{\s*color:\s*var\(--(?:ok|danger|warn|signal)\)/);
});


test('Trace list and detail loading use one persistent polite live region', () => {
  assert.equal((VIEW.match(/role="status"/g) ?? []).length, 1, 'one persistent status region serves list and detail loading');
  assert.match(VIEW, /<p className="trace-view__loading-announcement" role="status" aria-live="polite" aria-atomic="true" data-testid="trace-loading-announcement">\\s*\\{loadingAnnouncement\\}\\s*<\\/p>/);
  assert.match(VIEW, /const \\[loadingAnnouncement, setLoadingAnnouncement\\] = useState\\(''\\)/);
  assert.match(VIEW, /setLoadingAnnouncement\\(loading \\|\\| detailLoading \\? t\\('trace\\.loading'\\) : ''\\)/);
  assert.match(VIEW, /<p className="trace-view__loading" aria-hidden="true">\\{t\\('trace\\.loading'\\)\\}<\\/p>/);
  assert.match(STYLES, /\\.trace-view__loading-announcement\\s*\\{[^}]*position:\\s*absolute;[^}]*width:\\s*1px;[^}]*height:\\s*1px;[^}]*overflow:\\s*hidden;[^}]*clip:\\s*rect\\(0, 0, 0, 0\\);/);
});

test('Trace list and detail status labels retain strong text contrast on every theme', () => {
  assert.match(STYLES, /\.trace-view \.trace-list__heading \.badge\s*\{[\s\S]*?background:\s*var\(--surface-muted\)[\s\S]*?color:\s*var\(--text\)/);
  assert.match(STYLES, /\.trace-span__status\s*\{[\s\S]*?background:\s*var\(--surface-muted\)[\s\S]*?color:\s*var\(--text\)/);
  assert.match(STYLES, /border-left:\s*3px solid var\(--trace-status-color, var\(--border\)\)/);
  assert.doesNotMatch(STYLES, /\.trace-span__status--(?:ok|error|blocked|running)\s*\{\s*color:\s*var\(--(?:ok|danger|warn|signal)\)/);
  assert.doesNotMatch(STYLES, /\.trace-view \.trace-list__heading \.badge\.(?:done|failed|running)\s*\{\s*color:\s*var\(--(?:ok|danger|warn|signal)\)/);
});

test('Trace detail back navigation restores focus and visible focus meets the accent contrast token', () => {
  assert.ok(VIEW.includes('pendingListFocusTraceIdRef'));
  assert.ok(VIEW.includes('listButtonRefs.current.get(traceId)'));
  assert.ok(VIEW.includes('if (button?.isConnected) button.focus();'));
  assert.ok(VIEW.includes('pendingListFocusTraceIdRef.current = selected.traceId;'));
  assert.match(STYLES, /\.trace-list__button:focus-visible,[\s\S]*?outline:\s*2px solid var\(--accent\)/);
  assert.doesNotMatch(STYLES, /outline:\s*2px solid var\(--focus-ring\)/);
});

test('Trace labels are localized in all six bundled locales', () => {
  const keys = [
    'trace.run', 'trace.bot', 'trace.traceId',
    'trace.kind.llm', 'trace.kind.router', 'trace.kind.tool',
    'trace.kind.handoff', 'trace.kind.guardrail', 'trace.kind.approval', 'trace.kind.error',
    'trace.status.unknown', 'trace.redactedError', 'trace.duration.milliseconds', 'trace.duration.seconds', 'trace.timelineBarLabel',
  ];
  for (const locale of ['en', 'es', 'fr', 'ja', 'vi', 'zh']) {
    const messages = JSON.parse(readFileSync(
      path.join(REPO, `apps/desktop/src/renderer/i18n/locales/${locale}.json`),
      'utf8',
    ));
    for (const key of keys) {
      assert.equal(typeof messages[key], 'string', `${locale} is missing ${key}`);
      assert.ok(messages[key].trim().length > 0, `${locale} has an empty ${key}`);
    }
  }
});

test('Trace credential redaction uses localized copy for list, detail and span content', () => {
  assert.match(REDACTION, /redactedMessage = REDACTED_TRACE_ERROR/);
  assert.match(REDACTION, /return redactedMessage/);
  assert.equal(
    (VIEW.match(/redactTraceError\(e instanceof Error \? e\.message : t\('trace\.loadError'\), t\('trace\.redactedError'\)\)/g) ?? []).length,
    2,
    'list and detail load failures use the active locale',
  );
  for (const call of [
    "redactTraceError(span.inputSummary, t('trace.redactedError'))",
    "redactTraceError(span.outputSummary, t('trace.redactedError'))",
    "redactTraceError(span.error, t('trace.redactedError'))",
    "redactTraceError(String(value), t('trace.redactedError'))",
  ]) assert.ok(VIEW.includes(call), `missing localized redaction call: ${call}`);
  for (const locale of ['en', 'es', 'fr', 'ja', 'vi', 'zh']) {
    const messages = JSON.parse(readFileSync(
      path.join(REPO, `apps/desktop/src/renderer/i18n/locales/${locale}.json`),
      'utf8',
    ));
    assert.ok(messages['trace.redactedError']?.trim(), `${locale} has localized redaction copy`);
  }
});

test('Trace count and duration labels use natural Spanish and French wording', () => {
  const es = JSON.parse(readFileSync(path.join(REPO, 'apps/desktop/src/renderer/i18n/locales/es.json'), 'utf8'));
  const fr = JSON.parse(readFileSync(path.join(REPO, 'apps/desktop/src/renderer/i18n/locales/fr.json'), 'utf8'));
  assert.equal(es['trace.count'], '{count} trazas');
  assert.equal(es['trace.spanCount'], '{count} tramos');
  assert.equal(es['trace.totalTime'], 'tiempo total {time}');
  assert.equal(fr['trace.tokens'], '{count} jetons');
  assert.equal(fr['trace.spanCount'], '{count} segments');
  assert.equal(fr['trace.traceId'], 'Identifiant de trace');
  assert.equal(fr['trace.totalTime'], 'durée totale {time}');
});

test('Trace inspector preserves local trace IPC and visible loading/error semantics', () => {
  assert.ok(VIEW.includes("'traces:list'"));
  assert.ok(VIEW.includes("'traces:get'"));
  assert.ok(VIEW.includes('role="status"'));
  assert.ok(VIEW.includes('role="alert"'));
  assert.ok(VIEW.includes('className="trace-detail__summary"'));
  assert.ok(VIEW.includes('className="trace-span__attributes"'));
});

test('Trace inspector honours reduced-motion and forced-colors preferences', () => {
  assert.match(STYLES, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(STYLES, /@media\s*\(forced-colors:\s*active\)/);
  assert.match(STYLES, /border:\s*1px solid CanvasText/);
  assert.match(STYLES, /outline:\s*2px solid Highlight/);
});

test('real-Electron acceptance mounts the production component and captures both viewports', () => {
  const smoke = readFileSync(
    path.join(REPO, 'tests/trace-view-professional-surface-v1.test.mjs'),
    'utf8',
  );
  assert.ok(smoke.includes("import { readDevToolsPort } from './cdp-active-port.mjs'"));
  assert.ok(smoke.includes("'--remote-debugging-port=0'"));
  assert.ok(smoke.includes('TRACE_VIEW_EVIDENCE'));
  assert.ok(smoke.includes('trace-inspector-desktop-1440x900.png'));
  assert.ok(smoke.includes('trace-inspector-phone-390x844.png'));
  assert.ok(smoke.includes('async function waitFor'));
});


test('Trace timestamps follow the selected app locale instead of the host default', () => {
  assert.match(VIEW, /import \{ useLocale, useT \} from '\.\.\/i18n\/useT'/);
  assert.match(VIEW, /const locale = useLocale\(\)/);
  assert.match(VIEW, /function formatTime\(locale: string, epochMs: number\)/);
  assert.match(VIEW, /new Intl\.DateTimeFormat\(locale, \{ dateStyle: 'medium', timeStyle: 'short' \}\)/);
  assert.doesNotMatch(VIEW, /new Date\(epochMs\)\.toLocaleString\(\)/);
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

test('Trace secondary text meets WCAG AA contrast against each bundled theme surface', () => {
  const themeCss = readFileSync(path.join(REPO, 'apps/desktop/src/renderer/styles.css'), 'utf8');
  const themes = parseThemeTokens(themeCss);
  assert.ok(themes.length >= 4, 'default, system-dark, manual-dark and Paper themes are inspected');
  for (const { selector, tokens } of themes) {
    const foreground = tokens['--text-dim'];
    for (const token of ['--surface-muted', '--bg-panel']) {
      const background = tokens[token];
      if (!foreground || !background) continue;
      const ratio = contrastRatio(foreground, background);
      assert.ok(ratio >= 4.5, selector + ' ' + token + ': ' + ratio.toFixed(2) + ':1 is below 4.5:1');
    }
  }
});
