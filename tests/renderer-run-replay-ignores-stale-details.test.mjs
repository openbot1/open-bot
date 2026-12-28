import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/RunReplayView.tsx', import.meta.url),
  'utf8',
);

test('run list and selected-run IPC work is discarded after unmount', () => {
  assert.ok(source.includes('useLayoutEffect(() => {'));
  assert.ok(source.includes('mountedRef.current = true;'));
  assert.ok(source.includes('return () => {'));
  assert.ok(source.includes('mountedRef.current = false;'));
  assert.ok(source.includes('loadGenRef.current += 1;'));
  assert.ok(source.includes('runsLoadGenRef.current += 1;'));
  assert.ok(source.includes('const gen = ++runsLoadGenRef.current;'));
  assert.ok(source.includes('if (gen !== runsLoadGenRef.current) return;'));
  assert.ok(source.includes('if (gen === runsLoadGenRef.current) setRunsLoading(false);'));
});

test('verify and replay IPC results only update the currently selected generation', () => {
  const start = source.indexOf('  const loadRunDetails = useCallback(');
  const end = source.indexOf('  // Invalidate page, verification and replay reads', start);
  assert.ok(start >= 0 && end > start);
  const helper = source.slice(start, end);
  // Each of the two reads has a success guard and a rejection guard.
  assert.equal((helper.match(/if \(gen !== loadGenRef\.current\) return;/g) ?? []).length, 4);
  assert.match(helper, /setVerification\\(value\\);/);
  assert.match(helper, /setReplay\\(value\\);/);
  assert.ok(helper.includes("setVerificationError(t('runlog.unavailable'))"));
  assert.ok(helper.includes("setReplayError(t('runlog.unavailable'))"));
});

test('selected run and event-filter changes invalidate old detail requests before passive effects', () => {
  assert.match(
    source,
    /useLayoutEffect\(\(\) => \(\) => \{\s*loadGenRef\.current \+= 1;\s*\}, \[selectedRunId, loadPage, loadRunDetails\]\)/,
  );
  assert.match(
    source,
    /useLayoutEffect\(\(\) => \(\) => \{\s*runsLoadGenRef\.current \+= 1;\s*\}, \[selectedRunId, t\]\)/,
  );
});

test('refresh reloads the selected run detail panels with one fresh generation', () => {
  const start = source.indexOf('  const refreshAll = useCallback(');
  const end = source.indexOf('  const doPauseResume = useCallback(', start);
  assert.ok(start >= 0 && end > start);
  const refresh = source.slice(start, end);
  assert.match(refresh, /loadGenRef\.current\s*\+=\s*1;\s*const gen = loadGenRef\.current;/);
  assert.match(refresh, /loadRunDetails\(selectedRunId, gen\);/);
});

test('all five Run Replay error paths use display-only credential redaction', () => {
  const expression = "setError(String(redactRunReplayValue(e instanceof Error ? e.message : t('runlog.loadError'))));";
  assert.equal(source.split(expression).length - 1, 5);
  assert.doesNotMatch(source, /setError\(e instanceof Error \? e\.message/);
});

test('pause/resume, fork and export results cannot overwrite a newly selected run', () => {
  assert.ok(source.includes('const selectedRunIdRef = useRef<string | null>(selectedRunId);'));
  assert.ok(source.includes('selectedRunIdRef.current = selectedRunId;'));
  assert.ok(source.includes('const mountedRef = useRef(false);'));
  for (const [handler, next] of [
    ['doPauseResume', 'const doFork = useCallback('],
    ['doFork', 'const doExport = useCallback('],
    ['doExport', 'const toggleType ='],
  ]) {
    const start = source.indexOf('const ' + handler + ' =');
    const end = source.indexOf(next, start);
    assert.ok(start >= 0 && end > start, handler + ' block exists');
    const body = source.slice(start, end);
    assert.ok(body.includes('const operationRunId = selectedRunId;'), handler + ' snapshots the initiating run');
    assert.ok(body.includes('const isCurrentRun = () =>'), handler + ' has a current-run guard');
    assert.ok(body.includes('mountedRef.current && selectedRunIdRef.current === operationRunId'), handler + ' guards unmount and selection changes');
    assert.ok(body.includes('if (!isCurrentRun()) return;'), handler + ' discards late IPC results');
    assert.ok(body.includes('runId: operationRunId'), handler + ' sends IPC to the initiating run');
    assert.ok(body.includes('if (isCurrentRun()) {'), handler + ' guards late error/UI effects');
  }
  const pause = source.slice(source.indexOf('const doPauseResume ='), source.indexOf('const doFork ='));
  assert.ok(pause.includes('if (isCurrentRun()) refreshAll();'), 'late pause/resume cannot refresh an older selected run');
  const fork = source.slice(source.indexOf('const doFork ='), source.indexOf('const doExport ='));
  assert.ok(fork.indexOf('if (!isCurrentRun()) return;') < fork.indexOf('setSelectedRunId(res.childRunId)'), 'late fork cannot hijack the current selection');
  const exportBlock = source.slice(source.indexOf('const doExport ='), source.indexOf('const toggleType ='));
  const exportGuard = exportBlock.indexOf('if (!isCurrentRun()) return;');
  assert.ok(exportGuard >= 0, 'export rejects a stale result before side effects');
  assert.ok(exportGuard < exportBlock.indexOf('URL.createObjectURL(blob)'), 'late export cannot create a downloadable blob for another selection');
  assert.ok(exportGuard < exportBlock.indexOf("setNotice(t('runlog.exportedNotice'))"), 'late export cannot announce success for another selection');
});


test('verification and replay reads surface independent, redacted failure states', () => {
  for (const state of [
    'verificationLoading',
    'verificationError',
    'replayLoading',
    'replayError',
  ]) {
    assert.ok(source.includes('set' + state[0].toUpperCase() + state.slice(1)), state + ' state is updated');
  }
  const start = source.indexOf('  const loadRunDetails = useCallback(');
  const end = source.indexOf('  // Invalidate page, verification and replay reads', start);
  const helper = source.slice(start, end);
  assert.equal(helper.split('if (gen !== loadGenRef.current) return;').length - 1, 4);
  assert.ok(helper.includes("setVerificationError(t('runlog.unavailable'))"));
  assert.ok(helper.includes("setReplayError(t('runlog.unavailable'))"));
  assert.equal((helper.match(/redactRunReplayValue\(err instanceof Error \? err\.message : t\('runlog\.loadError'\)\)/g) ?? []).length, 2);
  assert.equal((helper.match(/finally\(\(\) => \{/g) ?? []).length, 2);
  assert.equal((helper.match(/if \(gen === loadGenRef\.current\) set(?:Verification|Replay)Loading\(false\);/g) ?? []).length, 2);
});

test('replay disclosure keeps its aria-controls target mounted while collapsed', () => {
  const toggleStart = source.indexOf('onClick={() => setShowReplay((v) => !v)}');
  const summaryStart = source.indexOf('id="run-replay-summary"');
  assert.ok(toggleStart >= 0 && summaryStart > toggleStart);
  const toggleEnd = source.indexOf('</button>', toggleStart);
  const toggle = source.slice(toggleStart, toggleEnd);
  const summary = source.slice(summaryStart, summaryStart + 420);
  assert.ok(toggle.includes('aria-controls="run-replay-summary"'));
  assert.ok(toggle.includes('aria-expanded={showReplay}'));
  assert.ok(summary.includes('hidden={!showReplay}'));
  assert.ok(source.includes('!showReplay && replayError'));
  assert.ok(source.includes('data-testid="runlog-replay-error-collapsed"'));
  const announcementStart = source.indexOf('const eventStatusAnnouncement =');
  const announcementEnd = source.indexOf('return (', announcementStart);
  const announcement = source.slice(announcementStart, announcementEnd);
  assert.doesNotMatch(announcement, /verificationError|replayError/);
});
