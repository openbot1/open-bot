/**
 * A2A client view (P1-2, v0.31): enter an external agent URL, read its
 * Agent Card, then save it to the trusted list; send a trial task to a
 * trusted agent.
 *
 * Only the user may trust an agent here (IPC `a2a:trusted-add` reads the
 * card before saving). The bot's `a2a_send` tool can only call agents
 * on this list — the bot cannot add unknown agents by itself.
 */
import { useEffect, useRef, useState } from 'react';
import type { A2aCardVerificationView, A2aSendResultView, TrustedA2aAgentView } from '../types';
import { useT } from '../i18n/useT';
import ConfirmModal, { type PendingConfirm } from './ConfirmModal';
import A2aNetworkSettings from './A2aNetworkSettings';

interface Props {
  onBack: () => void;
}

export default function A2aClientView({ onBack }: Props) {
  const t = useT();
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
  // Async IPC replies must not publish after unmount or overwrite a newer retry.
  const mountedRef = useRef(false);
  const loadRequestGeneration = useRef(0);
  // A trial-task reply belongs only to the agent selection that initiated it.
  const selectedUrlRef = useRef<string | null>(null);
  const sendRequestGeneration = useRef(0);
  const sendInFlight = useRef(false);

  const load = async () => {
    if (!mountedRef.current) return;
    const requestId = ++loadRequestGeneration.current;
    setLoading(true);
    setError('');
    try {
      const loadedAgents = await window.openBot.listTrustedA2aAgents();
      if (!mountedRef.current || requestId !== loadRequestGeneration.current) return;
      setAgents(loadedAgents);
    } catch (e) {
      if (!mountedRef.current || requestId !== loadRequestGeneration.current) return;
      setError(e instanceof Error ? e.message : t('a2a.loadError'));
    } finally {
      if (mountedRef.current && requestId === loadRequestGeneration.current) setLoading(false);
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    void load();
    return () => {
      mountedRef.current = false;
      loadRequestGeneration.current += 1;
      sendRequestGeneration.current += 1;
      sendInFlight.current = false;
    };
    // Load once when the screen opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const trust = async () => {
    if (!mountedRef.current || !url.trim() || trusting) return;
    setTrusting(true);
    setError('');
    setNotice('');
    try {
      const added = await window.openBot.addTrustedA2aAgent(url.trim(), token.trim() || undefined);
      if (!mountedRef.current) return;
      // A successful mutation supersedes any list read started earlier.
      loadRequestGeneration.current += 1;
      setLoading(false);
      setAgents((prev) => [...prev.filter((a) => a.baseUrl !== added.baseUrl), added]);
      setNotice(t('a2a.trustedOk', { name: added.name }));
      setUrl('');
      setToken('');
    } catch (e) {
      if (mountedRef.current) setError(e instanceof Error ? e.message : t('a2a.loadError'));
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
    setError('');
    setNotice('');
    try {
      const remainingAgents = await window.openBot.removeTrustedA2aAgent(agent.baseUrl);
      if (!mountedRef.current) return;
      // Do not let an older list read restore the removed agent.
      loadRequestGeneration.current += 1;
      setLoading(false);
      setAgents(remainingAgents);
      if (selectedUrlRef.current === agent.baseUrl) {
        sendRequestGeneration.current += 1;
        sendInFlight.current = false;
        selectedUrlRef.current = null;
        setSending(false);
        setSelectedUrl(null);
        setResult(null);
      }
      setNotice(t('a2a.removedOk', { name: agent.name }));
    } catch (e) {
      if (mountedRef.current) setError(e instanceof Error ? e.message : t('a2a.loadError'));
    }
  };

  const selectAgent = (baseUrl: string) => {
    // Invalidate any send for the previous selection before displaying this agent.
    sendRequestGeneration.current += 1;
    sendInFlight.current = false;
    selectedUrlRef.current = baseUrl;
    setSelectedUrl(baseUrl);
    setSending(false);
    setResult(null);
    setError('');
  };

  const sendTest = async () => {
    const targetUrl = selectedUrlRef.current;
    if (!mountedRef.current || !targetUrl || !message.trim() || sendInFlight.current) return;
    const requestId = ++sendRequestGeneration.current;
    const requestMessage = message.trim();
    sendInFlight.current = true;
    setSending(true);
    setError('');
    setNotice('');
    setResult(null);
    try {
      const sentResult = await window.openBot.sendToTrustedA2aAgent(targetUrl, requestMessage);
      if (
        !mountedRef.current
        || requestId !== sendRequestGeneration.current
        || selectedUrlRef.current !== targetUrl
      ) return;
      setResult(sentResult);
    } catch (e) {
      if (
        mountedRef.current
        && requestId === sendRequestGeneration.current
        && selectedUrlRef.current === targetUrl
      ) {
        setError(e instanceof Error ? e.message : t('a2a.loadError'));
      }
    } finally {
      if (mountedRef.current && requestId === sendRequestGeneration.current) {
        sendInFlight.current = false;
        setSending(false);
      }
    }
  };

  // v0.97: verify an agent's card (protocol version + Ed25519
  // signature) without trusting it. The result stays on the card so
  // the user can compare fingerprints before trusting a new key.
  const verify = async (agent: TrustedA2aAgentView) => {
    if (!mountedRef.current || verifyingUrl) return;
    setVerifyingUrl(agent.baseUrl);
    setError('');
    try {
      const checked = await window.openBot.verifyA2aCard(agent.baseUrl);
      if (!mountedRef.current) return;
      setVerifyResults((prev) => ({ ...prev, [agent.baseUrl]: checked }));
    } catch (e) {
      if (mountedRef.current) setError(e instanceof Error ? e.message : t('a2a.loadError'));
    } finally {
      if (mountedRef.current) setVerifyingUrl(null);
    }
  };

  return (
    <div className="main">
      <button className="btn secondary" onClick={onBack}>{t('a2a.back')}</button>
      <h2>🔗 {t('a2a.title')}</h2>
      <p>{t('a2a.intro')}</p>
      {error && (
        <>
          <p className="error" role="alert" data-testid="a2a-client-error">{error}</p>
          {/* v0.71 (audit): the trusted-agents load had a loading line
              and an error but no retry — leaving the view was the only
              way to reload. */}
          <button className="btn secondary" data-testid="a2a-retry" onClick={() => void load()}>
            {t('a2a.retry')}
          </button>
        </>
      )}
      {notice && <p className="notice ok" role="status" aria-live="polite" aria-atomic="true" data-testid="a2a-client-notice">{notice}</p>}

      <h3>{t('a2a.trustButton')}</h3>
      <label style={{ display: 'block', marginBottom: 4 }}>{t('a2a.urlLabel')}</label>
      <input
        type="text"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        placeholder={t('a2a.urlPlaceholder')}
        style={{ width: '100%', marginBottom: 8 }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') void trust();
        }}
      />
      <label style={{ display: 'block', marginBottom: 4 }}>{t('a2a.tokenLabel')}</label>
      <input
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
            <button className="btn secondary" onClick={() => selectAgent(agent.baseUrl)}>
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
          <label style={{ display: 'block', marginBottom: 4 }}>{t('a2a.messageLabel')}</label>
          <input
            type="text"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder={t('a2a.messagePlaceholder')}
            style={{ width: '100%', marginBottom: 8 }}
            disabled={sending}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void sendTest();
            }}
          />
          <button className="btn" onClick={() => void sendTest()} disabled={sending || !message.trim()}>
            {sending ? t('a2a.sending') : t('a2a.sendButton')}
          </button>
          {result && (
            <div style={{ marginTop: 12 }}>
              <p>
                <strong>{t('a2a.resultState', { state: result.state })}</strong>
                {' '}({result.taskId})
              </p>
              <pre style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{result.text || t('a2a.emptyResult')}</pre>
            </div>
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
