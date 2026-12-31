import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const view = readFileSync(
  new URL('../apps/desktop/src/renderer/components/RunReplayView.tsx', import.meta.url),
  'utf8',
);
const css = readFileSync(
  new URL('../apps/desktop/src/renderer/components/RunReplayView.css', import.meta.url),
  'utf8',
);
const app = readFileSync(
  new URL('../apps/desktop/src/renderer/App.tsx', import.meta.url),
  'utf8',
);

test('Run Replay uses the single route-owned main landmark', () => {
  assert.match(view, /import '\.\/RunReplayView\.css'/);
  assert.match(view, /<div[\s\S]*?className="panel run-replay-workspace"/);
  assert.match(view, /data-testid="run-replay-workspace"/);
  assert.match(view, /className="run-replay-title" id="run-replay-title"/);
  assert.doesNotMatch(view, /<main\b/, 'component must not nest a second main landmark');
  assert.match(app, /<main className="main" data-testid="run-replay-route" aria-labelledby="run-replay-title">[\s\S]*?<RunReplayView onBack=/);
  assert.match(css, /\.run-replay-workspace\.panel\s*\{/);
});

test('Run Replay declares the actual all-agent scope and keeps opaque IDs out of visible copy', () => {
  assert.match(view, /data-testid="run-replay-scope"[^>]*>\{t\('runlog\.scope\.allAgents'\)\}/);
  assert.match(view, /safeDisplayString\(run\.title\) \|\| t\('runlog\.untitledRun'\)/);
  assert.doesNotMatch(view, /safeDisplayString\(run\.botId\)/);
  assert.doesNotMatch(view, /run\.runId\.slice/);
  assert.doesNotMatch(view, /run\.parentRunId\.slice/);
  assert.doesNotMatch(view, /p\['otherRunId'\]/);
  assert.match(view, /t\('runlog\.forkedNotice', \{ count:/);
});


test('fork notices and summaries never render unresolved parent/child identity placeholders', () => {
  assert.ok(view.includes("t('runlog.forkedNotice', { count: String(res.copiedEvents) }))"), 'fork notice interpolates only the copied event count');
  assert.ok(view.includes("t('runlog.summary.forkedFrom', { seq: String(p['forkFromSeq'] ?? '') })"), 'fork summary supplies the seq placeholder');
  for (const locale of ['en', 'es', 'fr', 'ja', 'vi', 'zh']) {
    const messages = JSON.parse(readFileSync(
      new URL(`../apps/desktop/src/renderer/i18n/locales/${locale}.json`, import.meta.url),
      'utf8',
    ));
    assert.equal(messages['runlog.forkedNotice'].includes('{child}'), false, `${locale} fork notice has no child placeholder`);
    assert.equal(messages['runlog.summary.forkedFrom'].includes('{parent}'), false, `${locale} fork summary has no parent placeholder`);
    assert.deepEqual([...messages['runlog.forkedNotice'].matchAll(/\{([^}]+)\}/g)].map((m) => m[1]), ['count']);
    assert.deepEqual([...messages['runlog.summary.forkedFrom'].matchAll(/\{([^}]+)\}/g)].map((m) => m[1]), ['seq']);
  }
});


test('fallback run statuses and approval decisions are localized', () => {
  assert.match(view, /return t\('runlog\.status\.unknown'\)/);
  assert.match(view, /runlog\.approval\.allow/);
  assert.match(view, /runlog\.approval\.deny/);
  for (const locale of ['en', 'es', 'fr', 'ja', 'vi', 'zh']) {
    const messages = JSON.parse(readFileSync(
      new URL(`../apps/desktop/src/renderer/i18n/locales/${locale}.json`, import.meta.url),
      'utf8',
    ));
    for (const key of ['runlog.status.unknown', 'runlog.approval.allow', 'runlog.approval.deny']) {
      assert.equal(typeof messages[key], 'string', `${locale} missing ${key}`);
      assert.ok(messages[key].trim().length > 0, `${locale} has empty ${key}`);
    }
    assert.equal(messages['runlog.forkedFrom'].includes('{parent}'), false, `${locale} legacy fork label has no raw parent placeholder`);
  }
});

test('run selection is a native button with an announced selected state', () => {
  const start = view.indexOf('<li key={run.runId}');
  const end = view.indexOf('</li>', start);
  assert.ok(start >= 0 && end > start, 'run list item exists');
  const item = view.slice(start, end);
  assert.doesNotMatch(item, /<li[^>]*onClick=/, 'list item is not an interactive non-control');
  assert.match(item, /<button[\s\S]*?type="button"[\s\S]*?aria-pressed=\{run\.runId === selectedRunId\}/);
  assert.match(item, /onClick=\{\(\) => setSelectedRunId\(run\.runId\)\}/);
  assert.match(css, /\.run-replay-run-choice\[aria-pressed="true"\]/);
  assert.match(css, /\.run-replay-run-choice:focus-visible/);
});

test('verification, errors and operation notices are announced accessibly', () => {
  assert.match(view, /className="run-replay-announcement" role="status" aria-live="polite" aria-atomic="true"/);
  assert.match(view, /const eventStatusAnnouncement = error[\s\S]*?notice[\s\S]*?t\('runlog\.verifyOk'[\s\S]*?t\('runlog\.verifyBad'/);
  assert.match(view, /data-testid="runlog-verify"/);
  assert.match(view, /className="error run-replay-error" role="alert" aria-live="assertive"/);
  assert.match(view, /className="run-replay-notice" aria-hidden="true"/);
  assert.match(view, /aria-busy=\{runsLoading\}/);
  assert.match(view, /aria-busy=\{loading \|\| loadingMore\}/);
});

test('event-type filters and payload disclosures expose their interactive state', () => {
  assert.match(view, /className="run-replay-filter-group" role="group" aria-label=\{t\('runlog\.filterTypes'\)\}/);
  assert.match(view, /aria-pressed=\{active\}/);
  assert.ok(view.includes('aria-expanded={isOpen}'), 'payload disclosure exposes expanded state');
  assert.ok(
    view.includes("aria-label={\`${isOpen ? t('runlog.hidePayload') : t('runlog.showPayload')} — ${event.type} #${event.seq}\`}"),
    'payload disclosure name identifies its event type and sequence',
  );
  assert.ok(view.includes('const payloadRegionBaseId = useId();'));
  assert.ok(view.includes('const payloadId = `${payloadRegionBaseId}-event-${event.seq}`;'));
  assert.ok(view.includes('aria-controls={payloadId}'));
  assert.ok(view.includes('id={payloadId}'));
});


test('Run Replay hides internal run and agent IDs from expanded event payloads', () => {
  assert.match(view, /HIDDEN_RUN_IDENTIFIER_KEYS/);
  for (const key of ['runid', 'botid', 'parentrunid', 'childrunid', 'otherrunid', 'sessionid']) {
    assert.ok(view.includes(`'${key}'`), `internal identifier key is suppressed: ${key}`);
  }
  assert.match(view, /JSON\.stringify\(safeDisplayPayload\(event\.payload\)/);
  assert.match(view, /data-testid="run-replay-scope"[^>]*>\{t\('runlog\.scope\.allAgents'\)\}/);
});

test('Run Replay keeps the existing run-log IPC and replay operations intact', () => {
  for (const channel of [
    'runlog:list', 'runlog:read', 'runlog:verify', 'runlog:replay',
    'runlog:fork', 'runlog:export',
  ]) assert.ok(view.includes(channel), 'existing IPC channel remains: ' + channel);
  assert.match(view, /doPauseResume\('pause'\)/);
  assert.match(view, /doPauseResume\('resume'\)/);
  assert.match(view, /doFork\(event\.seq\)/);
});

test('Run Replay layouts reflow at tablet and phone widths without fixed-width columns', () => {
  assert.match(css, /grid-template-columns:\s*minmax\(250px, 300px\) minmax\(0, 1fr\)/);
  assert.match(css, /@media\s*\(max-width:\s*900px\)[\s\S]*?grid-template-columns:\s*minmax\(0, 1fr\)/);
  assert.match(css, /@media\s*\(max-width:\s*600px\)/);
  assert.match(css, /min-width:\s*0/);
  assert.match(css, /overflow-wrap:\s*anywhere/);
  assert.match(css, /max-height:\s*min\(580px, calc\(100vh - 350px\)\)/);
});

test('Run Replay respects keyboard focus, forced colors and reduced motion', () => {
  assert.match(css, /:focus-visible/);
  assert.match(css, /@media\s*\(forced-colors:\s*active\)/);
  assert.match(css, /CanvasText/);
  assert.match(css, /Highlight/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/);
});

test('Run Replay status and event tones use semantic classes, not hard-coded colors', () => {
  assert.match(view, /type RunReplayTone = 'neutral' \| 'accent' \| 'success' \| 'warning' \| 'danger' \| 'approval'/);
  assert.match(view, /const TYPE_TONES: Record<RunEventTypeView, RunReplayTone>/);
  assert.doesNotMatch(view, /TYPE_COLORS|statusColor/);
  assert.match(css, /\.run-replay-status--success/);
  assert.match(css, /\.run-replay-status--danger/);
  assert.match(css, /\.run-replay-status--warning/);
  assert.match(css, /\.run-replay-event-badge--approval/);
});


test('inactive Run Replay filters retain readable theme text without opacity dimming', () => {
  assert.match(css, /\.run-replay-filter\[aria-pressed="false"\]\s*\{[\s\S]*?background:\s*var\(--surface-muted\)[\s\S]*?color:\s*var\(--text-dim\)[\s\S]*?opacity:\s*1/);
  assert.doesNotMatch(css, /\.run-replay-filter\[aria-pressed="false"\]\s*\{\s*opacity:\s*\./);
});
