/**
 * A2A client view (P1-2, v0.31): enter an external agent URL, read its
 * Agent Card, then save it to the trusted list; send a trial task to a
 * trusted agent.
 *
 * Only the user may trust an agent here (IPC `a2a:trusted-add` reads the
 * card before saving). The bot's `a2a_send` tool can only call agents
 * on this list — the bot cannot add unknown agents by itself.
 */
import { useEffect, useId, useRef, useState } from 'react';
import type { A2aCardVerificationView, A2aSendResultView, TrustedA2aAgentView } from '../types';
import { useT } from '../i18n/useT';
import { redactToolEventValue } from './toolEventRedaction';
import ConfirmModal, { type PendingConfirm } from './ConfirmModal';
import A2aNetworkSettings from './A2aNetworkSettings';
import { copyTextToClipboard } from './clipboard';
import './A2aClientView.css';

interface Props {
  onBack: () => void;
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

export default function A2aClientView({ onBack }: Props) {
  const t = useT();
  const formId = useId();
  const urlInputId = `${formId}-url`;
  const tokenInputId = `${formId}-token`;
  const trialMessageInputId = `${formId}-trial-message`;
  const [agents, setAgents] = useState<TrustedA2aAgentView[]>([]);
  const [loading, setLoading] = useState(true);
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
  const [taskResultCopyState, setTaskResultCopyState] = useState<{ taskId: string; text: string; result: 'copied' | 'failed' } | null>(null);
  const taskResultRequestRef = useRef(0);
  const agentsLoadGenerationRef = useRef(0);
  const verifyGenerationRef = useRef(0);
  const mountedRef = useRef(false);
  const selectedUrlRef = useRef(selectedUrl);
  selectedUrlRef.current = selectedUrl;

  const load = async () => {
    if (!mountedRef.current) return;
    const requestId = ++agentsLoadGenerationRef.current;
    const isCurrent = () => mountedRef.current && agentsLoadGenerationRef.current === requestId;
    setLoading(true);
    setError('');
    try {
      const list = await window.openBot.listTrustedA2aAgents();
      if (!isCurrent()) return;
      setAgents(list);
    } catch (e) {
      if (isCurrent()) setError(String(redactToolEventValue(e instanceof Error ? e.message : t('a2a.loadError'))));
    } finally {
      if (isCurrent()) setLoading(false);
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    void load();
    // Load once when the screen opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    return () => {
      mountedRef.current = false;
      agentsLoadGenerationRef.current += 1;
      verifyGenerationRef.current += 1;
      taskResultRequestRef.current += 1;
    };
  }, []);

  const trust = async () => {
    if (!mountedRef.current || !url.trim() || trusting) return;
    setTrusting(true);
    setError('');
    setNotice('');
    try {
      const added = await window.openBot.addTrustedA2aAgent(url.trim(), token.trim() || undefined);
      if (!mountedRef.current) return;
      agentsLoadGenerationRef.current += 1;
      setAgents((prev) => [...prev.filter((a) => a.baseUrl !== added.baseUrl), added]);
      setNotice(t('a2a.trustedOk', { name: added.name }));
      setUrl('');
      setToken('');
    } catch (e) {
      if (mountedRef.current) setError(String(redactToolEventValue(e instanceof Error ? e.message : t('a2a.loadError'))));
    } finally {
      if (mountedRef.current) setTrusting(false);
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
    if (!mountedRef.current) return;
    const removesSelectedAgent = selectedUrlRef.current === agent.baseUrl;
    if (removesSelectedAgent) {
      taskResultRequestRef.current += 1;
      setSending(false);
      setResult(null);
      setTaskResultCopyState(null);
    }
    setError('');
    setNotice('');
    try {
      const nextAgents = await window.openBot.removeTrustedA2aAgent(agent.baseUrl);
      if (!mountedRef.current) return;
      agentsLoadGenerationRef.current += 1;
      setAgents(nextAgents);
      if (selectedUrlRef.current === agent.baseUrl) {
        selectedUrlRef.current = null;
        setSelectedUrl(null);
        setResult(null);
        setTaskResultCopyState(null);
      }
      setNotice(t('a2a.removedOk', { name: agent.name }));
    } catch (e) {
      if (mountedRef.current) setError(String(redactToolEventValue(e instanceof Error ? e.message : t('a2a.loadError'))));
    }
  };

  const sendTest = async () => {
    if (!selectedUrl || !message.trim() || sending) return;
    const requestId = ++taskResultRequestRef.current;
    setSending(true);
    setError('');
    setNotice('');
    setResult(null);
    setTaskResultCopyState(null);
    try {
      const nextResult = await window.openBot.sendToTrustedA2aAgent(selectedUrl, message.trim());
      if (requestId !== taskResultRequestRef.current) return;
      setResult(nextResult);
    } catch (e) {
      if (requestId !== taskResultRequestRef.current) return;
      setError(String(redactToolEventValue(e instanceof Error ? e.message : t('a2a.loadError'))));
    } finally {
      if (requestId === taskResultRequestRef.current) setSending(false);
    }
  };

  const openTrial = (baseUrl: string): void => {
    taskResultRequestRef.current += 1;
    selectedUrlRef.current = baseUrl;
    setSending(false);
    setResult(null);
    setTaskResultCopyState(null);
    setSelectedUrl(baseUrl);
  };

  const copyTaskResult = async (taskId: string, text: string) => {
    const requestId = ++taskResultRequestRef.current;
    setTaskResultCopyState(null);
    try {
      const copied = await copyTextToClipboard(text);
      if (requestId !== taskResultRequestRef.current) return;
      setTaskResultCopyState({ taskId, text, result: copied ? 'copied' : 'failed' });
    } catch {
      if (requestId !== taskResultRequestRef.current) return;
      setTaskResultCopyState({ taskId, text, result: 'failed' });
    }
  };

  const displayedTaskResult = result ? result.text || t('a2a.emptyResult') : '';
  const taskResultCopyStatus =
    result && taskResultCopyState?.taskId === result.taskId && taskResultCopyState.text === displayedTaskResult
      ? t(taskResultCopyState.result === 'copied' ? 'a2a.copiedResult' : 'a2a.copyFailed')
      : '';

  // v0.97: verify an agent's card (protocol version + Ed25519
  // signature) without trusting it. The result stays on the card so
  // the user can compare fingerprints before trusting a new key.
  const verify = async (agent: TrustedA2aAgentView) => {
    if (!mountedRef.current || verifyingUrl) return;
    const requestId = ++verifyGenerationRef.current;
    const isCurrent = () => mountedRef.current && verifyGenerationRef.current === requestId;
    setVerifyingUrl(agent.baseUrl);
    setError('');
    try {
      const checked = await window.openBot.verifyA2aCard(agent.baseUrl);
      if (isCurrent()) setVerifyResults((prev) => ({ ...prev, [agent.baseUrl]: checked }));
    } catch (e) {
      if (isCurrent()) setError(String(redactToolEventValue(e instanceof Error ? e.message : t('a2a.loadError'))));
    } finally {
      if (isCurrent()) setVerifyingUrl(null);
    }
  };

  return (
    <div className="main">
      <button className="btn secondary" onClick={onBack}>{t('a2a.back')}</button>
      <h2>🔗 {t('a2a.title')}</h2>
      <p>{t('a2a.intro')}</p>
      <p
        className={error ? 'error' : undefined}
        role="alert"
        aria-live="assertive"
        aria-atomic="true"
        style={error ? undefined : EMPTY_LIVE_REGION_STYLE}
      >
        {error}
      </p>
      {error && (
        /* v0.71 (audit): keep the retry affordance next to the persistent
           alert region without conditionally mounting the live region. */
        <button className="btn secondary" data-testid="a2a-retry" onClick={() => void load()}>
          {t('a2a.retry')}
        </button>
      )}
      <p
        className={notice ? 'notice ok' : undefined}
        role="status"
        aria-live="polite"
        aria-atomic="true"
        style={notice ? undefined : EMPTY_LIVE_REGION_STYLE}
      >
        {notice}
      </p>

      <h3>{t('a2a.trustButton')}</h3>
      <label htmlFor={urlInputId} style={{ display: 'block', marginBottom: 4 }}>{t('a2a.urlLabel')}</label>
      <input
        id={urlInputId}
        type="text"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        placeholder={t('a2a.urlPlaceholder')}
        style={{ width: '100%', marginBottom: 8 }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') void trust();
        }}
      />
      <label htmlFor={tokenInputId} style={{ display: 'block', marginBottom: 4 }}>{t('a2a.tokenLabel')}</label>
      <input
        id={tokenInputId}
        type="password"
        value={token}
        onChange={(e) => setToken(e.target.value)}
        style={{ width: '100%', marginBottom: 8 }}
        autoComplete="off"
      />
      <button className="btn" onClick={() => void trust()} disabled={trusting || !url.trim()}>
        {trusting ? t('a2a.trusting') : t('a2a.trustButton')}
      </button>

      <h3 style={{ marginTop: 24 }}>{t('a2a.trustedTitle')}</h3>
      {loading ? (
        <p>{t('a2a.loading')}</p>
      ) : agents.length === 0 ? (
        <p>{t('a2a.empty')}</p>
      ) : (
        agents.map((agent) => (
          <div key={agent.baseUrl} className="card" style={{ marginBottom: 12 }}>
            <strong>{agent.name}</strong>{' '}
            <span style={{ color: 'var(--text-dim)' }}>{agent.baseUrl}</span>
            {agent.description && <p>{agent.description}</p>}
            <p style={{ margin: '4px 0' }}>
              {(agent.skills ?? []).length > 0 &&
                t('a2a.skills', { skills: (agent.skills ?? []).map((s) => s.id).join(', ') })}
              {(agent.skills ?? []).length > 0 && agent.streaming ? ' · ' : ''}
              {agent.streaming ? t('a2a.streaming') : ''}
            </p>
            <p style={{ margin: '4px 0', color: 'var(--text-dim)', fontSize: 12 }}>
              {t('a2a.trustedAt', { date: new Date(agent.trustedAt).toLocaleString() })}
            </p>
            <button className="btn secondary" data-testid="a2a-open-trial" data-agent-url={agent.baseUrl} onClick={() => openTrial(agent.baseUrl)}>
              {t('a2a.sendTitle')}
            </button>{' '}
            <button
              className="btn secondary"
              onClick={() => void verify(agent)}
              disabled={verifyingUrl === agent.baseUrl}
            >
              {verifyingUrl === agent.baseUrl ? t('a2a.v097.verifying') : t('a2a.v097.verifyButton')}
            </button>{' '}
            <button className="btn secondary" onClick={() => void remove(agent)}>
              {t('a2a.remove')}
            </button>
            {verifyResults[agent.baseUrl] && (
              <div style={{ marginTop: 8, fontSize: 13 }}>
                <p style={{ margin: '4px 0' }}>
                  {verifyResults[agent.baseUrl].signature.present
                    ? verifyResults[agent.baseUrl].signature.valid
                      ? t('a2a.v097.verifySigned', { keyId: (verifyResults[agent.baseUrl].signature.keyId ?? '').slice(0, 16) })
                      : t('a2a.v097.verifyInvalid')
                    : t('a2a.v097.verifyUnsigned')}
                </p>
                {verifyResults[agent.baseUrl].signature.present && (
                  <p style={{ margin: '4px 0', color: 'var(--text-dim)' }}>
                    {verifyResults[agent.baseUrl].signature.trustedBefore
                      ? t('a2a.v097.verifyKeyKnown')
                      : t('a2a.v097.verifyKeyNew')}
                  </p>
                )}
                <p style={{ margin: '4px 0', color: 'var(--text-dim)' }}>
                  {verifyResults[agent.baseUrl].version.ok
                    ? t('a2a.v097.verifyVersion', {
                        negotiated: verifyResults[agent.baseUrl].version.negotiated ?? '?',
                      })
                    : t('a2a.v097.verifyVersionIncompatible')}
                </p>
              </div>
            )}
          </div>
        ))
      )}

      {selectedUrl && (
        <div className="card" style={{ marginTop: 16 }}>
          <h3>{t('a2a.sendTitle')}</h3>
          <p style={{ color: 'var(--text-dim)' }}>{selectedUrl}</p>
          <label htmlFor={trialMessageInputId} style={{ display: 'block', marginBottom: 4 }}>{t('a2a.messageLabel')}</label>
          <input
            id={trialMessageInputId}
            type="text"
            data-testid="a2a-trial-message"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder={t('a2a.messagePlaceholder')}
            style={{ width: '100%', marginBottom: 8 }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void sendTest();
            }}
          />
          <button className="btn" data-testid="a2a-send-trial" onClick={() => void sendTest()} disabled={sending || !message.trim()}>
            {sending ? t('a2a.sending') : t('a2a.sendButton')}
          </button>
          {result && (
            <section className="a2a-task-result" data-testid="a2a-task-result">
              <div className="a2a-task-result__header">
                <p>
                  <strong>{t('a2a.resultState', { state: result.state })}</strong>
                  {' '}<span>({result.taskId})</span>
                </p>
                <button
                  type="button"
                  className="btn secondary a2a-task-result__copy"
                  data-testid="a2a-copy-task-result"
                  aria-label={t('a2a.copyResult')}
                  onClick={() => void copyTaskResult(result.taskId, displayedTaskResult)}
                >
                  {t('a2a.copyResult')}
                </button>
              </div>
              <span
                className="a2a-task-result__status"
                data-testid="a2a-copy-task-result-status"
                role="status"
                aria-live="polite"
                aria-atomic="true"
              >
                {taskResultCopyStatus}
              </span>
              <pre className="a2a-task-result__content">{displayedTaskResult}</pre>
            </section>
          )}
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
      <A2aNetworkSettings />
    </div>
  );
}
