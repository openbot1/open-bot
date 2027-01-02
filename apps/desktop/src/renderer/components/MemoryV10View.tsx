/**
 * MemoryV10View — memory v10 (v1.10, Team T1).
 *
 * Tab "v10" in MemoryView: Mem0 pipeline + bi-temporal graph v2 +
 * CoALA 4 kinds + Letta-Code-style versioned blocks + fused
 * 3-signal retrieval. All local, nothing leaves the machine;
 * embedding is an in-process hash (no external model call).
 *
 *  - Stats: counts for the 4 CoALA kinds (working/episodes/facts/procedures)
 *    + blocks + quarantine pending.
 *  - Recall: fused search — each hit shows an EXPLAINABLE SCORE
 *    breakdown (vector / BM25 / entity / weighted total + why it was picked).
 *    The "true at" (asOf) box asks "where in March" instead of
 *    "where right now".
 *  - Timeline: bi-temporal axis for one subject — which fact was
 *    true when, and which fact replaced it.
 *  - Blocks: versioned blocks — view current content + version
 *    history, roll back to an older version (writes a NEW version,
 *    never rewrites history).
 *  - Quarantine: conflicting facts / suspicious samples awaiting
 *    review — approve (apply) / reject (write nothing).
 *
 * Data flows over IPC `memory-v10:*` (main uses MemoryManagerV10 from
 * @open-bot/tools). Props follow the MemoryView pattern (bots + botId +
 * onSelectBot).
 */
import { useEffect, useRef, useState } from 'react';
import { useT } from '../i18n/useT';
import { redactErrorMessage } from './settingsChildErrorRedaction';
import type {
  BotConfigLike,
  V10BlockView,
  V10QuarantineView,
  V10RetrievalHitView,
  V10StatsView,
  V10TimelineEntryView,
} from '../types';

interface Props {
  bots: BotConfigLike[];
  botId: string | null;
  onSelectBot: (id: string) => void;
}

export default function MemoryV10View({ bots, botId, onSelectBot }: Props) {
  const t = useT();
  const [stats, setStats] = useState<V10StatsView | null>(null);
  const [blocks, setBlocks] = useState<V10BlockView[]>([]);
  const [quarantine, setQuarantine] = useState<V10QuarantineView[]>([]);
  const [recallHits, setRecallHits] = useState<V10RetrievalHitView[]>([]);
  const [recallQuery, setRecallQuery] = useState('');
  const [recallAsOf, setRecallAsOf] = useState('');
  const [timeline, setTimeline] = useState<V10TimelineEntryView[]>([]);
  const [timelineSubject, setTimelineSubject] = useState('user');
  const [rollbackForId, setRollbackForId] = useState('');
  const [rollbackVersion, setRollbackVersion] = useState('');
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const activeBot = bots.find((b) => b.id === botId) ?? bots[0] ?? null;
  const activeBotIdRef = useRef<string | null>(activeBot?.id ?? null);
  const recallQueryRef = useRef(recallQuery);
  const recallAsOfRef = useRef(recallAsOf);
  const timelineSubjectRef = useRef(timelineSubject);
  const mountedRef = useRef(false);
  const loadGenerationRef = useRef(0);
  const recallGenerationRef = useRef(0);
  const timelineGenerationRef = useRef(0);
  const actionGenerationRef = useRef<Record<string, number>>({});
  const searchingRef = useRef(searching);
  const beginAction = (key: string, targetBotId: string) => {
    const requestId = (actionGenerationRef.current[key] ?? 0) + 1;
    actionGenerationRef.current[key] = requestId;
    return () => mountedRef.current && activeBotIdRef.current === targetBotId && actionGenerationRef.current[key] === requestId;
  };
  const invalidateActions = () => {
    for (const key of Object.keys(actionGenerationRef.current)) {
      actionGenerationRef.current[key] = (actionGenerationRef.current[key] ?? 0) + 1;
    }
  };
  activeBotIdRef.current = activeBot?.id ?? null;
  recallQueryRef.current = recallQuery;
  recallAsOfRef.current = recallAsOf;
  timelineSubjectRef.current = timelineSubject;
  searchingRef.current = searching;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadGenerationRef.current += 1;
      recallGenerationRef.current += 1;
      timelineGenerationRef.current += 1;
      invalidateActions();
    };
  }, []);

  const load = async (id: string | null) => {
    if (!mountedRef.current || activeBotIdRef.current !== id) return;
    const requestId = ++loadGenerationRef.current;
    const isCurrent = () => mountedRef.current && activeBotIdRef.current === id && loadGenerationRef.current === requestId;
    if (!id) {
      if (!isCurrent()) return;
      setStats(null);
      setBlocks([]);
      setQuarantine([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const [st, bl, qu] = await Promise.all([
        window.openBot.getMemoryV10Stats({ botId: id }),
        window.openBot.listMemoryV10Blocks({ botId: id }),
        window.openBot.listMemoryV10Quarantine({ botId: id }),
      ]);
      if (!isCurrent()) return;
      setStats(st);
      setBlocks(bl);
      setQuarantine(qu);
    } catch (err) {
      if (isCurrent()) setError(redactErrorMessage(err, t('common.error', { message: t('memoryV10.statsTitle') })));
    } finally {
      if (isCurrent()) setLoading(false);
    }
  };

  useEffect(() => {
    recallGenerationRef.current += 1;
    timelineGenerationRef.current += 1;
    invalidateActions();
    searchingRef.current = '';
    setSearching('');
    setRecallHits([]);
    setTimeline([]);
    void load(activeBot?.id ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBot?.id]);

  useEffect(() => {
    recallGenerationRef.current += 1;
    if (searchingRef.current === 'recall') {
      searchingRef.current = '';
      setSearching('');
    }
    setRecallHits([]);
  }, [recallQuery, recallAsOf]);

  useEffect(() => {
    timelineGenerationRef.current += 1;
    if (searchingRef.current === 'timeline') {
      searchingRef.current = '';
      setSearching('');
    }
    setTimeline([]);
  }, [timelineSubject]);

  const runRecall = async () => {
    const targetBotId = activeBotIdRef.current;
    const targetQuery = recallQueryRef.current.trim();
    const targetAsOf = recallAsOfRef.current.trim();
    if (!mountedRef.current || !targetBotId || targetQuery === '') return;
    const requestId = ++recallGenerationRef.current;
    const isCurrent = () => mountedRef.current && activeBotIdRef.current === targetBotId && recallQueryRef.current.trim() === targetQuery && recallAsOfRef.current.trim() === targetAsOf && recallGenerationRef.current === requestId;
    searchingRef.current = 'recall';
    setSearching('recall');
    setError('');
    try {
      const res = await window.openBot.searchMemoryV10({
        botId: targetBotId,
        query: targetQuery,
        asOf: targetAsOf === '' ? undefined : targetAsOf,
      });
      if (!isCurrent()) return;
      setRecallHits(res.hits);
      setNotice(t('memoryV10.recallFound', { count: String(res.hits.length) }));
    } catch (err) {
      if (isCurrent()) setError(redactErrorMessage(err, t('common.error', { message: t('memoryV10.statsTitle') })));
    } finally {
      if (isCurrent() && searchingRef.current === 'recall') {
        searchingRef.current = '';
        setSearching('');
      }
    }
  };

  const runTimeline = async () => {
    const targetBotId = activeBotIdRef.current;
    const targetSubject = timelineSubjectRef.current.trim();
    if (!mountedRef.current || !targetBotId || targetSubject === '') return;
    const requestId = ++timelineGenerationRef.current;
    const isCurrent = () => mountedRef.current && activeBotIdRef.current === targetBotId && timelineSubjectRef.current.trim() === targetSubject && timelineGenerationRef.current === requestId;
    searchingRef.current = 'timeline';
    setSearching('timeline');
    setError('');
    try {
      const entries = await window.openBot.getMemoryV10Timeline({ botId: targetBotId, subject: targetSubject });
      if (isCurrent()) setTimeline(entries);
    } catch (err) {
      if (isCurrent()) setError(redactErrorMessage(err, t('common.error', { message: t('memoryV10.statsTitle') })));
    } finally {
      if (isCurrent() && searchingRef.current === 'timeline') {
        searchingRef.current = '';
        setSearching('');
      }
    }
  };

  const decideQuarantine = async (id: string, approve: boolean) => {
    const targetBotId = activeBotIdRef.current;
    if (!mountedRef.current || !targetBotId) return;
    const statusKey = `quarantine-${id}`;
    const isCurrent = beginAction(`quarantine:${id}`, targetBotId);
    searchingRef.current = statusKey;
    setSearching(`quarantine-${id}`);
    setError('');
    try {
      const res = await window.openBot.decideMemoryV10Quarantine({ botId: targetBotId, id, approve });
      if (!isCurrent()) return;
      setNotice(t('memoryV10.quarantineDecided', { status: res.status }));
      await load(targetBotId);
    } catch (err) {
      if (isCurrent()) setError(redactErrorMessage(err, t('common.error', { message: t('memoryV10.statsTitle') })));
    } finally {
      if (isCurrent() && searchingRef.current === statusKey) {
        searchingRef.current = '';
        setSearching('');
      }
    }
  };

  const doRollback = async (blockId: string) => {
    const targetBotId = activeBotIdRef.current;
    if (!mountedRef.current || !targetBotId || rollbackVersion.trim() === '') return;
    const toVersion = Number(rollbackVersion);
    if (!Number.isInteger(toVersion) || toVersion < 1) {
      setError(t('memoryV10.rollbackInvalidVersion'));
      return;
    }
    const statusKey = `rollback-${blockId}`;
    const isCurrent = beginAction(`rollback:${blockId}`, targetBotId);
    searchingRef.current = statusKey;
    setSearching(`rollback-${blockId}`);
    setError('');
    try {
      const report = await window.openBot.rollbackMemoryV10Block({ botId: targetBotId, blockId, toVersion });
      if (!isCurrent()) return;
      setNotice(t('memoryV10.rollbackDone', { version: String(report.newVersion) }));
      setRollbackForId('');
      setRollbackVersion('');
      await load(targetBotId);
    } catch (err) {
      if (isCurrent()) setError(redactErrorMessage(err, t('common.error', { message: t('memoryV10.statsTitle') })));
    } finally {
      if (isCurrent() && searchingRef.current === statusKey) {
        searchingRef.current = '';
        setSearching('');
      }
    }
  };

  if (loading) return <div data-testid="memory-v10-loading">{t('memoryV10.loading')}</div>;

  return (
    <div data-testid="memory-v10-view">
      <div className="row" data-testid="memory-v10-bot-row">
        <label>
          {t('memoryV10.bot')}
          <select
            data-testid="memory-v10-bot-select"
            value={activeBot?.id ?? ''}
            onChange={(e) => onSelectBot(e.target.value)}
          >
            {bots.map((b) => (
              <option key={b.id} value={b.id}>{b.name ?? b.id}</option>
            ))}
          </select>
        </label>
        <button type="button" data-testid="memory-v10-refresh" onClick={() => void load(activeBot?.id ?? null)}>
          {t('memoryV10.refresh')}
        </button>
      </div>
      {error !== '' && <div className="error" data-testid="memory-v10-error">{error}</div>}
      {notice !== '' && <div data-testid="memory-v10-notice">{notice}</div>}

      {stats && (
        <div data-testid="memory-v10-stats">
          <h3>{t('memoryV10.statsTitle')}</h3>
          <ul>
            <li>{t('memoryV10.statsWorking', { count: String(stats.workingItems) })}</li>
            <li>{t('memoryV10.statsEpisodes', { count: String(stats.episodes) })}</li>
            <li>{t('memoryV10.statsFacts', { active: String(stats.factsActive), superseded: String(stats.factsSuperseded), deleted: String(stats.factsDeleted) })}</li>
            <li>{t('memoryV10.statsProcedures', { count: String(stats.procedures) })}</li>
            <li>{t('memoryV10.statsBlocks', { blocks: String(stats.blocks), versions: String(stats.blockVersions) })}</li>
            <li>{t('memoryV10.statsQuarantine', { count: String(stats.quarantinePending) })}</li>
          </ul>
        </div>
      )}

      <div data-testid="memory-v10-recall">
        <h3>{t('memoryV10.recallTitle')}</h3>
        <div className="row">
          <input
            data-testid="memory-v10-recall-query"
            value={recallQuery}
            onChange={(e) => setRecallQuery(e.target.value)}
            placeholder={t('memoryV10.recallPlaceholder')}
          />
          <input
            data-testid="memory-v10-recall-asof"
            value={recallAsOf}
            onChange={(e) => setRecallAsOf(e.target.value)}
            placeholder={t('memoryV10.recallAsOfPlaceholder')}
          />
          <button type="button" data-testid="memory-v10-recall-search" disabled={searching === 'recall'} onClick={() => void runRecall()}>
            {t('memoryV10.search')}
          </button>
        </div>
        {recallHits.length === 0 ? (
          <p>{t('memoryV10.recallEmpty')}</p>
        ) : (
          <table data-testid="memory-v10-recall-table">
            <thead>
              <tr>
                <th>{t('memoryV10.colKind')}</th>
                <th>{t('memoryV10.colText')}</th>
                <th>{t('memoryV10.colVector')}</th>
                <th>{t('memoryV10.colBm25')}</th>
                <th>{t('memoryV10.colEntity')}</th>
                <th>{t('memoryV10.colTotal')}</th>
                <th>{t('memoryV10.colReasons')}</th>
              </tr>
            </thead>
            <tbody>
              {recallHits.map((h) => (
                <tr key={h.id} data-testid="memory-v10-recall-row">
                  <td>{h.kind}</td>
                  <td>{h.text}</td>
                  <td>{h.scores.vector.toFixed(2)}</td>
                  <td>{h.scores.bm25.toFixed(2)}</td>
                  <td>{h.scores.entity.toFixed(2)}</td>
                  <td><strong>{h.scores.total.toFixed(2)}</strong></td>
                  <td>{h.reasons.join(' · ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div data-testid="memory-v10-timeline">
        <h3>{t('memoryV10.timelineTitle')}</h3>
        <div className="row">
          <input
            data-testid="memory-v10-timeline-subject"
            value={timelineSubject}
            onChange={(e) => setTimelineSubject(e.target.value)}
            placeholder={t('memoryV10.timelinePlaceholder')}
          />
          <button type="button" data-testid="memory-v10-timeline-load" disabled={searching === 'timeline'} onClick={() => void runTimeline()}>
            {t('memoryV10.search')}
          </button>
        </div>
        {timeline.length === 0 ? (
          <p>{t('memoryV10.timelineEmpty')}</p>
        ) : (
          <table data-testid="memory-v10-timeline-table">
            <thead>
              <tr>
                <th>{t('memoryV10.colFact')}</th>
                <th>{t('memoryV10.colStatus')}</th>
                <th>{t('memoryV10.colStartsAt')}</th>
                <th>{t('memoryV10.colEndsAt')}</th>
                <th>{t('memoryV10.colReplacedBy')}</th>
              </tr>
            </thead>
            <tbody>
              {timeline.map((e, i) => (
                <tr key={`${e.fact}-${i}`} data-testid="memory-v10-timeline-row">
                  <td>{e.fact}</td>
                  <td>{e.status}</td>
                  <td>{e.startsAt.slice(0, 10)}</td>
                  <td>{e.endsAt ? e.endsAt.slice(0, 10) : '—'}</td>
                  <td>{e.replacedBy ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div data-testid="memory-v10-blocks">
        <h3>{t('memoryV10.blocksTitle')}</h3>
        {blocks.length === 0 ? (
          <p>{t('memoryV10.blocksEmpty')}</p>
        ) : (
          <ul data-testid="memory-v10-blocks-list">
            {blocks.map((b) => (
              <li key={b.id} data-testid="memory-v10-block-row">
                <strong>{b.label}</strong> ({b.kind}) — {t('memoryV10.blockVersion', { branch: b.currentBranch, version: String(b.currentVersion) })}
                <pre>{b.currentContent}</pre>
                <div className="row">
                  <button
                    type="button"
                    data-testid="memory-v10-rollback-toggle"
                    onClick={() => {
                      setRollbackForId(rollbackForId === b.id ? '' : b.id);
                      setRollbackVersion('');
                    }}
                  >
                    {t('memoryV10.rollback')}
                  </button>
                  {rollbackForId === b.id && (
                    <>
                      <input
                        data-testid="memory-v10-rollback-version"
                        value={rollbackVersion}
                        onChange={(e) => setRollbackVersion(e.target.value)}
                        placeholder={t('memoryV10.rollbackPlaceholder')}
                      />
                      <button
                        type="button"
                        data-testid="memory-v10-rollback-confirm"
                        disabled={searching === `rollback-${b.id}`}
                        onClick={() => void doRollback(b.id)}
                      >
                        {t('memoryV10.rollbackConfirm')}
                      </button>
                    </>
                  )}
                </div>
                <details>
                  <summary>{t('memoryV10.versionsTitle', { count: String(b.versions.length) })}</summary>
                  <ul>
                    {b.versions.map((v) => (
                      <li key={v.version}>
                        v{v.version} [{v.branch}] {v.message} — {v.author} ({v.createdAt.slice(0, 10)})
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div data-testid="memory-v10-quarantine">
        <h3>{t('memoryV10.quarantineTitle')}</h3>
        {quarantine.length === 0 ? (
          <p>{t('memoryV10.quarantineEmpty')}</p>
        ) : (
          <ul data-testid="memory-v10-quarantine-list">
            {quarantine.map((q) => (
              <li key={q.id} data-testid="memory-v10-quarantine-row">
                <strong>{q.candidate}</strong>
                <p>{q.detail}</p>
                <div className="row">
                  <button
                    type="button"
                    data-testid="memory-v10-quarantine-approve"
                    disabled={searching === `quarantine-${q.id}`}
                    onClick={() => void decideQuarantine(q.id, true)}
                  >
                    {t('memoryV10.approve')}
                  </button>
                  <button
                    type="button"
                    data-testid="memory-v10-quarantine-reject"
                    disabled={searching === `quarantine-${q.id}`}
                    onClick={() => void decideQuarantine(q.id, false)}
                  >
                    {t('memoryV10.reject')}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
