/**
 * A2A client view (P1-2, v0.31): enter an external agent URL, read its
 * Agent Card, then save it to the trusted list; send a trial task to a
 * trusted agent.
 *
 * Only the user may trust an agent here (IPC \`a2a:trusted-add\` reads the
 * card before saving). The bot's \`a2a_send\` tool can only call agents
 * on this list — the bot cannot add unknown agents by itself.
 */
import { useEffect, useId, useRef, useState } from 'react';
import type { A2aCardVerificationView, A2aSendResultView, TrustedA2aAgentView } from '../types';
import { useLocale, useT } from '../i18n/useT';
import { copyTextToClipboard } from './clipboard';
import ConfirmModal, { type PendingConfirm } from './ConfirmModal';
import A2aNetworkSettings from './A2aNetworkSettings';
import './A2aClientView.css';

interface Props {
  onBack: () => void;
}

export default function A2aClientView({ onBack }: Props) {
  const t = useT();
  const locale = useLocale();
  const urlInputId = useId();
  const tokenInputId = useId();
  const messageInputId = useId();
  const [agents, setAgents] = useState<TrustedA2aAgentView[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');
  const [trusting, setTrusting] = useState(false);
  // Trial task: selected agent + message + result.
  const [selectedUrl, setSelectedUrl] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<A2aSendResultView | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  // v0.97: Agent Card verification results, keyed by agent baseUrl.
  const [verifyResults, setVerifyResults] = useState<Record<string, A2aCardVerificationView>>({});
  const [verifyingUrl, setVerifyingUrl] = useState<string | null>(null);
  const [taskResultCopyState, setTaskResultCopyState] = useState<{
    taskId: string;
    text: string;
    result: 'copied' | 'failed';
  } | null>(null);
  const taskResultCopyRequestRef = useRef(0);

  const clearVerification = (baseUrl: string) => {
    setVerifyResults((prev) => {
      if (!Object.prototype.hasOwnProperty.call(prev, baseUrl)) return prev;
      const next = { ...prev };
      delete next[baseUrl];
      return next;
    });
  };

  const load = async () => {
    setLoading(true);
    setLoadFailed(false);
    setError('');
    try {
      setAgents(await window.openBot.listTrustedA2aAgents());
    } catch {
      setLoadFailed(true);
      setError(t('a2a.loadError'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // Load once when the screen opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const trust = async () => {
    if (!url.trim() || trusting) return;
    setTrusting(true);
    setError('');
    setNotice('');
    try {
      const added = await window.openBot.addTrustedA2aAgent(url.trim(), token.trim() || undefined);
      clearVerification(added.baseUrl);
      setAgents((prev) => [...prev.filter((a) => a.baseUrl !== added.baseUrl), added]);
      setNotice(t('a2a.trustedOk', { name: added.name }));
      setUrl('');
      setToken('');
    } catch {
      setError(t('a2a.actionError'));
    } finally {
      setTrusting(false);
    }
  };

  const remove = (agent: TrustedA2aAgentView) => {
    setPendingConfirm({
      title: t('a2a.title'),
      message: t('a2a.removeConfirm', { name: agent.name }),
      confirmLabel: t('a2a.remove'),
      onConfirm: () => void doRemove(agent),
    });
  };

  const doRemove = async (agent: TrustedA2aAgentView) => {
    setError('');
    setNotice('');
    try {
      setAgents(await window.openBot.removeTrustedA2aAgent(agent.baseUrl));
      clearVerification(agent.baseUrl);
      if (selectedUrl === agent.baseUrl) {
        setSelectedUrl(null);
        setResult(null);
      }
      setNotice(t('a2a.removedOk', { name: agent.name }));
    } catch {
      setError(t('a2a.actionError'));
    }
  };

  const sendTest = async () => {
    if (!selectedUrl || !message.trim() || sending) return;
    setSending(true);
    setError('');
    setNotice('');
    setResult(null);
    try {
      setResult(await window.openBot.sendToTrustedA2aAgent(selectedUrl, message.trim()));
    } catch {
      setError(t('a2a.actionError'));
    } finally {
      setSending(false);
    }
  };

  const copyTaskResult = async (taskId: string, text: string) => {
    const requestId = ++taskResultCopyRequestRef.current;
    setTaskResultCopyState(null);
    const copied = await copyTextToClipboard(text);
    if (requestId !== taskResultCopyRequestRef.current) return;
    setTaskResultCopyState({ taskId, text, result: copied ? 'copied' : 'failed' });
  };

  // v0.97: verify an agent's card (protocol version + Ed25519
  // signature) without trusting it. The result stays on the card so
  // the user can compare fingerprints before trusting a new key.
  const verify = async (agent: TrustedA2aAgentView) => {
    if (verifyingUrl) return;
    setVerifyingUrl(agent.baseUrl);
    clearVerification(agent.baseUrl);
    setError('');
    try {
      const checked = await window.openBot.verifyA2aCard(agent.baseUrl);
      setVerifyResults((prev) => ({ ...prev, [agent.baseUrl]: checked }));
    } catch {
      setError(t('a2a.actionError'));
    } finally {
      setVerifyingUrl(null);
    }
  };

  const displayedTaskResult = result ? result.text || t('a2a.emptyResult') : '';
  const taskResultCopyStatus =
    result && taskResultCopyState?.taskId === result.taskId && taskResultCopyState.text === displayedTaskResult
      ? t(taskResultCopyState.result === 'copied' ? 'a2a.copiedResult' : 'a2a.copyFailed')
      : '';

  return (
    <div className="main a2a-client-workspace" aria-busy={loading || trusting || sending}>
      <header className="a2a-client-workspace__header">
        <div className="a2a-client-workspace__heading">
          <h2 className="a2a-client-workspace__title">
            <span aria-hidden="true">🔗</span> {t('a2a.title')}
          </h2>
          <p className="a2a-client-workspace__intro">{t('a2a.intro')}</p>
        </div>
        <button className="a2a-client-button a2a-client-button--secondary" type="button" onClick={onBack}>
          {t('a2a.back')}
        </button>
      </header>

      {error && (
        <div className="a2a-client-workspace__error" role="alert">
          <p className="a2a-client-workspace__message a2a-client-workspace__message--error">{error}</p>
          {loadFailed && (
            <button
              className="a2a-client-button a2a-client-button--secondary"
              data-testid="a2a-retry"
              type="button"
              onClick={() => void load()}
              disabled={loading}
            >
              {t('a2a.retry')}
            </button>
          )}
        </div>
      )}
      {notice && <p className="a2a-client-workspace__message a2a-client-workspace__message--success" role="status" aria-live="polite">{notice}</p>}

      <section className="a2a-client-panel a2a-client-trust" aria-labelledby="a2a-client-trust-title">
        <div className="a2a-client-panel__heading">
          <div>
              <h3 id="a2a-client-trust-title">{t('a2a.trustButton')}</h3>
          </div>
          <span className="a2a-client-panel__step">01</span>
        </div>
        <div className="a2a-client-form-grid">
          <label className="a2a-client-field" htmlFor={urlInputId}>
            <span>{t('a2a.urlLabel')}</span>
            <input
              id={urlInputId}
              type="text"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder={t('a2a.urlPlaceholder')}
              autoComplete="url"
              spellCheck={false}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void trust();
                }
              }}
            />
          </label>
          <label className="a2a-client-field" htmlFor={tokenInputId}>
            <span>{t('a2a.tokenLabel')}</span>
            <input
              id={tokenInputId}
              type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              autoComplete="off"
              spellCheck={false}
            />
          </label>
        </div>
        <div className="a2a-client-panel__footer">
          <button className="a2a-client-button a2a-client-button--primary" type="button" onClick={() => void trust()} disabled={trusting || !url.trim()}>
            {trusting ? t('a2a.trusting') : t('a2a.trustButton')}
          </button>
        </div>
      </section>

      <section className="a2a-client-panel" aria-labelledby="a2a-client-agents-title">
        <div className="a2a-client-panel__heading">
          <div>
            <h3 id="a2a-client-agents-title">{t('a2a.trustedTitle')}</h3>
          </div>
          <span className="a2a-client-panel__count" aria-hidden="true">{agents.length}</span>
        </div>

        {loading ? (
          <p className="a2a-client-workspace__muted" role="status">{t('a2a.loading')}</p>
        ) : agents.length === 0 ? (
          <div className="a2a-client-empty" role="status">
            <span className="a2a-client-empty__icon" aria-hidden="true">◎</span>
            <strong>{t('a2a.empty')}</strong>
          </div>
        ) : (
          <div className="a2a-client-agent-grid">
            {agents.map((agent) => (
              <article key={agent.baseUrl} className="a2a-client-agent">
                <div className="a2a-client-agent__header">
                  <div className="a2a-client-agent__identity">
                    <h4>{agent.name}</h4>
                    <code>{agent.baseUrl}</code>
                  </div>
                  <span className="a2a-client-agent__trusted">{t('a2a.trustedAt', { date: new Date(agent.trustedAt).toLocaleString(locale) })}</span>
                </div>
                {agent.description && <p className="a2a-client-agent__description">{agent.description}</p>}
                <div className="a2a-client-agent__metadata">
                  {(agent.skills ?? []).length > 0 && <span>{t('a2a.skills', { skills: (agent.skills ?? []).map((s) => s.id).join(', ') })}</span>}
                  {agent.streaming && <span className="a2a-client-agent__capability">{t('a2a.streaming')}</span>}
                </div>
                <div className="a2a-client-agent__actions">
                  <button className="a2a-client-button a2a-client-button--secondary" type="button" onClick={() => setSelectedUrl(agent.baseUrl)}>
                    {t('a2a.sendTitle')}
                  </button>
                  <button
                    className="a2a-client-button a2a-client-button--secondary"
                    type="button"
                    onClick={() => void verify(agent)}
                    disabled={verifyingUrl !== null}
                  >
                    {verifyingUrl === agent.baseUrl ? t('a2a.v097.verifying') : t('a2a.v097.verifyButton')}
                  </button>
                  <button className="a2a-client-button a2a-client-button--danger" type="button" onClick={() => remove(agent)}>
                    {t('a2a.remove')}
                  </button>
                </div>
                {verifyResults[agent.baseUrl] && (
                  <div className="a2a-client-verification" aria-live="polite">
                    <p className="a2a-client-verification__title">{t('a2a.v097.verifyButton')}</p>
                    <p>
                      {verifyResults[agent.baseUrl].signature.present
                        ? verifyResults[agent.baseUrl].signature.valid
                          ? t('a2a.v097.verifySigned', { keyId: (verifyResults[agent.baseUrl].signature.keyId ?? '').slice(0, 16) })
                          : t('a2a.v097.verifyInvalid')
                        : t('a2a.v097.verifyUnsigned')}
                    </p>
                    {verifyResults[agent.baseUrl].signature.present && (
                      <p className="a2a-client-workspace__muted">
                        {verifyResults[agent.baseUrl].signature.trustedBefore
                          ? t('a2a.v097.verifyKeyKnown')
                          : t('a2a.v097.verifyKeyNew')}
                      </p>
                    )}
                    <p className="a2a-client-workspace__muted">
                      {verifyResults[agent.baseUrl].version.ok
                        ? t('a2a.v097.verifyVersion', { negotiated: verifyResults[agent.baseUrl].version.negotiated ?? '?' })
                        : t('a2a.v097.verifyVersionIncompatible')}
                    </p>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      {selectedUrl && (
        <section className="a2a-client-panel a2a-client-trial" aria-labelledby="a2a-client-trial-title">
          <div className="a2a-client-panel__heading">
            <div>
              <h3 id="a2a-client-trial-title">{t('a2a.sendTitle')}</h3>
            </div>
            <span className="a2a-client-panel__step">02</span>
          </div>
          <p className="a2a-client-trial__target"><span>{t('a2a.urlLabel')}</span><code>{selectedUrl}</code></p>
          <label className="a2a-client-field" htmlFor={messageInputId}>
            <span>{t('a2a.messageLabel')}</span>
            <input
              id={messageInputId}
              type="text"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={t('a2a.messagePlaceholder')}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void sendTest();
                }
              }}
            />
          </label>
          <div className="a2a-client-panel__footer">
            {sending && <p className="a2a-client-panel__hint">{t('a2a.sending')}</p>}
            <button className="a2a-client-button a2a-client-button--primary" type="button" onClick={() => void sendTest()} disabled={sending || !message.trim()}>
              {sending ? t('a2a.sending') : t('a2a.sendButton')}
            </button>
          </div>
          {result && (
            <div className="a2a-client-task-result">
              <div className="a2a-client-task-result__header">
                <p><strong>{t('a2a.resultState', { state: result.state })}</strong> <span>({result.taskId})</span></p>
                <button
                  className="a2a-client-button a2a-client-button--secondary a2a-client-task-result__copy"
                  type="button"
                  data-testid="a2a-copy-task-result"
                  aria-label={t('a2a.copyResult')}
                  onClick={() => void copyTaskResult(result.taskId, displayedTaskResult)}
                >
                  {t('a2a.copyResult')}
                </button>
              </div>
              <span className="a2a-client-task-result__copy-status" data-testid="a2a-copy-task-result-status" role="status" aria-live="polite" aria-atomic="true">
                {taskResultCopyStatus}
              </span>
              <pre>{displayedTaskResult}</pre>
            </div>
          )}
        </section>
      )}

      <A2aNetworkSettings />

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
