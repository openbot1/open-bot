import { useEffect, useRef, useState } from 'react';
import { useT } from '../i18n/useT';

/**
 * DoctorPanel (v1.05, Team T3) — runs `open-bot doctor` inside the
 * app: checks Node, configured providers, local Ollama, MCP servers,
 * RAM, disk and the headless port. Results come from IPC 'doctor:run'
 * (main runs runDoctorChecks with the real userData + Vault).
 *
 * Read-only panel — it changes nothing and never shows a secret
 * (doctor details never contain keys).
 */

interface DoctorCheckView {
  id: string;
  label: string;
  status: 'ok' | 'warn' | 'fail';
  detail: string;
  hint?: string;
}

interface DoctorReportView {
  ok: boolean;
  summary: { ok: number; warn: number; fail: number };
  checks: DoctorCheckView[];
  checkedAt: string;
  durationMs: number;
}

export default function DoctorPanel() {
  const t = useT();
  const [report, setReport] = useState<DoctorReportView | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const mountedRef = useRef(false);
  const runInFlight = useRef(false);
  const runGeneration = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      runGeneration.current += 1;
      runInFlight.current = false;
    };
  }, []);

  const run = async () => {
    if (
      !mountedRef.current ||
      runInFlight.current ||
      typeof window.openBot.runDoctor !== 'function'
    ) return;
    runInFlight.current = true;
    const requestId = ++runGeneration.current;
    setRunning(true);
    setError('');
    try {
      const res = await window.openBot.runDoctor();
      if (!mountedRef.current || requestId !== runGeneration.current) return;
      setReport(res);
    } catch {
      if (!mountedRef.current || requestId !== runGeneration.current) return;
      setReport(null);
      setError(t('doctor.error'));
    } finally {
      // An older request may settle after StrictMode remount has started a newer run.
      // It must not release the newer run's single-flight guard.
      if (requestId === runGeneration.current) {
        runInFlight.current = false;
        if (mountedRef.current) setRunning(false);
      }
    }
  };

  return (
    <div data-testid="doctor-panel">
      <p className="hint">{t('doctor.intro')}</p>
      <button
        type="button"
        className="btn secondary"
        data-testid="doctor-run"
        disabled={running}
        onClick={() => void run()}
      >
        {running ? t('doctor.running') : t('doctor.run')}
      </button>
      {error && <p className="error" role="alert" aria-atomic="true">{error}</p>}
      {report && (
        <div style={{ marginTop: 12 }}>
          <p
            className={report.ok ? 'hint' : 'error'}
            data-testid="doctor-verdict"
            role="status"
            aria-live="polite"
            aria-atomic="true"
          >
            {report.ok
              ? t('doctor.verdictOk', { ok: report.summary.ok, warn: report.summary.warn })
              : t('doctor.verdictFail', { fail: report.summary.fail, warn: report.summary.warn })}
          </p>
          <ul style={{ listStyle: 'none', padding: 0, margin: '8px 0' }}>
            {report.checks.map((check) => (
              <li key={check.id} style={{ margin: '6px 0' }}>
                <span aria-hidden>{check.status === 'ok' ? '✓ ' : check.status === 'warn' ? '! ' : '✗ '}</span>
                <strong>{check.label}:</strong> {check.detail}
                {check.hint && <div className="hint">↳ {check.hint}</div>}
              </li>
            ))}
          </ul>
          <p className="hint">
            {t('doctor.checkedAt', { time: new Date(report.checkedAt).toLocaleTimeString() })}
          </p>
        </div>
      )}
    </div>
  );
}
