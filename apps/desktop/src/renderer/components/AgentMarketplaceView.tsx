import { useEffect, useId, useRef, useState } from 'react';
import type { AgentTemplateLike, BotConfigLike, PublishedAgentLike } from '../types';
import { useT } from '../i18n/useT';
import ConfirmModal, { type PendingConfirm } from './ConfirmModal';

interface Props {
  bots: BotConfigLike[];
  onBack: () => void;
  /** A new bot was created (from a template or a published entry). */
  onBotInstalled: (bot: BotConfigLike) => void;
}

export default function AgentMarketplaceView({ bots, onBack, onBotInstalled }: Props) {
  const t = useT();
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
  const mountedRef = useRef(false);
  const catalogLoadGeneration = useRef(0);
  const actionInFlight = useRef(false);

  // Treat the preview as a keyboard-contained modal and return focus to its opener.
  useEffect(() => {
    if (!preview) return undefined;
    previewCloseRef.current?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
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
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === dialog || !dialog.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || active === dialog || !dialog.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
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
    const requestId = ++catalogLoadGeneration.current;
    setLoading(true);
    setError('');
    try {
      const [tpls, pubs] = await Promise.all([
        window.openBot.listTemplates(),
        window.openBot.listMarketplace(),
      ]);
      if (!mountedRef.current || requestId !== catalogLoadGeneration.current) return;
      setTemplates(tpls);
      setPublished(pubs);
      if (bots.length > 0) setPublishBotId((prev) => prev || bots[0].id);
    } catch (e) {
      if (!mountedRef.current || requestId !== catalogLoadGeneration.current) return;
      setError(e instanceof Error ? e.message : t('marketplace.loadError'));
    } finally {
      if (mountedRef.current && requestId === catalogLoadGeneration.current) setLoading(false);
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    void load();
    return () => {
      mountedRef.current = false;
      catalogLoadGeneration.current += 1;
    };
    // Load once on mount; bots are passed in as props.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const useTemplate = async (tpl: AgentTemplateLike) => {
    if (!mountedRef.current || actionInFlight.current) return;
    actionInFlight.current = true;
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
      if (!mountedRef.current) return;
      setNotice(t('marketplace.createdOk', { name: bot.name }));
      onBotInstalled(bot);
    } catch (e) {
      if (!mountedRef.current) return;
      setError(e instanceof Error ? e.message : t('marketplace.loadError'));
    } finally {
      actionInFlight.current = false;
      if (mountedRef.current) setBusyId(null);
    }
  };

  const install = async (entry: PublishedAgentLike) => {
    if (!mountedRef.current || actionInFlight.current) return;
    actionInFlight.current = true;
    setBusyId(`pub:${entry.id}`);
    setError('');
    setNotice('');
    try {
      const bot = await window.openBot.installMarketplace(entry.id);
      if (!mountedRef.current) return;
      setNotice(t('marketplace.installedOk', { name: bot.name }));
      await load();
      if (!mountedRef.current) return;
      onBotInstalled(bot);
    } catch (e) {
      if (!mountedRef.current) return;
      setError(e instanceof Error ? e.message : t('marketplace.loadError'));
    } finally {
      actionInFlight.current = false;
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
    if (!mountedRef.current || actionInFlight.current) return;
    actionInFlight.current = true;
    setBusyId(`pub:${entry.id}`);
    setError('');
    setNotice('');
    try {
      await window.openBot.uninstallMarketplace(entry.id);
      if (!mountedRef.current) return;
      await load();
    } catch (e) {
      if (!mountedRef.current) return;
      setError(e instanceof Error ? e.message : t('marketplace.loadError'));
    } finally {
      actionInFlight.current = false;
      if (mountedRef.current) setBusyId(null);
    }
  };

  const publish = async () => {
    const bot = bots.find((b) => b.id === publishBotId);
    if (!bot || !mountedRef.current || actionInFlight.current) return;
    actionInFlight.current = true;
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
      if (!mountedRef.current) return;
      setError(e instanceof Error ? e.message : t('marketplace.loadError'));
    } finally {
      actionInFlight.current = false;
      if (mountedRef.current) setBusyId(null);
    }
  };

  if (loading) {
    return (
      <div className="panel">
        <p>{t('marketplace.loading')}</p>
      </div>
    );
  }

  return (
    <div className="panel">
      <button type="button" className="btn secondary" data-testid="marketplace-view-back" onClick={onBack}>{t('marketplace.back')}</button>
      <h2>{t('marketplace.title')}</h2>
      <p className="hint">{t('marketplace.localNote')}</p>
      {error && (
        <>
          <p className="error">{error}</p>
          {/* v0.71 (audit): the marketplace load had a loading line and
              an error but no retry — leaving the view was the only way
              to reload. */}
          <button className="btn secondary" data-testid="marketplace-retry" onClick={() => void load()}>
            {t('marketplace.retry')}
          </button>
        </>
      )}
      {notice && <p className="success">{notice}</p>}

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
                disabled={busyId !== null}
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
                disabled={busyId !== null}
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
          <select value={publishBotId} onChange={(e) => setPublishBotId(e.target.value)}>
            {bots.map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <input
            value={publishDescription}
            onChange={(e) => setPublishDescription(e.target.value)}
            placeholder={t('marketplace.publishDescriptionPlaceholder')}
          />
        </div>
        <button
          className="btn"
          disabled={!publishBotId || busyId !== null}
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
                disabled={busyId !== null}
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
    </div>
  );
}
