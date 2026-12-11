import { useCallback, useEffect, useRef, useState } from 'react';
import type { McpAppFullViewLike, McpAppViewLike } from '../types';
import { useT } from '../i18n/useT';
import { MCP_APP_SANDBOX, SAMPLE_APP_HTML, buildRendererAppSrcdoc, formatAppBytes } from './mcpApps';
import McpAppSecurityReview, { buildReviewFromApp } from './McpAppSecurityReview';
import McpAppsPanelV11 from './McpAppsPanelV11';

interface Props {
  onBack: () => void;
}

/**
 * MCP Apps view (v0.98, wave T6): list the interactive apps a server
 * returned and render the selected one in a sandboxed iframe.
 *
 * Safety: the iframe always uses sandbox="allow-scripts" (no
 * allow-same-origin, no top navigation, no forms, no popups) and a
 * strict CSP is baked into the srcDoc document (see mcpApps.ts, which
 * mirrors packages/core/src/mcp/apps.ts). The app HTML itself is never
 * written to disk — it lives in main-process memory only.
 */
export default function McpAppsView({ onBack }: Props) {
  const t = useT();
  const [apps, setApps] = useState<McpAppViewLike[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selected, setSelected] = useState<McpAppFullViewLike | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // v1.05: the user confirmed running this app after reading the security
  // review (only meaningful for apps that need confirmation — tool-result has no
  // review yet). Sample/manual apps run immediately, no confirmation needed.
  const [approvedId, setApprovedId] = useState<string | null>(null);
  // v1.14 (Team T6): toggle the MCP Apps panel v11 (gallery, template,
  // permissions, CSP). Hidden by default (progressive disclosure).
  const [showV11Panel, setShowV11Panel] = useState(false);
  const actionInFlight = useRef(false);
  const mountedRef = useRef(false);
  const appsLoadGeneration = useRef(0);

  const refresh = useCallback(async () => {
    if (!mountedRef.current) return;
    const requestId = ++appsLoadGeneration.current;
    if (typeof window.openBot.listMcpApps !== 'function') {
      if (mountedRef.current && requestId === appsLoadGeneration.current) {
        setLoading(false);
        setError(t('mcpApps.openFailed', { message: 'listMcpApps' }));
      }
      return;
    }
    try {
      const next = await window.openBot.listMcpApps();
      if (!mountedRef.current || requestId !== appsLoadGeneration.current) return;
      setApps(next);
      setError('');
    } catch (err) {
      if (!mountedRef.current || requestId !== appsLoadGeneration.current) return;
      setError(t('mcpApps.openFailed', { message: (err as Error).message }));
    } finally {
      if (mountedRef.current && requestId === appsLoadGeneration.current) setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    mountedRef.current = true;
    void refresh();
    return () => {
      mountedRef.current = false;
      appsLoadGeneration.current += 1;
    };
  }, [refresh]);

  useEffect(() => {
    if (typeof window.openBot.onMcpAppsChanged !== 'function') return undefined;
    return window.openBot.onMcpAppsChanged((next) => {
      if (!mountedRef.current) return;
      // IPC push state is newer than every outstanding list snapshot.
      appsLoadGeneration.current += 1;
      setApps(next);
      setError('');
      setSelectedId((current) =>
        current !== null && next.some((a) => a.id === current) ? current : null,
      );
    });
  }, []);

  useEffect(() => {
    if (selectedId === null) {
      setSelected(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const full = await window.openBot.getMcpApp(selectedId);
        if (!cancelled) setSelected(full);
      } catch (err) {
        if (!cancelled) setError(t('mcpApps.openFailed', { message: (err as Error).message }));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedId, t]);

  const openSample = async () => {
    if (
      !mountedRef.current ||
      actionInFlight.current ||
      typeof window.openBot.openMcpApp !== 'function'
    ) return;
    actionInFlight.current = true;
    setBusy(true);
    setError('');
    try {
      const opened = await window.openBot.openMcpApp({
        serverName: 'open-bot',
        title: t('mcpApps.sampleTitle'),
        html: SAMPLE_APP_HTML,
        origin: 'sample',
      });
      if (!mountedRef.current) return;
      setSelectedId(opened.id);
      await refresh();
    } catch (err) {
      if (!mountedRef.current) return;
      setError(t('mcpApps.openFailed', { message: (err as Error).message }));
    } finally {
      actionInFlight.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };

  const closeApp = async (id: string) => {
    if (
      !mountedRef.current ||
      actionInFlight.current ||
      typeof window.openBot.closeMcpApp !== 'function'
    ) return;
    actionInFlight.current = true;
    setBusy(true);
    setError('');
    try {
      await window.openBot.closeMcpApp(id);
      if (!mountedRef.current) return;
      if (selectedId === id) setSelectedId(null);
      if (approvedId === id) setApprovedId(null);
      await refresh();
    } catch (err) {
      if (!mountedRef.current) return;
      setError(t('mcpApps.closeFailed', { message: (err as Error).message }));
    } finally {
      actionInFlight.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };

  // v1.05: security review of the selected app (cautiously inferred from
  // the app list data — see McpAppSecurityReview.tsx). An app that needs
  // confirmation only renders its iframe after the user clicks "Run".
  const selectedReview = selected !== null ? buildReviewFromApp(selected) : null;
  const needsApproval =
    selectedReview !== null && selectedReview.runNeedsConfirmation && approvedId !== selected?.id;
  const showFrame = selected !== null && !needsApproval;

  return (
    <div className="panel">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2>{t('mcpApps.title')}</h2>
        <button className="btn secondary" onClick={onBack}>{t('mcp.back')}</button>
      </div>
      <p style={{ color: 'var(--text-dim)', margin: '4px 0 12px' }}>{t('mcpApps.sandboxNote')}</p>
      <div className="row" style={{ gap: 8, marginBottom: 12 }}>
        <button className="btn secondary" onClick={() => void refresh()} disabled={loading}>
          {loading ? t('mcpApps.loading') : t('mcpApps.refresh')}
        </button>
        <button className="btn secondary" onClick={() => void openSample()} disabled={busy}>
          {t('mcpApps.openSample')}
        </button>
        <button className="btn secondary" onClick={() => setShowV11Panel((v) => !v)}>
          {t('mcpAppsPanelV11.title')}
        </button>
        <span style={{ color: 'var(--text-dim)' }}>{t('mcpApps.appsCount', { count: String(apps.length) })}</span>
      </div>
      {showV11Panel && <McpAppsPanelV11 />}
      {error !== '' && <p className="error" role="alert" aria-atomic="true" data-testid="mcp-apps-view-error">{error}</p>}
      {loading ? (
        <p className="empty">{t('mcpApps.loading')}</p>
      ) : apps.length === 0 ? (
        <p className="empty">
          {t('mcpApps.empty')}
          <br />
          {t('mcpApps.emptyHint')}
        </p>
      ) : (
        <ul className="task-list">
          {apps.map((app) => (
            <li key={app.id}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <button
                  className="btn secondary"
                  style={{ textAlign: 'left' }}
                  onClick={() => setSelectedId(app.id)}
                >
                  <strong>{app.title}</strong>
                </button>
                <button className="btn secondary" onClick={() => void closeApp(app.id)} disabled={busy}>
                  {t('mcpApps.close')}
                </button>
              </div>
              <p style={{ margin: '6px 0 0', color: 'var(--text-dim)' }}>
                {t('mcpApps.server', { name: app.serverName })}
                {app.toolName ? ` · ${t('mcpApps.tool', { name: app.toolName })}` : ''} ·{' '}
                {t('mcpApps.size', { size: formatAppBytes(app.htmlBytes) })} ·{' '}
                {t(`mcpApps.origin.${app.origin}`)}
              </p>
            </li>
          ))}
        </ul>
      )}
      {selectedId !== null && (
        <div style={{ marginTop: 16 }}>
          {selected === null ? (
            <p className="empty">{t('mcpApps.loading')}</p>
          ) : (
            <>
              <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
                <h3 style={{ margin: 0 }}>{selected.title}</h3>
                <button className="btn secondary" onClick={() => setSelectedId(null)}>
                  {t('mcpApps.close')}
                </button>
              </div>
              {selectedReview !== null && (
                <McpAppSecurityReview
                  review={selectedReview}
                  onApprove={
                    selectedReview.runNeedsConfirmation
                      ? () => setApprovedId(selected.id)
                      : undefined
                  }
                  onReject={
                    selectedReview.runNeedsConfirmation
                      ? () => setSelectedId(null)
                      : undefined
                  }
                />
              )}
              {showFrame && (
                <iframe
                  title={selected.title}
                  sandbox={MCP_APP_SANDBOX}
                  srcDoc={buildRendererAppSrcdoc(selected.title, selected.html)}
                  style={{ width: '100%', height: 420, border: '1px solid var(--border)', borderRadius: 8 }}
                />
              )}
            </>
          )}
        </div>
      )}
      {selectedId === null && apps.length > 0 && (
        <p className="empty">{t('mcpApps.selectHint')}</p>
      )}
    </div>
  );
}
