import { useEffect, useRef, useState } from 'react';
import type { CrashReportSummaryView, CrashReportView } from '../types';
import { useT } from '../i18n/useT';
import ConfirmModal, { type PendingConfirm } from './ConfirmModal';

function canRestoreFocus(element: HTMLElement | null): element is HTMLElement {
  return Boolean(
    element &&
    element.isConnected &&
    element !== document.body &&
    element !== document.documentElement &&
    !element.matches(':disabled, [hidden], [aria-disabled="true"]') &&
    element.getClientRects().length > 0 &&
    getComputedStyle(element).visibility === 'visible' &&
    !element.closest('[inert], [aria-hidden="true"], [aria-disabled="true"]'),
  );
}

/**
 * CrashReportsSection (v0.86, P2-7) — opt-in crash reporting UI,
 * rendered as one section of the Security settings tab.
 *
 *  - Opt-in toggle (default OFF): only when the user turns it on does
 *    the main process record crash reports locally; turning it off
 *    stops recording immediately (old reports stay on disk until the
 *    user deletes them). The toggle goes through `settings:set` like
 *    any other setting.
 *  - Local report list (summary: time, source, kind, redacted
 *    message), open for detail (message + stack + platform +
 *    appVersion), delete one / delete all (two-step confirm, never
 *    window.confirm).
 *  - No send button, no endpoint: this wave only collects + stores
 *    locally + views/deletes. Reports never leave the machine (see
 *    docs/crash-reporting.md).
 *
 * Every display string goes through i18n (`settings.crashReports.*`).
 */
export default function CrashReportsSection() {
  const t = useT();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [toggling, setToggling] = useState(false);
  const [reports, setReports] = useState<CrashReportSummaryView[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [viewing, setViewing] = useState<CrashReportView | null>(null);
  const [viewLoading, setViewLoading] = useState(false);
  const [notice, setNotice] = useState('');
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const sectionTitleRef = useRef<HTMLHeadingElement | null>(null);
  const detailTitleRef = useRef<HTMLHeadingElement | null>(null);
  const reportOpenerRef = useRef<HTMLElement | null>(null);
  const wasViewingRef = useRef(false);
  const reportViewRequestRef = useRef(0);
  const restoreListFocusAfterDeleteRef = useRef(false);

  useEffect(() => {
    if (viewing) {
      wasViewingRef.current = true;
      detailTitleRef.current?.focus();
      return;
    }
    if (!wasViewingRef.current) return;
    wasViewingRef.current = false;
    const opener = reportOpenerRef.current;
    if (canRestoreFocus(opener)) opener.focus();
    else sectionTitleRef.current?.focus();
    reportOpenerRef.current = null;
  }, [viewing]);

  // Delete removes the previously focused row/button. After the refreshed
  // list commits, move focus to the first remaining Open button or the section
  // heading when the list is empty.
  useEffect(() => {
    if (!restoreListFocusAfterDeleteRef.current) return;
    restoreListFocusAfterDeleteRef.current = false;
    const firstOpenButton = document.querySelector<HTMLElement>('[data-testid^="crash-report-open-"]');
    if (canRestoreFocus(firstOpenButton)) firstOpenButton.focus();
    else sectionTitleRef.current?.focus();
  }, [reports]);

  const load = async () => {
    setLoading(true);
    try {
      const settings = await window.openBot.getSettings();
      setEnabled(settings?.crashReportingEnabled === true);
      setReports(await window.openBot.listCrashReports());
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : t('settings.crashReportsLoadError'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleEnabled = async (next: boolean) => {
    setToggling(true);
    setNotice('');
    try {
      await window.openBot.setSettings({ crashReportingEnabled: next });
      setEnabled(next);
      setNotice(next ? t('settings.crashReportsEnabledNotice') : t('settings.crashReportsDisabledNotice'));
    } catch (e) {
      setError(e instanceof Error ? e.message : t('settings.crashReportsToggleError'));
    } finally {
      setToggling(false);
    }
  };

  const openReport = async (id: string, opener: HTMLElement) => {
    const requestId = ++reportViewRequestRef.current;
    reportOpenerRef.current = opener;
    setViewLoading(true);
    setNotice('');
    try {
      const report = await window.openBot.getCrashReport(id);
      if (requestId !== reportViewRequestRef.current) return;
      setViewing(report);
      setError('');
    } catch (e) {
      if (requestId !== reportViewRequestRef.current) return;
      setError(e instanceof Error ? e.message : t('settings.crashReportsReadError'));
      setViewing(null);
      if (canRestoreFocus(opener)) opener.focus();
      else sectionTitleRef.current?.focus();
      reportOpenerRef.current = null;
    } finally {
      if (requestId === reportViewRequestRef.current) setViewLoading(false);
    }
  };

  const deleteReport = async (id: string) => {
    try {
      await window.openBot.deleteCrashReport(id);
      reportViewRequestRef.current += 1;
      setViewLoading(false);
      restoreListFocusAfterDeleteRef.current = true;
      if (viewing?.id === id) {
        reportOpenerRef.current = null;
        setViewing(null);
      }
      setNotice(t('settings.crashReportsDeleted'));
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('settings.crashReportsDeleteError'));
    }
  };

  const deleteAll = async () => {
    try {
      const result = await window.openBot.deleteAllCrashReports();
      reportViewRequestRef.current += 1;
      setViewLoading(false);
      restoreListFocusAfterDeleteRef.current = true;
      reportOpenerRef.current = null;
      setViewing(null);
      setNotice(t('settings.crashReportsDeletedAll', { count: String(result.deleted) }));
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('settings.crashReportsDeleteError'));
    }
  };

  const formatDate = (iso: string) => {
    try {
      return new Date(iso).toLocaleString();
    } catch {
      return iso;
    }
  };

  const kindLabel = (kind: CrashReportSummaryView['kind']) => {
    if (kind === 'uncaughtException') return t('settings.crashReportsKindUncaught');
    if (kind === 'unhandledRejection') return t('settings.crashReportsKindRejection');
    return t('settings.crashReportsKindRenderer');
  };

  return (
    <>
      <h3 ref={sectionTitleRef} tabIndex={-1} data-testid="crash-reports-title">{t('settings.crashReportsTitle')}</h3>
      <p className="hint">{t('settings.crashReportsIntro')}</p>
      <p className="hint">{t('settings.crashReportsPrivacy')}</p>
      <p className="hint">{t('settings.crashReportsNoSend')}</p>
      {loading && <p role="status" aria-live="polite" data-testid="crash-reports-loading">{t('settings.crashReportsLoading')}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p role="status" aria-live="polite" aria-atomic="true">{notice}</p>}
      {!loading && (
        <div className="field">
          <label>
            <input
              type="checkbox"
              data-testid="crash-reports-toggle"
              checked={enabled === true}
              disabled={enabled === null || toggling}
              onChange={(e) => void toggleEnabled(e.target.checked)}
            />
            {' '}
            {t('settings.crashReportsEnableLabel')}
          </label>
        </div>
      )}

      {!loading && !error && reports.length === 0 && !viewing && (
        <p data-testid="crash-reports-empty">{t('settings.crashReportsEmpty')}</p>
      )}

      {reports.map((r) => (
        <div key={r.id} className="card" data-testid={`crash-report-item-${r.id}`}>
          <p>
            <strong>{formatDate(r.createdAt)}</strong>
            {' · '}
            {r.source === 'main' ? t('settings.crashReportsSourceMain') : t('settings.crashReportsSourceRenderer')}
            {' · '}
            {kindLabel(r.kind)}
          </p>
          <p data-testid={`crash-report-message-${r.id}`}>{r.message}</p>
          <button
            className="btn secondary"
            data-testid={`crash-report-open-${r.id}`}
            onClick={(event) => void openReport(r.id, event.currentTarget)}
            disabled={viewLoading}
            aria-expanded={viewing?.id === r.id}
            aria-controls={viewing?.id === r.id ? "crash-report-detail" : undefined}
          >
            {t('settings.crashReportsOpen')}
          </button>
          <button
            type="button"
            className="btn secondary"
            data-testid={`crash-report-delete-${r.id}`}
            onClick={() => setPendingConfirm({
              title: t('settings.crashReportsDelete'),
              message: t('settings.crashReportsDeleteConfirm'),
              confirmLabel: t('settings.crashReportsDeleteConfirm'),
              onConfirm: () => void deleteReport(r.id),
            })}
          >
            {t('settings.crashReportsDelete')}
          </button>
        </div>
      ))}

      {viewLoading && <p role="status" aria-live="polite">{t('settings.crashReportsLoading')}</p>}
      {viewing && (
        <section className="card" id="crash-report-detail" data-testid="crash-report-detail" aria-labelledby="crash-report-detail-title">
          <h4 ref={detailTitleRef} tabIndex={-1} id="crash-report-detail-title" data-testid="crash-report-detail-title">{formatDate(viewing.createdAt)}</h4>
          <p>
            {viewing.source === 'main' ? t('settings.crashReportsSourceMain') : t('settings.crashReportsSourceRenderer')}
            {' · '}
            {kindLabel(viewing.kind)}
            {' · '}
            {viewing.platform}
            {viewing.appVersion ? ` · ${t('settings.crashReportsAppVersion', { version: viewing.appVersion })}` : ''}
            {viewing.nodeVersion ? ` · ${viewing.nodeVersion}` : ''}
          </p>
          <p>{t('settings.crashReportsSent', { sent: viewing.sent ? t('settings.crashReportsSentYes') : t('settings.crashReportsSentNo') })}</p>
          <pre
            data-testid="crash-report-message-full"
            style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxHeight: '30vh', overflow: 'auto' }}
          >
            {viewing.message}
          </pre>
          {viewing.stack && (
            <pre
              data-testid="crash-report-stack"
              style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxHeight: '50vh', overflow: 'auto' }}
            >
              {viewing.stack}
            </pre>
          )}
          <button type="button" className="btn secondary" data-testid="crash-report-detail-close" onClick={() => {
            reportViewRequestRef.current += 1;
            setViewLoading(false);
            setViewing(null);
          }}>
            {t('settings.crashReportsClose')}
          </button>
        </section>
      )}

      {!loading && reports.length > 0 && (
        <button
          type="button"
          className="btn secondary"
          data-testid="crash-reports-delete-all"
          onClick={() => setPendingConfirm({
            title: t('settings.crashReportsDeleteAll'),
            message: t('settings.crashReportsDeleteAllConfirm'),
            confirmLabel: t('settings.crashReportsDeleteAllConfirm'),
            onConfirm: () => void deleteAll(),
          })}
        >
          {t('settings.crashReportsDeleteAll')}
        </button>
      )}
      {pendingConfirm && (
        <ConfirmModal
          title={pendingConfirm.title}
          message={pendingConfirm.message}
          confirmLabel={pendingConfirm.confirmLabel}
          danger={pendingConfirm.danger}
          onConfirm={() => {
            const confirm = pendingConfirm;
            setPendingConfirm(null);
            confirm.onConfirm();
          }}
          onCancel={() => {
            pendingConfirm.onCancel?.();
            setPendingConfirm(null);
          }}
        />
      )}
    </>
  );
}
