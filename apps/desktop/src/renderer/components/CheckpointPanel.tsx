import { useCallback, useEffect, useRef, useState } from 'react';
import type { CheckpointSummaryView } from '../types';
import { useT } from '../i18n/useT';
import { redactToolEventValue } from './toolEventRedaction';

interface Props {
  botId: string;
  botName?: string;
  onReplayed: (text: string) => void;
}

interface RunGroup {
  runId: string;
  checkpoints: CheckpointSummaryView[];
}

/**
 * Run recovery panel (P1-8): lists a bot's runs that have durable
 * checkpoints (SQLite `run_checkpoints` — survives app restarts) and
 * lets the user resume / time-travel replay from any step. Tool calls
 * already finished are NOT re-executed (they are in the checkpoint's
 * messages); the model just continues from that step's history.
 */
export default function CheckpointPanel({ botId, botName, onReplayed }: Props) {
  const t = useT();
  const [runs, setRuns] = useState<RunGroup[]>([]);
  const [runsForBotId, setRunsForBotId] = useState(botId);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [replaying, setReplaying] = useState('');

  const botIdRef = useRef(botId);
  const mountedRef = useRef(false);
  const loadRequestRef = useRef(0);
  const replayRequestRef = useRef(0);
  const onReplayedRef = useRef(onReplayed);
  botIdRef.current = botId;
  onReplayedRef.current = onReplayed;

  const botChanged = runsForBotId !== botId;
  const isLoading = loading || botChanged;
  const visibleError = botChanged ? '' : error;
  const visibleRuns = botChanged ? [] : runs;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadRequestRef.current += 1;
      replayRequestRef.current += 1;
    };
  }, []);

  const load = useCallback(async () => {
    const requestedBotId = botId;
    const requestId = ++loadRequestRef.current;
    const isCurrent = () =>
      mountedRef.current &&
      botIdRef.current === requestedBotId &&
      loadRequestRef.current === requestId;

    setLoading(true);
    setError('');
    try {
      const res = await window.openBot.listBotCheckpoints(requestedBotId);
      if (!isCurrent()) return;
      setRuns(res.runs);
      setRunsForBotId(requestedBotId);
    } catch (e) {
      if (!isCurrent()) return;
      setError(String(redactToolEventValue(e instanceof Error ? e.message : t('checkpoint.loadError'))));
      setRuns([]);
      setRunsForBotId(requestedBotId);
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [botId, t]);

  useEffect(() => {
    replayRequestRef.current += 1;
    setReplaying('');
    setError('');
    void load();
  }, [load]);

  const replay = async (runId: string, stepIndex: number) => {
    const key = `${runId}#${stepIndex}`;
    const requestedBotId = botId;
    const requestId = ++replayRequestRef.current;
    const isCurrent = () =>
      mountedRef.current &&
      botIdRef.current === requestedBotId &&
      replayRequestRef.current === requestId;

    setReplaying(key);
    setError('');
    try {
      const res = await window.openBot.replayRun(requestedBotId, runId, stepIndex);
      if (!isCurrent()) return;
      onReplayedRef.current(res.text);
      // The current App callback closes CheckpointPanel after replay.
      // Do not start a follow-up IPC read that would immediately be invalidated on unmount.
    } catch (e) {
      if (!isCurrent()) return;
      setError(String(redactToolEventValue(e instanceof Error ? e.message : t('checkpoint.replayError'))));
    } finally {
      if (isCurrent()) setReplaying('');
    }
  };

  return (
    <div style={{ padding: '0 20px 12px' }}>
      <div className="row wrap" style={{ marginBottom: 8 }}>
        <strong>{t('checkpoint.title', { bot: botName ?? botId })}</strong>
        <button className="btn secondary" onClick={() => void load()} disabled={isLoading}>
          {t('checkpoint.refresh')}
        </button>
      </div>
      {visibleError && <p className="error" role="alert" aria-atomic="true">{visibleError}</p>}
      <span className="hint" role="status" aria-live="polite" aria-atomic="true">{isLoading ? t('checkpoint.loading') : ''}</span>
      {!isLoading && visibleRuns.length === 0 && <p className="hint">{t('checkpoint.empty')}</p>}
      {visibleRuns.map((run) => (
        <div key={run.runId} style={{ marginBottom: 10 }}>
          <p style={{ margin: '0 0 4px', fontSize: 12, fontFamily: 'monospace', wordBreak: 'break-all' }}>
            {t('checkpoint.runLabel', { run: run.runId.slice(0, 8) })}
          </p>
          {run.checkpoints.map((cp) => (
            <div key={cp.id} className="row wrap" style={{ marginBottom: 4 }}>
              <span style={{ fontSize: 13 }}>
                {t('checkpoint.stepLine', {
                  step: cp.stepIndex + 1,
                  messages: cp.messageCount,
                  tools: cp.toolCallCount,
                  tokens: cp.tokensUsed,
                })}
              </span>
              <button
                className="btn secondary"
                disabled={replaying !== ''}
                onClick={() => void replay(run.runId, cp.stepIndex)}
              >
                {replaying === `${run.runId}#${cp.stepIndex}` ? t('checkpoint.replaying') : t('checkpoint.resumeFromStep')}
              </button>
            </div>
          ))}
        </div>
      ))}
      <p className="hint" style={{ margin: '4px 0 0' }}>{t('checkpoint.hint')}</p>
    </div>
  );
}
