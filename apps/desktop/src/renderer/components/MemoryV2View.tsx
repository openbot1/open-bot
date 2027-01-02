/**
 * MemoryV2View — memory v2 management (v0.97, Team T4).
 *
 * Three sections on one screen, all local:
 *  - Hybrid search: one query box over long-term memories, memory
 *    blocks and the temporal graph, with a per-result explanation of
 *    which signal matched (semantic / keyword / graph).
 *  - Temporal graph: entities + relations with validity windows,
 *    trust scores and quarantine flags.
 *  - Sleep agent: config (enabled, steps threshold), steps since the
 *    last run, last run report, and a manual run button. Runs are
 *    background work — the button only starts one, it never blocks
 *    the chat.
 *  - Provenance / quota: per-bot usage vs caps, so the user can see
 *    how full memory is before it starts refusing new facts.
 *
 * Props follow the MemoryBlocksView pattern (bots + botId +
 * onSelectBot). Mounted inside MemoryView under the "Memory v2" tab.
 */
import { useEffect, useRef, useState } from 'react';
import { useT } from '../i18n/useT';
import { redactMemoryErrorMessage } from './memoryErrorRedaction';
import type {
  BotConfigLike,
  MemoryV2GraphView,
  MemoryV2ProvenanceView,
  MemoryV2SearchView,
  MemoryV2SleepView,
} from '../types';

interface Props {
  bots: BotConfigLike[];
  botId: string | null;
  onSelectBot: (id: string) => void;
}

export default function MemoryV2View({ bots, botId, onSelectBot }: Props) {
  const t = useT();
  const [graph, setGraph] = useState<MemoryV2GraphView | null>(null);
  const [sleep, setSleep] = useState<MemoryV2SleepView | null>(null);
  const [provenance, setProvenance] = useState<MemoryV2ProvenanceView | null>(null);
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState<MemoryV2SearchView | null>(null);
  const [searching, setSearching] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const activeBot = bots.find((b) => b.id === botId) ?? bots[0] ?? null;
  const activeBotIdRef = useRef<string | null>(activeBot?.id ?? null);
  const queryRef = useRef(query);
  const mountedRef = useRef(false);
  const loadGenerationRef = useRef(0);
  const searchGenerationRef = useRef(0);
  const sleepConfigGenerationRef = useRef(0);
  const sleepRunGenerationRef = useRef(0);
  activeBotIdRef.current = activeBot?.id ?? null;
  queryRef.current = query;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadGenerationRef.current += 1;
      searchGenerationRef.current += 1;
      sleepConfigGenerationRef.current += 1;
      sleepRunGenerationRef.current += 1;
    };
  }, []);

  const load = async (id: string | null) => {
    if (!mountedRef.current || activeBotIdRef.current !== id) return;
    const requestId = ++loadGenerationRef.current;
    const isCurrent = () => mountedRef.current && activeBotIdRef.current === id && loadGenerationRef.current === requestId;
    if (!id) {
      if (!isCurrent()) return;
      setGraph(null);
      setSleep(null);
      setProvenance(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const [g, s, p] = await Promise.all([
        window.openBot.getMemoryV2Graph({ botId: id }),
        window.openBot.getMemoryV2Sleep({ botId: id, action: 'status' }),
        window.openBot.getMemoryV2Provenance({ botId: id }),
      ]);
      if (!isCurrent()) return;
      setGraph(g);
      setSleep(s);
      setProvenance(p);
    } catch (e) {
      if (isCurrent()) setError(redactMemoryErrorMessage(e, t('memoryV2.loadError')));
    } finally {
      if (isCurrent()) setLoading(false);
    }
  };

  useEffect(() => {
    searchGenerationRef.current += 1;
    sleepConfigGenerationRef.current += 1;
    sleepRunGenerationRef.current += 1;
    setSearch(null);
    setSearching(false);
    void load(activeBot?.id ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBot?.id]);

  useEffect(() => {
    searchGenerationRef.current += 1;
    setSearching(false);
    setSearch(null);
  }, [query]);

  const refresh = () => {
    setNotice('');
    void load(activeBot?.id ?? null);
  };

  const runSearch = async () => {
    const targetBotId = activeBotIdRef.current;
    const targetQuery = queryRef.current.trim();
    if (!mountedRef.current || !targetBotId || targetQuery === '') return;
    const requestId = ++searchGenerationRef.current;
    const isCurrent = () => mountedRef.current && activeBotIdRef.current === targetBotId && queryRef.current.trim() === targetQuery && searchGenerationRef.current === requestId;
    setSearching(true);
    setError('');
    try {
      const result = await window.openBot.searchMemoryV2({ botId: targetBotId, query: targetQuery, topK: 10 });
      if (isCurrent()) setSearch(result);
    } catch (e) {
      if (isCurrent()) setError(redactMemoryErrorMessage(e, t('memoryV2.searchError')));
    } finally {
      if (isCurrent()) setSearching(false);
    }
  };

  const toggleSleep = async () => {
    const targetBotId = activeBotIdRef.current;
    if (!mountedRef.current || !targetBotId || !sleep?.config) return;
    const requestId = ++sleepConfigGenerationRef.current;
    const isCurrent = () => mountedRef.current && activeBotIdRef.current === targetBotId && sleepConfigGenerationRef.current === requestId;
    setError('');
    try {
      const next = await window.openBot.getMemoryV2Sleep({
        botId: targetBotId,
        action: 'configure',
        enabled: !sleep.config.enabled,
      });
      if (!isCurrent()) return;
      setSleep((prev) => (prev ? { ...prev, config: next.config } : prev));
      setNotice(t('memoryV2.sleepUpdated'));
    } catch (e) {
      if (isCurrent()) setError(redactMemoryErrorMessage(e, t('memoryV2.saveError')));
    }
  };

  const runSleepNow = async () => {
    const targetBotId = activeBotIdRef.current;
    if (!mountedRef.current || !targetBotId) return;
    const requestId = ++sleepRunGenerationRef.current;
    const isCurrent = () => mountedRef.current && activeBotIdRef.current === targetBotId && sleepRunGenerationRef.current === requestId;
    setError('');
    try {
      const result = await window.openBot.getMemoryV2Sleep({ botId: targetBotId, action: 'run' });
      if (!isCurrent()) return;
      setSleep((prev) => (prev ? { ...prev, lastReport: result.report ?? prev.lastReport, stepsSinceLastRun: 0 } : prev));
      setNotice(t('memoryV2.sleepRan', { stored: result.report?.factsStored ?? 0 }));
    } catch (e) {
      if (isCurrent()) setError(redactMemoryErrorMessage(e, t('memoryV2.saveError')));
    }
  };

  if (!activeBot) {
    return <p>{t('memory.noBot')}</p>;
  }

  return (
    <div>
      <div className="row">
        <label>
          {t('memory.bot')}
          <select value={activeBot.id} onChange={(e) => onSelectBot(e.target.value)}>
            {bots.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
        <button type="button" data-testid="memory-v2-refresh" onClick={refresh}>
          {t('memoryV2.refresh')}
        </button>
      </div>
      {loading && <p>{t('memory.loading')}</p>}
      {error !== '' && <p className="error" role="alert" aria-live="assertive" aria-atomic="true">{error}</p>}
      {notice !== '' && <p>{notice}</p>}

      <h3>{t('memoryV2.searchTitle')}</h3>
      <div className="row">
        <input
          data-testid="memory-v2-search-input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void runSearch();
          }}
          placeholder={t('memoryV2.searchPlaceholder')}
          aria-label={t('memoryV2.searchTitle')}
        />
        <button type="button" data-testid="memory-v2-search-button" onClick={() => void runSearch()} disabled={searching || query.trim() === ''}>
          {searching ? t('memory.loading') : t('memoryV2.search')}
        </button>
      </div>
      {search && (
        <div>
          <p>
            {t('memoryV2.searchResults', { count: search.hits.length })}
            {!search.semanticAvailable && ` (${t('memoryV2.keywordOnly')})`}
          </p>
          {search.hits.map((hit) => (
            <div key={hit.id} className="card">
              <div>
                <strong>{hit.kind}</strong> — {hit.text}
              </div>
              <div>
                {t('memoryV2.score')}: {hit.score.toFixed(2)} · {hit.explanation}
              </div>
            </div>
          ))}
        </div>
      )}

      <h3>{t('memoryV2.sleepTitle')}</h3>
      {sleep?.config && (
        <div className="card">
          <p>
            {t('memoryV2.sleepEnabled')}: {sleep.config.enabled ? t('memoryV2.yes') : t('memoryV2.no')}
            {' · '}
            {t('memoryV2.stepsThreshold')}: {sleep.config.stepsThreshold}
            {' · '}
            {t('memoryV2.stepsSinceRun')}: {sleep.stepsSinceLastRun ?? 0}
          </p>
          <div className="row">
            <button type="button" data-testid="memory-v2-sleep-toggle" onClick={() => void toggleSleep()}>
              {sleep.config.enabled ? t('memoryV2.disableSleep') : t('memoryV2.enableSleep')}
            </button>
            <button type="button" data-testid="memory-v2-sleep-run" onClick={() => void runSleepNow()}>
              {t('memoryV2.runSleepNow')}
            </button>
          </div>
          {sleep.lastReport && (
            <p>
              {t('memoryV2.lastRun')}: {sleep.lastReport.ranAt} —{' '}
              {t('memoryV2.sleepSummary', {
                stored: sleep.lastReport.factsStored,
                flagged: sleep.lastReport.factsFlagged,
                contradictions: sleep.lastReport.contradictionsFound,
                entities: sleep.lastReport.graphEntitiesAdded,
                relations: sleep.lastReport.graphRelationsAdded,
              })}
            </p>
          )}
        </div>
      )}

      <h3>{t('memoryV2.graphTitle')}</h3>
      {graph && (
        <div>
          <p>
            {t('memoryV2.graphStats', { entities: graph.stats.entities, relations: graph.stats.relations })}
            {graph.stats.quarantinedEntities > 0 && ` · ${t('memoryV2.quarantined', { count: graph.stats.quarantinedEntities })}`}
          </p>
          {graph.entities.slice(0, 20).map((entity) => (
            <div key={entity.id} className="card">
              <div>
                <strong>{entity.name}</strong> ({entity.type})
                {entity.quarantined && ` — ${t('memoryV2.quarantinedLabel')}`}
              </div>
              {entity.description !== '' && <div>{entity.description}</div>}
              <div>
                {t('memoryV2.trust')}: {entity.trust.toFixed(2)}
                {entity.validFrom && ` · ${t('memoryV2.validFrom')}: ${entity.validFrom.slice(0, 10)}`}
                {entity.validTo && ` · ${t('memoryV2.validTo')}: ${entity.validTo.slice(0, 10)}`}
              </div>
            </div>
          ))}
          {graph.relations.slice(0, 20).map((relation) => {
            const from = graph.entities.find((e) => e.id === relation.fromEntityId)?.name ?? relation.fromEntityId;
            const to = graph.entities.find((e) => e.id === relation.toEntityId)?.name ?? relation.toEntityId;
            return (
              <div key={relation.id}>
                {from} — {relation.label} —&gt; {to}
                {relation.detail !== '' && ` (${relation.detail})`}
              </div>
            );
          })}
        </div>
      )}

      <h3>{t('memoryV2.quotaTitle')}</h3>
      {provenance && (
        <p>
          {t('memoryV2.quotaUsage', {
            items: provenance.usage.items,
            maxItems: provenance.quota.maxItems,
            chars: provenance.usage.chars,
            maxChars: provenance.quota.maxChars,
          })}
          {!provenance.quotaOk && ` — ${t('memoryV2.quotaExceeded')}`}
        </p>
      )}
    </div>
  );
}
