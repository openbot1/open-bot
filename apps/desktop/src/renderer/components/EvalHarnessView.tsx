import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  EvalCaseResultView,
  EvalCheckView,
  EvalSuiteReportView,
  EvalSuiteView,
  RunLogMetaView,
} from '../types';
import { useT } from '../i18n/useT';
import { redactEvalHarnessErrorMessage } from './evalHarnessErrorRedaction';
import { redactRunReplayValue } from './runReplayRedaction';
import { evalRunOptionStatus, evalRunOptionTitle } from './evalRunOptionPresentation';
import './EvalHarnessView.css';

/**
 * Eval harness UI (v1.03) — score recorded runs against expectations.
 *
 * Suites live in `<userData>/evals.json` (IPC `evals:*`, see main.ts).
 * A case is a set of checks (tool used, no errors, tokens/duration
 * under a budget, file changed, text contains). Scoring replays a
 * recorded run (IPC `runlog:replay` data, via `evals:score-case` /
 * `evals:run-suite`) — deterministic and free, never a live run.
 * The UI only picks which recorded run answers each case.
 */

async function callOpenBot<T>(channel: string, camel: string, ...args: unknown[]): Promise<T | null> {
  const api = window.openBot as unknown as Record<string, unknown>;
  const fn = api[channel] ?? api[camel];
  if (typeof fn !== 'function') return null;
  return (fn as (...a: unknown[]) => Promise<T>).apply(window.openBot, args);
}

/** Display-only redaction for values read from persisted recordings. */
function safeRunDisplayText(value: unknown): string {
  const safe = redactRunReplayValue(value);
  return typeof safe === 'string' ? safe : '';
}

interface Props {
  onBack: () => void;
}

const CHECK_KINDS = ['tool-used', 'tool-not-used', 'no-errors', 'tokens-under', 'duration-under', 'file-changed', 'text-contains'] as const;

const CHECK_KIND_LABEL_KEYS: Record<(typeof CHECK_KINDS)[number], string> = {
  'tool-used': 'evalHarness.checkKind.toolUsed',
  'tool-not-used': 'evalHarness.checkKind.toolNotUsed',
  'no-errors': 'evalHarness.checkKind.noErrors',
  'tokens-under': 'evalHarness.checkKind.tokensUnder',
  'duration-under': 'evalHarness.checkKind.durationUnder',
  'file-changed': 'evalHarness.checkKind.fileChanged',
  'text-contains': 'evalHarness.checkKind.textContains',
};

export default function EvalHarnessView({ onBack }: Props) {
  const t = useT();
  const [suites, setSuites] = useState<EvalSuiteView[]>([]);
  const [runs, setRuns] = useState<RunLogMetaView[]>([]);
  const [selectedSuiteId, setSelectedSuiteId] = useState('');
  const [newSuiteName, setNewSuiteName] = useState('');
  const [newCaseName, setNewCaseName] = useState('');
  const [newCasePrompt, setNewCasePrompt] = useState('');
  const [checkKind, setCheckKind] = useState<(typeof CHECK_KINDS)[number]>('no-errors');
  const [checkValue, setCheckValue] = useState('');
  const [checks, setChecks] = useState<EvalCheckView[]>([]);
  const [runsByCase, setRunsByCase] = useState<Record<string, string>>({});
  const [report, setReport] = useState<EvalSuiteReportView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const loadSequenceRef = useRef(0);
  const selectedSuiteIdRef = useRef(selectedSuiteId);
  selectedSuiteIdRef.current = selectedSuiteId;

  // Ignore stale refreshes and keep the selected suite stable when a
  // newer snapshot arrives. Selection changes never trigger another load.
  const load = useCallback(async () => {
    const sequence = ++loadSequenceRef.current;
    setLoading(true);
    setError(null);
    try {
      const [list, runList] = await Promise.all([
        callOpenBot<EvalSuiteView[]>('evals:list', 'listEvalSuites'),
        callOpenBot<RunLogMetaView[]>('runlog:list', 'listRunLogs'),
      ]);
      if (sequence !== loadSequenceRef.current) return;
      if (list) {
        setSuites(list);
        const previousId = selectedSuiteIdRef.current;
        const nextId = previousId && list.some((item) => item.id === previousId)
          ? previousId
          : (list[0]?.id ?? '');
        if (nextId !== previousId) {
          selectedSuiteIdRef.current = nextId;
          setSelectedSuiteId(nextId);
          setReport(null);
        }
      }
      if (runList) setRuns(runList);
    } catch (err) {
      if (sequence !== loadSequenceRef.current) return;
      setError(redactEvalHarnessErrorMessage(err, t('evalHarness.loadError')));
    } finally {
      if (sequence === loadSequenceRef.current) setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
    return () => {
      loadSequenceRef.current += 1;
    };
  }, [load]);

  const suite = suites.find((s) => s.id === selectedSuiteId) ?? null;

  async function handleCreateSuite() {
    if (!newSuiteName.trim()) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const created = await callOpenBot<EvalSuiteView>('evals:create-suite', 'createEvalSuite', {
        name: newSuiteName.trim(),
      });
      if (!created) throw new Error(t('evalHarness.createError'));
      setSuites((prev) => [...prev, created]);
      selectedSuiteIdRef.current = created.id;
      setSelectedSuiteId(created.id);
      setReport(null);
      setNewSuiteName('');
      setNotice(t('evalHarness.suiteCreated'));
    } catch (err) {
      setError(redactEvalHarnessErrorMessage(err, t('evalHarness.createError')));
    } finally {
      setBusy(false);
    }
  }

  function handleAddCheck() {
    let check: EvalCheckView | null = null;
    if (checkKind === 'tool-used' || checkKind === 'tool-not-used') {
      if (!checkValue.trim()) return;
      check = { kind: checkKind, tool: checkValue.trim() };
    } else if (checkKind === 'no-errors') {
      check = { kind: 'no-errors' };
    } else if (checkKind === 'tokens-under') {
      const maxTokens = Number(checkValue);
      if (!Number.isFinite(maxTokens) || maxTokens <= 0) return;
      check = { kind: 'tokens-under', maxTokens };
    } else if (checkKind === 'duration-under') {
      const maxMs = Number(checkValue);
      if (!Number.isFinite(maxMs) || maxMs <= 0) return;
      check = { kind: 'duration-under', maxMs };
    } else if (checkKind === 'file-changed') {
      if (!checkValue.trim()) return;
      check = { kind: 'file-changed', path: checkValue.trim() };
    } else if (checkKind === 'text-contains') {
      if (!checkValue.trim()) return;
      check = { kind: 'text-contains', text: checkValue.trim() };
    }
    if (check) {
      setChecks((prev) => [...prev, check as EvalCheckView]);
      setCheckValue('');
    }
  }

  async function handleAddCase() {
    if (!suite || !newCaseName.trim() || checks.length === 0) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const created = await callOpenBot<import('../types').EvalCaseView>('evals:add-case', 'addEvalCase', {
        suiteId: suite.id,
        name: newCaseName.trim(),
        prompt: newCasePrompt.trim() || undefined,
        checks,
      });
      if (!created) throw new Error(t('evalHarness.createError'));
      setSuites((prev) => prev.map((s) => (s.id === suite.id ? { ...s, cases: [...s.cases, created] } : s)));
      setReport(null);
      setNewCaseName('');
      setNewCasePrompt('');
      setChecks([]);
      setNotice(t('evalHarness.caseCreated'));
    } catch (err) {
      setError(redactEvalHarnessErrorMessage(err, t('evalHarness.createError')));
    } finally {
      setBusy(false);
    }
  }

  async function handleRunSuite() {
    if (!suite) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const targetSuiteId = suite.id;
      const result = await callOpenBot<EvalSuiteReportView>('evals:run-suite', 'runEvalSuite', {
        suiteId: targetSuiteId,
        runsByCaseId: runsByCase,
      });
      if (!result) throw new Error(t('evalHarness.runError'));
      if (selectedSuiteIdRef.current === targetSuiteId) setReport(result);
    } catch (err) {
      setError(redactEvalHarnessErrorMessage(err, t('evalHarness.runError')));
    } finally {
      setBusy(false);
    }
  }

  function checkLabel(check: EvalCheckView): string {
    if (check.kind === 'tool-used') return t('evalHarness.checkToolUsed', { tool: safeRunDisplayText(check.tool ?? '') });
    if (check.kind === 'tool-not-used') return t('evalHarness.checkToolNotUsed', { tool: safeRunDisplayText(check.tool ?? '') });
    if (check.kind === 'no-errors') return t('evalHarness.checkNoErrors');
    if (check.kind === 'tokens-under') return t('evalHarness.checkTokensUnder', { max: check.maxTokens ?? 0 });
    if (check.kind === 'duration-under') return t('evalHarness.checkDurationUnder', { max: check.maxMs ?? 0 });
    if (check.kind === 'file-changed') return t('evalHarness.checkFileChanged', { path: safeRunDisplayText(check.path ?? '') });
    return t('evalHarness.checkTextContains', { text: safeRunDisplayText(check.text ?? '') });
  }

  return (
    <>
      <span className="eval-harness__live-status" role="status" aria-live="polite" aria-atomic="true">
        {loading || busy ? t('marketplace.loading') : notice ? notice : report ? t('evalHarness.reportSummary', { passed: report.passed, failed: report.failed, skipped: report.skipped.length, rate: Math.round(report.passRate * 100) }) : ''}
      </span>
      <main className="eval-harness" aria-labelledby="eval-harness-title" aria-busy={loading || busy}>
      <header className="eval-harness__header">
        <div className="eval-harness__heading">
          <p className="eval-harness__eyebrow">{t('evalHarness.title')}</p>
          <h2 id="eval-harness-title">{t('evalHarness.title')}</h2>
          <p className="eval-harness__subtitle">{t('evalHarness.subtitle')}</p>
        </div>
        <div className="eval-harness__header-actions">
          <button type="button" className="btn secondary" onClick={onBack}>
            {t('marketplace.back')}
          </button>
          <button type="button" className="btn secondary" onClick={() => void load()} disabled={loading || busy}>
            {t('fleet.refresh')}
          </button>
        </div>
      </header>

      <p className="error" style={{ color: '#c00' }} role="alert" aria-live="assertive" aria-atomic="true">{error ?? ''}</p>
      {notice && <p className="eval-harness__message eval-harness__message--notice">{notice}</p>}
      {loading && <p className="eval-harness__loading" aria-hidden="true">{t('marketplace.loading')}</p>}

      {!loading && (
        <>
          <section className="eval-harness__section" aria-labelledby="eval-harness-suite-heading">
            <div className="eval-harness__section-heading">
              <div>
                <h3 id="eval-harness-suite-heading">{t('evalHarness.suite')}</h3>
                <p>{t('evalHarness.subtitle')}</p>
              </div>
              <span className="eval-harness__count">{suites.length}</span>
            </div>
            <div className="eval-harness__suite-controls">
              {suites.length > 0 ? (
                <label className="eval-harness__field eval-harness__field--suite">
                  <span>{t('evalHarness.suite')}</span>
                  <select
                    value={selectedSuiteId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      selectedSuiteIdRef.current = nextId;
                      setSelectedSuiteId(nextId);
                      setReport(null);
                    }}
                    disabled={busy}
                    data-testid="eval-harness-suite-select"
                  >
                    {suites.map((item) => (
                      <option key={item.id} value={item.id}>
                        {safeRunDisplayText(item.name)} ({item.cases.length})
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <p className="eval-harness__empty">{t('evalHarness.noSuites')}</p>
              )}
              <label className="eval-harness__field eval-harness__field--new-suite">
                <span>{t('evalHarness.newSuitePlaceholder')}</span>
                <input
                  value={newSuiteName}
                  onChange={(e) => setNewSuiteName(e.target.value)}
                  placeholder={t('evalHarness.newSuitePlaceholder')}
                  disabled={busy}
                />
              </label>
              <button
                type="button"
                className="btn secondary"
                disabled={busy || !newSuiteName.trim()}
                onClick={() => void handleCreateSuite()}
              >
                {t('evalHarness.createSuite')}
              </button>
            </div>
          </section>

          {suite && (
            <section className="eval-harness__section" aria-labelledby="eval-harness-cases-heading">
              <div className="eval-harness__section-heading">
                <div>
                  <p className="eval-harness__eyebrow">{t('evalHarness.suite')}</p>
                  <h3 id="eval-harness-cases-heading">{safeRunDisplayText(suite.name)}</h3>
                  {suite.description ? <p>{safeRunDisplayText(suite.description)}</p> : null}
                </div>
                <span className="eval-harness__count">{suite.cases.length}</span>
              </div>

              {suite.cases.length === 0 ? (
                <p className="eval-harness__empty">{t('evalHarness.noCases')}</p>
              ) : (
                <div className="eval-harness__case-grid">
                  {suite.cases.map((item) => {
                    const caseResult = report?.suiteId === suite.id
                      ? report.results.find((result) => result.caseId === item.id)
                      : undefined;
                    return (
                      <article className="eval-harness__case" key={item.id}>
                        <div className="eval-harness__case-heading">
                          <div>
                            <h4>{safeRunDisplayText(item.name)}</h4>
                            <p>{item.checks.map((check) => checkLabel(check)).join(' · ')}</p>
                          </div>
                          {caseResult ? (
                            <span className={caseResult.passed ? 'eval-harness__status eval-harness__status--pass' : 'eval-harness__status eval-harness__status--fail'}>
                              {caseResult.passed ? t('evalHarness.passed') : t('evalHarness.failed', { score: Math.round(caseResult.score * 100) })}
                            </span>
                          ) : null}
                        </div>
                        <label className="eval-harness__field">
                          <span>{t('evalHarness.runForCase')}</span>
                          <select
                            id={'eval-harness-run-' + item.id}
                            value={runsByCase[item.id] ?? ''}
                            onChange={(e) => setRunsByCase((prev) => ({ ...prev, [item.id]: e.target.value }))}
                            disabled={busy}
                          >
                            <option value="">{t('evalHarness.noRun')}</option>
                            {runs.map((r) => (
                              <option key={r.runId} value={r.runId}>
                                {evalRunOptionTitle(t, r.title, redactRunReplayValue)} · {evalRunOptionStatus(t, r.status)}
                              </option>
                            ))}
                          </select>
                        </label>
                      </article>
                    );
                  })}
                </div>
              )}

              <section className="eval-harness__builder" aria-labelledby="eval-harness-add-case-heading">
                <div className="eval-harness__section-heading">
                  <div>
                    <h3 id="eval-harness-add-case-heading">{t('evalHarness.addCase')}</h3>
                    <p>{t('evalHarness.casePromptPlaceholder')}</p>
                  </div>
                </div>
                <div className="eval-harness__builder-fields">
                  <label className="eval-harness__field">
                    <span>{t('evalHarness.caseNamePlaceholder')}</span>
                    <input
                      value={newCaseName}
                      onChange={(e) => setNewCaseName(e.target.value)}
                      placeholder={t('evalHarness.caseNamePlaceholder')}
                      disabled={busy}
                    />
                  </label>
                  <label className="eval-harness__field">
                    <span>{t('evalHarness.casePromptPlaceholder')}</span>
                    <input
                      value={newCasePrompt}
                      onChange={(e) => setNewCasePrompt(e.target.value)}
                      placeholder={t('evalHarness.casePromptPlaceholder')}
                      disabled={busy}
                    />
                  </label>
                </div>
                <div className="eval-harness__check-builder">
                  <label className="eval-harness__field">
                    <span>{t('evalHarness.addCheck')}</span>
                    <select value={checkKind} onChange={(e) => setCheckKind(e.target.value as (typeof CHECK_KINDS)[number])} disabled={busy}>
                      {CHECK_KINDS.map((kind) => (
                        <option key={kind} value={kind}>{t(CHECK_KIND_LABEL_KEYS[kind])}</option>
                      ))}
                    </select>
                  </label>
                  {checkKind !== 'no-errors' ? (
                    <label className="eval-harness__field eval-harness__field--grow">
                      <span>{t('evalHarness.checkValuePlaceholder')}</span>
                      <input
                        value={checkValue}
                        onChange={(e) => setCheckValue(e.target.value)}
                        placeholder={t('evalHarness.checkValuePlaceholder')}
                        disabled={busy}
                      />
                    </label>
                  ) : null}
                  <button type="button" className="btn secondary" onClick={handleAddCheck} disabled={busy}>
                    {t('evalHarness.addCheck')}
                  </button>
                </div>
                {checks.length > 0 && (
                  <ul className="eval-harness__draft-checks" aria-label={t('evalHarness.addCheck')}>
                    {checks.map((check, index) => (
                      <li key={index}>{checkLabel(check)}</li>
                    ))}
                  </ul>
                )}
                <div className="eval-harness__actions">
                  <button
                    type="button"
                    className="btn secondary"
                    disabled={busy || !newCaseName.trim() || checks.length === 0 || !suite}
                    onClick={() => void handleAddCase()}
                  >
                    {t('evalHarness.addCase')}
                  </button>
                  <button
                    type="button"
                    className="btn"
                    disabled={busy || suite.cases.length === 0}
                    onClick={() => void handleRunSuite()}
                  >
                    {busy ? t('marketplace.loading') : t('evalHarness.runSuite')}
                  </button>
                </div>
              </section>

              {report && report.suiteId === suite.id && (
                <section className="eval-harness__report" aria-labelledby="eval-harness-report-heading">
                  <div className="eval-harness__section-heading">
                    <div>
                      <p className="eval-harness__eyebrow">{t('evalHarness.report')}</p>
                      <h3 id="eval-harness-report-heading">{safeRunDisplayText(report.suiteName)}</h3>
                      <p>{t('evalHarness.reportSummary', {
                        passed: report.passed,
                        failed: report.failed,
                        skipped: report.skipped.length,
                        rate: Math.round(report.passRate * 100),
                      })}</p>
                    </div>
                    <span className="eval-harness__count eval-harness__count--report">{Math.round(report.passRate * 100)}%</span>
                  </div>
                  <div
                    className="eval-harness__report-stats"
                    aria-label={t('evalHarness.reportSummary', {
                      passed: report.passed,
                      failed: report.failed,
                      skipped: report.skipped.length,
                      rate: Math.round(report.passRate * 100),
                    })}
                  >
                    <div className="eval-harness__stat eval-harness__stat--pass">
                      <strong>{report.passed}</strong><span>{t('evalHarness.reportStatus.passed')}</span>
                    </div>
                    <div className="eval-harness__stat eval-harness__stat--fail">
                      <strong>{report.failed}</strong><span>{t('evalHarness.reportStatus.failed')}</span>
                    </div>
                    <div className="eval-harness__stat">
                      <strong>{report.skipped.length}</strong><span>{t('evalHarness.reportStatus.skipped')}</span>
                    </div>
                    <div className="eval-harness__stat eval-harness__stat--rate">
                      <strong>{Math.round(report.passRate * 100)}%</strong><span>{t('evalHarness.v2.passRate')}</span>
                    </div>
                  </div>
                  <div
                    className="eval-harness__progress"
                    role="progressbar"
                    aria-label={t('evalHarness.v2.passRate')}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.max(0, Math.min(100, Math.round(report.passRate * 100)))}
                  >
                    <span style={{ width: String(Math.max(0, Math.min(100, report.passRate * 100))) + '%' }} />
                  </div>
                  <p className="eval-harness__report-meta">
                    {t('evalHarness.totalTokens', { count: report.totalTokens })}
                    {report.slowestMs !== null ? ' · ' + t('evalHarness.slowest', { ms: report.slowestMs }) : ''}
                  </p>
                  {report.results.length > 0 ? (
                    <div className="eval-harness__results-list">
                      {report.results.map((result) => (
                        <article className="eval-harness__result" key={result.caseId}>
                          <header>
                            <div>
                              <h4>{safeRunDisplayText(result.caseName)}</h4>
                              <p>{evalRunOptionTitle(t, runs.find((run) => run.runId === result.runId)?.title, redactRunReplayValue)}</p>
                            </div>
                            <span className={result.passed ? 'eval-harness__status eval-harness__status--pass' : 'eval-harness__status eval-harness__status--fail'}>
                              {result.passed ? t('evalHarness.passed') : t('evalHarness.failed', { score: Math.round(result.score * 100) })}
                            </span>
                          </header>
                          <ul>
                            {result.checks.map((check, index) => (
                              <li
                              className={check.passed ? 'eval-harness__check eval-harness__check--pass' : 'eval-harness__check eval-harness__check--fail'}
                              aria-label={(check.passed ? t('evalHarness.passed') : t('evalHarness.failed', { score: Math.round(result.score * 100) })) + ': ' + safeRunDisplayText(check.detail)}
                              key={index}
                            >
                              <span className="eval-harness__check-indicator" aria-hidden="true" />
                              <span>{safeRunDisplayText(check.detail)}</span>
                            </li>
                            ))}
                          </ul>
                        </article>
                      ))}
                    </div>
                  ) : null}
                  {report.skipped.length > 0 ? (
                    <div className="eval-harness__skipped">
                      <h4>{t('evalHarness.reportSkipped')}</h4>
                      <ul>{report.skipped.map((item, index) => <li key={index}>{safeRunDisplayText(item)}</li>)}</ul>
                    </div>
                  ) : null}
                </section>
              )}
            </section>
          )}
        </>
      )}
    </main>
    </>
  );
}
