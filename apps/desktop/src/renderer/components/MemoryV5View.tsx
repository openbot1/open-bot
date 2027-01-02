/**
 * MemoryV5View — memory v5 UI (v1.04, Team T1).
 *
 * Health dashboard for the memory store, all local:
 *  - Health score: total 0..100 + grade, fact counts, contradiction
 *    rate, stale facts, quarantine backlog, orphan entities,
 *    average confidence, top predicates.
 *  - Issues: one readable reason per score deduction (so the user
 *    knows why the score is low and what to do next).
 *  - Contradiction groups: contradictory fact groups, winners and
 *    losers with rank scores — losers stay in history, only demoted.
 *  - Recent consolidation runs: consolidation v2 history (score
 *    before/after, facts merged/superseded/swept).
 *  - Run consolidation v2: dedupe + ranking supersession + expired
 *    sweep + scored dream, then reload the dashboard.
 *
 * Props follow the MemoryV3View pattern (bots + botId +
 * onSelectBot). Mounted inside MemoryView under the "Memory v5" tab.
 * Data flows over IPC `memory-v5:*` (no embeddings reach the
 * renderer).
 */
import { useEffect, useRef, useState } from 'react';
import { useT } from '../i18n/useT';
import { redactMemoryErrorMessage } from './memoryErrorRedaction';
import type {
  BotConfigLike,
  MemoryV5BiTemporalRowView,
  MemoryV5HealthView,
  MemoryV5ConsolidationRunView,
  MemoryV5ContradictionGroupView,
} from '../types';

interface Props {
  bots: BotConfigLike[];
  botId: string | null;
  onSelectBot: (id: string) => void;
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export default function MemoryV5View({ bots, botId, onSelectBot }: Props) {
  const t = useT();
  const [health, setHealth] = useState<MemoryV5HealthView | null>(null);
  const [contradictions, setContradictions] = useState<MemoryV5ContradictionGroupView[]>([]);
  const [runs, setRuns] = useState<MemoryV5ConsolidationRunView[]>([]);
  const [loading, setLoading] = useState(true);
  const [consolidating, setConsolidating] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [atDate, setAtDate] = useState(todayIso());
  const [biTemporalRows, setBiTemporalRows] = useState<MemoryV5BiTemporalRowView[] | null>(null);
  const [querying, setQuerying] = useState(false);
  const mountedRef = useRef(false);
  const activeBotIdRef = useRef<string | null>(null);
  const atDateRef = useRef(atDate);
  const healthGenerationRef = useRef(0);
  const consolidationGenerationRef = useRef(0);
  const queryGenerationRef = useRef(0);

  const activeBot = bots.find((b) => b.id === botId) ?? bots[0] ?? null;
  activeBotIdRef.current = activeBot?.id ?? null;
  atDateRef.current = atDate;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      healthGenerationRef.current += 1;
      consolidationGenerationRef.current += 1;
      queryGenerationRef.current += 1;
    };
  }, []);

  const loadHealth = async (id: string | null) => {
    if (!mountedRef.current) return;
    const requestId = ++healthGenerationRef.current;
    const isCurrent = () => mountedRef.current && healthGenerationRef.current === requestId && activeBotIdRef.current === id;
    if (!id) {
      if (!isCurrent()) return;
      setHealth(null);
      setContradictions([]);
      setRuns([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await window.openBot.getMemoryV5Health({ botId: id });
      if (!isCurrent()) return;
      setHealth(res.health);
      setContradictions(res.contradictionGroups);
      setRuns(res.recentConsolidationRuns);
    } catch (e) {
      if (isCurrent()) setError(redactMemoryErrorMessage(e, t('memory.v5.loadError')));
    } finally {
      if (isCurrent()) setLoading(false);
    }
  };

  useEffect(() => {
    consolidationGenerationRef.current += 1;
    queryGenerationRef.current += 1;
    setConsolidating(false);
    setQuerying(false);
    setBiTemporalRows(null);
    void loadHealth(activeBot?.id ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBot?.id]);

  useEffect(() => {
    queryGenerationRef.current += 1;
    setQuerying(false);
    setBiTemporalRows(null);
  }, [atDate]);

  const runConsolidation = async () => {
    if (!activeBot || consolidating) return;
    const targetBotId = activeBot.id;
    const requestId = ++consolidationGenerationRef.current;
    const isCurrent = () => mountedRef.current && activeBotIdRef.current === targetBotId && consolidationGenerationRef.current === requestId;
    setConsolidating(true);
    setError('');
    setNotice('');
    try {
      const res = await window.openBot.runMemoryV5Consolidation({ botId: targetBotId });
      if (!isCurrent()) return;
      setNotice(`${t('memory.v5.consolidatedOk')} ${res.healthSummary}`);
      await loadHealth(targetBotId);
    } catch (e) {
      if (isCurrent()) setError(redactMemoryErrorMessage(e, t('memory.v5.consolidateError')));
    } finally {
      if (isCurrent()) setConsolidating(false);
    }
  };

  const pct = (rate: number): string => `${(rate * 100).toFixed(1)}%`;

  const queryBiTemporal = async () => {
    if (!activeBot || querying || !atDate) return;
    const targetBotId = activeBot.id;
    const targetDate = atDate;
    const requestId = ++queryGenerationRef.current;
    const isCurrent = () => mountedRef.current && activeBotIdRef.current === targetBotId && atDateRef.current === targetDate && queryGenerationRef.current === requestId;
    setQuerying(true);
    setError('');
    try {
      const rows = await window.openBot.queryMemoryV5BiTemporal({
        botId: targetBotId,
        at: `${targetDate}T00:00:00.000Z`,
      });
      if (isCurrent()) setBiTemporalRows(rows);
    } catch (e) {
      if (isCurrent()) setError(redactMemoryErrorMessage(e, t('memory.v5.loadError')));
    } finally {
      if (isCurrent()) setQuerying(false);
    }
  };

  return (
    <div data-testid="memory-v5-view">
      <p className="hint">{t('memory.v5.intro')}</p>
      <div className="row">
        <label>
          {t('memory.bot')}
          <select
            value={activeBot?.id ?? ''}
            onChange={(e) => onSelectBot(e.target.value)}
            data-testid="memory-v5-bot-select"
          >
            {bots.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          onClick={() => void loadHealth(activeBot?.id ?? null)}
          disabled={loading}
          data-testid="memory-v5-refresh"
        >
          {t('memory.v5.refresh')}
        </button>
        <button
          type="button"
          onClick={() => void runConsolidation()}
          disabled={!activeBot || consolidating || loading}
          data-testid="memory-v5-run-consolidation"
        >
          {consolidating ? t('memory.v5.consolidating') : t('memory.v5.runConsolidation')}
        </button>
      </div>
      {loading ? (
        <p className="hint">{t('memory.v5.refresh')}…</p>
      ) : error ? (
        <p className="error" data-testid="memory-v5-error" role="alert" aria-live="assertive" aria-atomic="true">
          {error}
        </p>
      ) : health ? (
        <>
          {notice ? (
            <p className="hint" data-testid="memory-v5-notice">
              {notice}
            </p>
          ) : null}
          <h3 data-testid="memory-v5-title">{t('memory.v5.title')}</h3>
          <div data-testid="memory-v5-score">
            <strong>
              {t('memory.v5.score')}: {health.score}/100 ({health.grade})
            </strong>
          </div>
          <ul data-testid="memory-v5-metrics">
            <li>
              {t('memory.v5.facts')}: {health.factCount} ({t('memory.v5.activeFacts')}: {health.activeFacts})
            </li>
            <li>
              {t('memory.v5.contradictionRate')}: {pct(health.contradictionRate)} ({health.contradictionGroups}/
              {health.totalGroups})
            </li>
            <li>
              {t('memory.v5.staleFacts')}: {health.staleFacts} ({pct(health.staleRate)})
            </li>
            <li>
              {t('memory.v5.quarantinePending')}: {health.quarantinedPending}
            </li>
            <li>
              {t('memory.v5.orphanEntities')}: {health.orphanEntities}/{health.entityCount}
            </li>
            <li>
              {t('memory.v5.avgConfidence')}: {health.avgConfidence.toFixed(2)}
            </li>
            <li>
              {t('memory.v5.topPredicates')}:{' '}
              {health.topPredicates.map((p) => `${p.predicate} (${p.count})`).join(', ') || '—'}
            </li>
          </ul>
          <h3>{t('memory.v5.issuesTitle')}</h3>
          {health.issues.length === 0 ? (
            <p className="hint" data-testid="memory-v5-no-issues">
              {t('memory.v5.noIssues')}
            </p>
          ) : (
            <ul data-testid="memory-v5-issues">
              {health.issues.map((issue, i) => (
                <li key={i}>{issue}</li>
              ))}
            </ul>
          )}
          <h3>{t('memory.v5.contradictionsTitle')}</h3>
          <p className="hint">{t('memory.v5.contradictionsIntro')}</p>
          {contradictions.length === 0 ? (
            <p className="hint" data-testid="memory-v5-no-contradictions">
              {t('memory.v5.noContradictions')}
            </p>
          ) : (
            <ul data-testid="memory-v5-contradictions">
              {contradictions.map((g, i) => (
                <li key={i}>
                  <strong>
                    {g.subjectName} {g.predicate}
                  </strong>
                  <br />
                  {t('memory.v5.winner')}: “{g.winnerObject}” ({g.winnerScore.toFixed(2)})
                  {g.losers.map((l) => (
                    <span key={l.factId}>
                      <br />
                      {t('memory.v5.loser')}: “{l.objectText}” ({l.score.toFixed(2)})
                    </span>
                  ))}
                </li>
              ))}
            </ul>
          )}
          <h3>{t('memory.v5.runsTitle')}</h3>
          {runs.length === 0 ? (
            <p className="hint" data-testid="memory-v5-no-runs">
              {t('memory.v5.noRuns')}
            </p>
          ) : (
            <ul data-testid="memory-v5-runs">
              {runs.map((r, i) => (
                <li key={i}>
                  {r.at.slice(0, 19).replace('T', ' ')} — {r.scoreBefore} → {r.scoreAfter} (
                  {t('memory.v5.score')}: {r.scoreAfter - r.scoreBefore >= 0 ? '+' : ''}
                  {r.scoreAfter - r.scoreBefore}) · {t('memory.v5.superseded')}: {r.losersSuperseded} ·{' '}
                  {t('memory.v5.merged')}: {r.duplicatesMerged} · {t('memory.v5.swept')}: {r.expiredSwept} ·{' '}
                  {t('memory.v5.dreamPromoted')}: {r.dreamPromoted}
                </li>
              ))}
            </ul>
          )}
          <h3>{t('memory.v5.bitemporalTitle')}</h3>
          <p className="hint">{t('memory.v5.bitemporalIntro')}</p>
          <div className="row">
            <label>
              {t('memory.v5.atLabel')}
              <input
                type="date"
                value={atDate}
                onChange={(e) => setAtDate(e.target.value)}
                data-testid="memory-v5-at-date"
              />
            </label>
            <button
              type="button"
              onClick={() => void queryBiTemporal()}
              disabled={!activeBot || querying}
              data-testid="memory-v5-query-at"
            >
              {t('memory.v5.queryAt')}
            </button>
          </div>
          {biTemporalRows !== null ? (
            biTemporalRows.length === 0 ? (
              <p className="hint" data-testid="memory-v5-no-facts-at">
                {t('memory.v5.noFactsAt')}
              </p>
            ) : (
              <ul data-testid="memory-v5-facts-at">
                {biTemporalRows.map((row) => (
                  <li key={row.factId}>
                    {row.subjectName} {row.predicate} “{row.objectText}” ({row.validFrom.slice(0, 10)} –{' '}
                    {row.validUntil ? row.validUntil.slice(0, 10) : '…'}){' '}
                    {row.currentAtRecordTime ? `· ${t('memory.v5.currentAtRecord')}` : ''}
                  </li>
                ))}
              </ul>
            )
          ) : null}
        </>
      ) : null}
    </div>
  );
}
