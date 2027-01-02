import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { AgentTemplateLike, BotConfigLike, PublishedAgentLike } from '../types';
import { useT } from '../i18n/useT';
import { redactDisplayValue } from './displayValueRedaction';
import ConfirmModal, { type PendingConfirm } from './ConfirmModal';

interface Props {
  bots: BotConfigLike[];
  onBack: () => void;
  /** A new bot was created (from a template or a published entry). */
  onBotInstalled: (bot: BotConfigLike) => void;
}

const EMPTY_LIVE_REGION_STYLE = {
  position: 'absolute',
  width: '1px',
  height: '1px',
  padding: 0,
  margin: '-1px',
  overflow: 'hidden',
  clip: 'rect(0, 0, 0, 0)',
  whiteSpace: 'nowrap',
  border: 0,
} as const;

export default function AgentMarketplaceView({ bots, onBack, onBotInstalled }: Props) {
  const t = useT();
  const publishFormBaseId = useId();
  const publishBotSelectId = `${publishFormBaseId}-bot`;
  const publishDescriptionInputId = `${publishFormBaseId}-description`;
  const [templates, setTemplates] = useState<AgentTemplateLike[]>([]);
  const [published, setPublished] = useState<PublishedAgentLike[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [publishBotId, setPublishBotId] = useState('');
  const [publishDescription, setPublishDescription] = useState('');
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  // v0.77 (UI parity §3.7): template / published entry being previewed
  // (full system prompt + tools) before install — the cards only show
  // the short description.
  const [preview, setPreview] = useState<
    | { kind: 'template'; tpl: AgentTemplateLike }
    | { kind: 'published'; entry: PublishedAgentLike }
    | null
  >(null);
  const previewTitleId = useId();
  const previewDescriptionId = useId();
  const previewDialogRef = useRef<HTMLDivElement | null>(null);
  const previewCloseRef = useRef<HTMLButtonElement | null>(null);
  const previewOpenerRef = useRef<HTMLElement | null>(null);
  const hasLoadedRef = useRef(false);
  const mountedRef = useRef(false);
  const loadGenerationRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadGenerationRef.current += 1;
    };
  }, []);

  // Treat the preview as a keyboard-contained modal and return focus to its opener.
  useLayoutEffect(() => {
    if (!preview) return undefined;
    previewCloseRef.current?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setPreview(null);
        return;
      }
      if (e.key !== 'Tab') return;
      const dialog = previewDialogRef.current;
      if (!dialog) return;
      const selector = [
        'a[href]', 'area[href]', 'button:not([disabled])',
        'input:not([disabled]):not([type="hidden"])', 'select:not([disabled])',
        'textarea:not([disabled])', '[contenteditable="true"]',
        '[tabindex]:not([tabindex="-1"])',
      ].join(', ');
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(selector))
        .filter((element) =>
          element.tabIndex >= 0 &&
          !element.matches(':disabled, [hidden], [aria-disabled="true"]') &&
          element.getClientRects().length > 0 &&
          getComputedStyle(element).visibility === 'visible' &&
          !element.closest('[inert], [aria-hidden="true"], [aria-disabled="true"]'),
        );
      if (focusable.length === 0) {
        e.preventDefault();
        dialog.focus();
        return;
      }
      const activeIndex = focusable.indexOf(document.activeElement as HTMLElement);
      e.preventDefault();
      if (e.shiftKey) {
        const previousIndex = activeIndex <= 0 ? focusable.length - 1 : activeIndex - 1;
        focusable[previousIndex].focus();
      } else {
        const nextIndex =
          activeIndex < 0 || activeIndex >= focusable.length - 1 ? 0 : activeIndex + 1;
        focusable[nextIndex].focus();
      }
    };

    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      const opener = previewOpenerRef.current;
      const canRestoreFocus = (element: HTMLElement | null): element is HTMLElement =>
        Boolean(
          element &&
          element.isConnected &&
          element !== document.body &&
          element !== document.documentElement &&
          !element.matches(':disabled, [hidden], [aria-disabled="true"]') &&
          element.getClientRects().length > 0 &&
          getComputedStyle(element).visibility === 'visible' &&
          !element.closest('[inert], [aria-hidden="true"], [aria-disabled="true"]'),
        );
      if (canRestoreFocus(opener)) {
        opener.focus();
        if (document.activeElement === opener) return;
      }
      document.querySelector<HTMLButtonElement>('[data-testid="marketplace-view-back"]')?.focus();
    };
  }, [preview]);

  const load = async () => {
    if (!mountedRef.current) return;
    const requestId = ++loadGenerationRef.current;
    const isCurrent = () => mountedRef.current && loadGenerationRef.current === requestId;
    // Keep the loaded view mounted during refreshes so live regions stay
    // in the DOM when operation feedback is updated.
    if (!hasLoadedRef.current) setLoading(true);
    setError('');
    try {
      const [tpls, pubs] = await Promise.all([
        window.openBot.listTemplates(),
        window.openBot.listMarketplace(),
      ]);
      if (!isCurrent()) return;
      setTemplates(tpls);
      setPublished(pubs);
      if (bots.length > 0) setPublishBotId((prev) => prev || bots[0].id);
      hasLoadedRef.current = true;
    } catch (e) {
      if (isCurrent()) setError(String(redactDisplayValue(e instanceof Error ? e.message : t('marketplace.loadError'))));
    } finally {
      if (isCurrent()) setLoading(false);
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    void load();
    // Load once on mount; bots are passed in as props.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    return () => {
      mountedRef.current = false;
      loadGenerationRef.current += 1;
    };
  }, []);

  const useTemplate = async (tpl: AgentTemplateLike) => {
    if (!mountedRef.current) return;
    setBusyId(`tpl:${tpl.id}`);
    setError('');
    setNotice('');
    try {
      const bot = await window.openBot.createBot({
        name: tpl.name,
        providerId: tpl.providerId ?? 'xai',
        model: tpl.model ?? '',
        systemPrompt: tpl.systemPrompt,
      });
      onBotInstalled(bot);
      if (mountedRef.current) setNotice(t('marketplace.createdOk', { name: bot.name }));
    } catch (e) {
      if (mountedRef.current) setError(String(redactDisplayValue(e instanceof Error ? e.message : t('marketplace.loadError'))));
    } finally {
      if (mountedRef.current) setBusyId(null);
    }
  };

  const install = async (entry: PublishedAgentLike) => {
    if (!mountedRef.current) return;
    setBusyId(`pub:${entry.id}`);
    setError('');
    setNotice('');
    try {
      const bot = await window.openBot.installMarketplace(entry.id);
      if (mountedRef.current) setNotice(t('marketplace.installedOk', { name: bot.name }));
      if (mountedRef.current) await load();
      onBotInstalled(bot);
    } catch (e) {
      if (mountedRef.current) setError(String(redactDisplayValue(e instanceof Error ? e.message : t('marketplace.loadError'))));
    } finally {
      if (mountedRef.current) setBusyId(null);
    }
  };

  const uninstall = (entry: PublishedAgentLike) => {
    setPendingConfirm({
      title: t('marketplace.title'),
      message: t('marketplace.uninstallConfirm', { name: entry.name }),
      confirmLabel: t('marketplace.uninstall'),
      onConfirm: () => void doUninstall(entry),
    });
  };

  const doUninstall = async (entry: PublishedAgentLike) => {
    if (!mountedRef.current) return;
    setBusyId(`pub:${entry.id}`);
    setError('');
    setNotice('');
    try {
      await window.openBot.uninstallMarketplace(entry.id);
      if (mountedRef.current) await load();
    } catch (e) {
      if (mountedRef.current) setError(String(redactDisplayValue(e instanceof Error ? e.message : t('marketplace.loadError'))));
    } finally {
      if (mountedRef.current) setBusyId(null);
    }
  };

  const publish = async () => {
    const bot = bots.find((b) => b.id === publishBotId);
    if (!mountedRef.current || !bot) return;
    setBusyId('publish');
    setError('');
    setNotice('');
    try {
      const entry = await window.openBot.publishAgent(bot.id, {
        description: publishDescription.trim(),
      });
      if (!mountedRef.current) return;
      setNotice(t('marketplace.publishOk', { name: entry.name }));
      setPublishDescription('');
      await load();
    } catch (e) {
      if (mountedRef.current) setError(String(redactDisplayValue(e instanceof Error ? e.message : t('marketplace.loadError'))));
    } finally {
      if (mountedRef.current) setBusyId(null);
    }
  };

  return (
    <div className="panel">
      <button type="button" className="btn secondary" data-testid="marketplace-view-back" onClick={onBack}>{t('marketplace.back')}</button>
      <h2>{t('marketplace.title')}</h2>
      <p className="hint">{t('marketplace.localNote')}</p>
      <p
        className={error ? 'error' : undefined}
        role="alert"
        aria-live="assertive"
        aria-atomic="true"
        data-testid="agent-marketplace-error"
        style={error ? undefined : EMPTY_LIVE_REGION_STYLE}
      >
        {error}
      </p>
      {error && (
        /* Keep retry conditional; the alert live region above remains mounted. */
        <button className="btn secondary" data-testid="marketplace-retry" onClick={() => void load()}>
          {t('marketplace.retry')}
        </button>
      )}
      <p
        className={loading ? 'hint' : notice ? 'success' : undefined}
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-testid="agent-marketplace-status"
        style={loading || notice ? undefined : EMPTY_LIVE_REGION_STYLE}
      >
        {loading ? t('marketplace.loading') : notice}
      </p>

      {!loading && <>
      <section className="card">
        <h3>{t('marketplace.templatesTitle')}</h3>
        {templates.map((tpl) => (
          <div key={tpl.id} className="card">
            <h3>
              {tpl.name} <span className="badge">{t(`marketplace.category.${tpl.category}`)}</span>
            </h3>
            <p>{tpl.description}</p>
            <p className="hint">
              {t('marketplace.suggestedTools')} {tpl.suggestedTools.join(', ')}
            </p>
            <div className="row">
              <button
                className="btn secondary"
                onClick={(event) => {
                  previewOpenerRef.current = event.currentTarget;
                  setPreview({ kind: 'template', tpl });
                }}
              >
                {t('marketplace.preview')}
              </button>
              <button
                className="btn"
                disabled={busyId === `tpl:${tpl.id}`}
                onClick={() => void useTemplate(tpl)}
              >
                {t('marketplace.useTemplate')}
              </button>
            </div>
          </div>
        ))}
      </section>

      <section className="card">
        <h3>{t('marketplace.publishedTitle')}</h3>
        {published.length === 0 && <p className="empty">{t('marketplace.emptyPublished')}</p>}
        {published.map((entry) => (
          <div key={entry.id} className="card">
            <h3>{entry.name}</h3>
            <p>{entry.description || entry.config.systemPrompt}</p>
            <p className="hint">
              {t('marketplace.author', { author: entry.author })} ·{' '}
              {t('marketplace.installs', { count: entry.installs })}
            </p>
            <div className="row">
              <button
                className="btn secondary"
                onClick={(event) => {
                  previewOpenerRef.current = event.currentTarget;
                  setPreview({ kind: 'published', entry });
                }}
              >
                {t('marketplace.preview')}
              </button>
              <button
                className="btn"
                disabled={busyId === `pub:${entry.id}`}
                onClick={() => void install(entry)}
              >
                {t('marketplace.install')}
              </button>
              <button
                className="btn secondary"
                disabled={busyId === `pub:${entry.id}`}
                onClick={() => void uninstall(entry)}
              >
                {t('marketplace.uninstall')}
              </button>
            </div>
          </div>
        ))}
      </section>

      <section className="card">
        <h3>{t('marketplace.publishTitle')}</h3>
        <div className="field">
          <label htmlFor={publishBotSelectId}>{t('marketplace.publishBotLabel')}</label>
          <select id={publishBotSelectId} value={publishBotId} onChange={(e) => setPublishBotId(e.target.value)}>
            {bots.map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor={publishDescriptionInputId}>{t('marketplace.publishDescriptionLabel')}</label>
          <input
            id={publishDescriptionInputId}
            value={publishDescription}
            onChange={(e) => setPublishDescription(e.target.value)}
            placeholder={t('marketplace.publishDescriptionPlaceholder')}
          />
        </div>
        <button
          className="btn"
          disabled={!publishBotId || busyId === 'publish'}
          onClick={() => void publish()}
        >
          {t('marketplace.publishButton')}
        </button>
      </section>
      {preview && (
        <div className="modal-backdrop" onClick={() => setPreview(null)}>
          <div
            ref={previewDialogRef}
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby={previewTitleId}
            aria-describedby={previewDescriptionId}
            data-testid="marketplace-preview"
            tabIndex={-1}
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id={previewTitleId}>{preview.kind === 'template' ? preview.tpl.name : preview.entry.name}</h2>
            <p id={previewDescriptionId}>
              {preview.kind === 'template'
                ? preview.tpl.description
                : preview.entry.description || preview.entry.config.systemPrompt}
            </p>
            <p className="hint">
              {preview.kind === 'template'
                ? `${preview.tpl.providerId ?? 'xai'} · ${preview.tpl.model ?? ''}`
                : `${preview.entry.config.providerId} · ${preview.entry.config.model}`}
              {preview.kind === 'published' &&
                ` · ${t('marketplace.author', { author: preview.entry.author })} · ${t('marketplace.installs', { count: preview.entry.installs })}`}
            </p>
            {preview.kind === 'template' && preview.tpl.suggestedTools.length > 0 && (
              <p className="hint">
                {t('marketplace.suggestedTools')} {preview.tpl.suggestedTools.join(', ')}
              </p>
            )}
            <h3>{t('marketplace.previewSystemPrompt')}</h3>
            <pre style={{ whiteSpace: 'pre-wrap' }}>
              {preview.kind === 'template' ? preview.tpl.systemPrompt : preview.entry.config.systemPrompt}
            </pre>
            <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
              <button ref={previewCloseRef} className="btn secondary" data-testid="marketplace-preview-close" onClick={() => setPreview(null)}>
                {t('marketplace.previewClose')}
              </button>
              <button
                className="btn"
                data-testid="marketplace-preview-action"
                disabled={
                  preview.kind === 'template'
                    ? busyId === `tpl:${preview.tpl.id}`
                    : busyId === `pub:${preview.entry.id}`
                }
                onClick={() => {
                  const p = preview;
                  setPreview(null);
                  if (p.kind === 'template') void useTemplate(p.tpl);
                  else void install(p.entry);
                }}
              >
                {preview.kind === 'template' ? t('marketplace.useTemplate') : t('marketplace.install')}
              </button>
            </div>
          </div>
        </div>
      )}
      {pendingConfirm && (
        <ConfirmModal
          title={pendingConfirm.title}
          message={pendingConfirm.message}
          confirmLabel={pendingConfirm.confirmLabel}
          onCancel={() => setPendingConfirm(null)}
          onConfirm={() => {
            const c = pendingConfirm;
            setPendingConfirm(null);
            c.onConfirm();
          }}
        />
      )}
      </>}
    </div>
  );
}
