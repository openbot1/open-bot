import { useEffect, useRef, useState } from 'react';
import type { TFunction } from '../i18n/useT';

interface ProviderDecision {
  mode?: 'live' | 'mock';
  source?: string;
  keyConfigured?: boolean;
}

interface VoiceDiagnosticsReport {
  realtime?: {
    providers?: Record<string, ProviderDecision>;
  };
  localStt?: {
    available?: boolean;
    readiness?: string;
  };
  nextStep?: string;
  turnTaking?: { count?: number };
}

interface GeminiReadinessReport {
  liveReady: boolean;
  liveModels?: Array<{ id: string }>;
}

interface Props {
  t: TFunction;
}

/**
 * Settings-only voice readiness controls.
 *
 * The local status action reads the key gate and local STT probe; it does
 * not start a network request or expose key material. Gemini Live readiness
 * is deliberately a separate explicit action because it uses the connected
 * Gemini connector and can take up to 30 seconds.
 */
export default function VoiceDiagnosticsPanel({ t }: Props) {
  const [report, setReport] = useState<VoiceDiagnosticsReport | null>(null);
  const [gemini, setGemini] = useState<GeminiReadinessReport | null>(null);
  const [localBusy, setLocalBusy] = useState(false);
  const [geminiBusy, setGeminiBusy] = useState(false);
  const [localError, setLocalError] = useState('');
  const [geminiError, setGeminiError] = useState('');
  const mountedRef = useRef(false);
  const localRequestRef = useRef(0);
  const geminiRequestRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      localRequestRef.current += 1;
      geminiRequestRef.current += 1;
    };
  }, []);

  const refreshLocalStatus = async () => {
    const requestId = ++localRequestRef.current;
    setLocalBusy(true);
    setLocalError('');
    // A fresh local check invalidates any older Gemini request. A Gemini
    // check started after this point remains independent and may complete.
    geminiRequestRef.current += 1;
    setGeminiBusy(false);
    setGeminiError('');
    setReport(null);
    setGemini(null);
    try {
      if (typeof window.openBot.voiceRealtimeKeyStatus !== 'function') {
        throw new Error(t('voiceDiagnostics.unavailable'));
      }
      const result = await window.openBot.voiceRealtimeKeyStatus();
      if (!mountedRef.current || localRequestRef.current !== requestId) return;
      const next = result.diagnostics as VoiceDiagnosticsReport | undefined;
      if (!result.ok || !next?.realtime?.providers || !next.localStt) {
        setLocalError(result.error ?? t('voiceDiagnostics.localError'));
        return;
      }
      setReport(next);
    } catch {
      if (mountedRef.current && localRequestRef.current === requestId) {
        setLocalError(t('voiceDiagnostics.localError'));
      }
    } finally {
      if (mountedRef.current && localRequestRef.current === requestId) {
        setLocalBusy(false);
      }
    }
  };

  const checkGeminiLive = async () => {
    const requestId = ++geminiRequestRef.current;
    setGeminiBusy(true);
    setGeminiError('');
    setGemini(null);
    try {
      if (typeof window.openBot.voiceGeminiLiveReadiness !== 'function') {
        throw new Error(t('voiceDiagnostics.unavailable'));
      }
      const result = await window.openBot.voiceGeminiLiveReadiness();
      if (!mountedRef.current || geminiRequestRef.current !== requestId) return;
      const next = result.readiness as GeminiReadinessReport | undefined;
      if (!result.ok || !next || typeof next.liveReady !== 'boolean') {
        setGeminiError(result.error ?? t('voiceDiagnostics.liveError'));
        return;
      }
      setGemini(next);
    } catch {
      if (mountedRef.current && geminiRequestRef.current === requestId) {
        setGeminiError(t('voiceDiagnostics.liveError'));
      }
    } finally {
      if (mountedRef.current && geminiRequestRef.current === requestId) {
        setGeminiBusy(false);
      }
    }
  };

  const hasLiveProvider = Object.values(report?.realtime?.providers ?? {}).some(
    (decision) => decision.mode === 'live',
  );
  const nextStepKey = !report?.nextStep
    ? null
    : !hasLiveProvider
      ? 'voiceDiagnostics.nextStepProvider'
      : !report.localStt?.available
        ? 'voiceDiagnostics.nextStepStt'
        : (report.turnTaking?.count ?? 0) === 0
          ? 'voiceDiagnostics.nextStepMeasure'
          : null;

  return (
    <section className="card" data-testid="voice-diagnostics-panel" aria-busy={localBusy || geminiBusy}>
      <h3>{t('voiceDiagnostics.title')}</h3>
      <p className="hint">{t('voiceDiagnostics.intro')}</p>
      <div className="row">
        <button
          className="btn secondary"
          data-testid="voice-diagnostics-refresh"
          onClick={() => void refreshLocalStatus()}
          disabled={localBusy}
        >
          {localBusy ? t('voiceDiagnostics.checking') : t('voiceDiagnostics.refresh')}
        </button>
        <button
          className="btn secondary"
          data-testid="voice-diagnostics-gemini-check"
          onClick={() => void checkGeminiLive()}
          disabled={geminiBusy}
        >
          {geminiBusy ? t('voiceDiagnostics.liveChecking') : t('voiceDiagnostics.liveCheck')}
        </button>
      </div>
      <p className="hint">{t('voiceDiagnostics.liveProbeHint')}</p>
      {localError && <p className="error" role="alert">{localError}</p>}
      {geminiError && <p className="error" role="alert">{geminiError}</p>}
      {!report && !localError && !localBusy && (
        <p className="hint" role="status">{t('voiceDiagnostics.notRun')}</p>
      )}
      {report && (
        <div data-testid="voice-diagnostics-local-result" role="status" aria-live="polite">
          <h4>{t('voiceDiagnostics.providersHeading')}</h4>
          <ul>
            {Object.entries(report.realtime?.providers ?? {}).map(([provider, decision]) => (
              <li key={provider}>
                <strong>{provider}</strong>
                {' — '}
                {decision.mode === 'live'
                  ? t('voiceDiagnostics.providerLive', { source: decision.source ?? 'unknown' })
                  : t('voiceDiagnostics.providerMock')}
              </li>
            ))}
          </ul>
          <p data-testid="voice-diagnostics-local-stt">
            <strong>{t('voiceDiagnostics.localSttHeading')}</strong>
            {' — '}
            {report.localStt?.available
              ? t('voiceDiagnostics.sttReady')
              : t('voiceDiagnostics.sttMissing')}
          </p>
          {nextStepKey && (
            <p className="hint" data-testid="voice-diagnostics-next-step">
              {t(nextStepKey)}
            </p>
          )}
        </div>
      )}
      {gemini && (
        <div data-testid="voice-diagnostics-gemini-result" role="status" aria-live="polite" aria-atomic="true">
          <h4>{t('voiceDiagnostics.geminiHeading')}</h4>
          <p>{gemini.liveReady ? t('voiceDiagnostics.geminiReady') : t('voiceDiagnostics.geminiNotReady')}</p>
          {gemini.liveModels && gemini.liveModels.length > 0 && (
            <ul>
              {gemini.liveModels.map((model) => <li key={model.id}>{model.id}</li>)}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
