/**
 * MemoryV3View — memory v3 UI (v1.02, Team T2).
 *
 * Three sections on one screen, all local:
 *  - Block conflicts: pending contradictions between a memory block
 *    and incoming facts, with both sides' evidence (old line +
 *    block version, new fact + source + confidence) and three
 *    resolutions (keep current / accept new / merge by hand).
 *  - Temporal contradictions: pick two time windows (default: last
 *    week vs this week) and see what the user said in one window
 *    that contradicts the other, with timestamped evidence.
 *  - Block version history: pick a block label, see every past
 *    version, restore any version (it returns as a NEW version —
 *    history is never rewritten).
 *
 * Props follow the MemoryBlocksView pattern (bots + botId +
 * onSelectBot). Mounted inside MemoryView under the "Memory v3" tab.
 * Data flows over IPC `memory-v3:*` (no embeddings reach the
 * renderer).
 */
import { useEffect, useRef, useState } from 'react';
import { useT } from '../i18n/useT';
import { redactMemoryErrorMessage } from './memoryErrorRedaction';
import type {
  BotConfigLike,
  MemoryV3BlockVersionView,
  MemoryV3ConflictView,
  MemoryV3ContradictionView,
} from '../types';

interface Props {
  bots: BotConfigLike[];
  botId: string | null;
  onSelectBot: (id: string) => void;
}

function isoDate(daysAgo: number): string {
  const d = new Date(Date.now() - daysAgo * 86_400_000);
  return d.toISOString().slice(0, 10);
}

export default function MemoryV3View({ bots, botId, onSelectBot }: Props) {
  const t = useT();
  const [conflicts, setConflicts] = useState<MemoryV3ConflictView[]>([]);
  const [mergedText, setMergedText] = useState<Record<string, string>>({});
  const [windowAFrom, setWindowAFrom] = useState(isoDate(14));
  const [windowATo, setWindowATo] = useState(isoDate(7));
  const [windowBFrom, setWindowBFrom] = useState(isoDate(7));
  const [windowBTo, setWindowBTo] = useState(isoDate(0));
  const [contradictions, setContradictions] = useState<MemoryV3ContradictionView[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [blockLabel, setBlockLabel] = useState('human');
  const [versions, setVersions] = useState<MemoryV3BlockVersionView[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const mountedRef = useRef(false);
  const activeBotIdRef = useRef<string | null>(null);
  const blockLabelRef = useRef(blockLabel);
  const windowFilterKey = JSON.stringify([windowAFrom, windowATo, windowBFrom, windowBTo]);
  const windowFilterKeyRef = useRef(windowFilterKey);
  const conflictsGenerationRef = useRef(0);
  const searchGenerationRef = useRef(0);
  const historyGenerationRef = useRef(0);
  const resolveGenerationRef = useRef(0);
  const restoreGenerationRef = useRef(0);

  const activeBot = bots.find((b) => b.id === botId) ?? bots[0] ?? null;
  activeBotIdRef.current = activeBot?.id ?? null;
  blockLabelRef.current = blockLabel;
  windowFilterKeyRef.current = windowFilterKey;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      conflictsGenerationRef.current += 1;
      searchGenerationRef.current += 1;
      historyGenerationRef.current += 1;
      resolveGenerationRef.current += 1;
      restoreGenerationRef.current += 1;
    };
  }, []);

  const loadConflicts = async (id: string | null) => {
    if (!mountedRef.current || activeBotIdRef.current !== id) return;
    const requestId = ++conflictsGenerationRef.current;
    const isCurrent = () => mountedRef.current && activeBotIdRef.current === id && conflictsGenerationRef.current === requestId;
    if (!id) {
      if (!isCurrent()) return;
      setConflicts([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const list = await window.openBot.listMemoryV3Conflicts({ botId: id, action: 'list' });
      if (!isCurrent()) return;
      setConflicts(Array.isArray(list) ? list : [list]);
    } catch (e) {
      if (isCurrent()) setError(redactMemoryErrorMessage(e, t('memory.v3.loadError')));
    } finally {
      if (isCurrent()) setLoading(false);
    }
  };

  useEffect(() => {
    searchGenerationRef.current += 1;
    historyGenerationRef.current += 1;
    resolveGenerationRef.current += 1;
    restoreGenerationRef.current += 1;
    setSearching(false);
    setContradictions(null);
    setVersions(null);
    void loadConflicts(activeBot?.id ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBot?.id]);

  useEffect(() => {
    searchGenerationRef.current += 1;
    setSearching(false);
    setContradictions(null);
  }, [windowFilterKey]);

  useEffect(() => {
    historyGenerationRef.current += 1;
    setVersions(null);
  }, [blockLabel]);

  const resolve = async (conflict: MemoryV3ConflictView, resolution: 'keep-current' | 'accept-new' | 'merged') => {
    const targetBotId = activeBotIdRef.current;
    if (!mountedRef.current || !targetBotId) return;
    const requestId = ++resolveGenerationRef.current;
    const isCurrent = () => mountedRef.current && activeBotIdRef.current === targetBotId && resolveGenerationRef.current === requestId;
    setError('');
    setNotice('');
    try {
      const text = mergedText[conflict.id] ?? '';
      if (resolution === 'merged' && text.trim() === '') {
        if (isCurrent()) setError(t('memory.v3.mergeNeedsText'));
        return;
      }
      const resolved = await window.openBot.listMemoryV3Conflicts({
        botId: targetBotId,
        action: 'resolve',
        conflictId: conflict.id,
        resolution,
        ...(resolution === 'merged' ? { resolvedText: text.trim() } : {}),
      });
      if (!isCurrent()) return;
      const done = Array.isArray(resolved) ? null : resolved;
      if (done) {
        setConflicts((prev) => prev.map((c) => (c.id === done.id ? done : c)));
        setNotice(t('memory.v3.resolvedOk'));
      }
    } catch (e) {
      if (isCurrent()) setError(redactMemoryErrorMessage(e, t('memory.v3.resolveError')));
    }
  };

  const searchContradictions = async () => {
    const targetBotId = activeBotIdRef.current;
    const targetWindowKey = windowFilterKeyRef.current;
    if (!mountedRef.current || !targetBotId) return;
    const requestId = ++searchGenerationRef.current;
    const isCurrent = () => mountedRef.current && activeBotIdRef.current === targetBotId && windowFilterKeyRef.current === targetWindowKey && searchGenerationRef.current === requestId;
    setSearching(true);
    setError('');
    setNotice('');
    try {
      const found = await window.openBot.findMemoryV3Contradictions({
        botId: targetBotId,
        windowAFrom: `${windowAFrom}T00:00:00.000Z`,
        windowATo: `${windowATo}T00:00:00.000Z`,
        windowBFrom: `${windowBFrom}T00:00:00.000Z`,
        windowBTo: `${windowBTo}T00:00:00.000Z`,
      });
      if (!isCurrent()) return;
      setContradictions(found);
      if (found.length === 0) setNotice(t('memory.v3.noContradictions'));
    } catch (e) {
      if (isCurrent()) setError(redactMemoryErrorMessage(e, t('memory.v3.loadError')));
    } finally {
      if (isCurrent()) setSearching(false);
    }
  };

  const loadHistory = async () => {
    const targetBotId = activeBotIdRef.current;
    const targetBlockLabel = blockLabelRef.current.trim();
    if (!mountedRef.current || !targetBotId || targetBlockLabel === '') return;
    const requestId = ++historyGenerationRef.current;
    const isCurrent = () => mountedRef.current && activeBotIdRef.current === targetBotId && blockLabelRef.current.trim() === targetBlockLabel && historyGenerationRef.current === requestId;
    setError('');
    setNotice('');
    try {
      const list = await window.openBot.getMemoryV3BlockHistory({
        botId: targetBotId,
        action: 'list',
        block: targetBlockLabel,
      });
      if (!isCurrent()) return;
      setVersions(Array.isArray(list) ? list : []);
      if (Array.isArray(list) && list.length === 0) setNotice(t('memory.v3.noVersions'));
    } catch (e) {
      if (isCurrent()) setError(redactMemoryErrorMessage(e, t('memory.v3.loadError')));
    }
  };

  const restore = async (version: MemoryV3BlockVersionView) => {
    const targetBotId = activeBotIdRef.current;
    const targetBlockLabel = blockLabelRef.current.trim();
    if (!mountedRef.current || !targetBotId) return;
    const requestId = ++restoreGenerationRef.current;
    const isCurrent = () => mountedRef.current && activeBotIdRef.current === targetBotId && blockLabelRef.current.trim() === targetBlockLabel && restoreGenerationRef.current === requestId;
    setError('');
    setNotice('');
    try {
      await window.openBot.getMemoryV3BlockHistory({
        botId: targetBotId,
        action: 'restore',
        block: version.label,
        version: version.version,
      });
      if (!isCurrent()) return;
      setNotice(t('memory.v3.restoredOk'));
      await loadHistory();
    } catch (e) {
      if (isCurrent()) setError(redactMemoryErrorMessage(e, t('memory.v3.restoreError')));
    }
  };

  const pending = conflicts.filter((c) => c.status === 'pending');

  return (
    <div data-testid="memory-v3-view">
      <div className="row">
        <label>
          {t('memory.bot')}
          <select value={activeBot?.id ?? ''} onChange={(e) => onSelectBot(e.target.value)} data-testid="memory-v3-bot-select">
            {bots.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {loading ? (
        <p className="hint">{t('memory.loading')}</p>
      ) : (
        <>
          {error !== '' && <p className="error" role="alert" aria-live="assertive" aria-atomic="true">{error}</p>}
          {notice !== '' && <p className="hint">{notice}</p>}

          <h3>{t('memory.v3.conflictsTitle')}</h3>
          <p className="hint">{t('memory.v3.conflictsIntro')}</p>
          {pending.length === 0 ? (
            <p className="hint" data-testid="memory-v3-no-conflicts">
              {t('memory.v3.noConflicts')}
            </p>
          ) : (
            <ul data-testid="memory-v3-conflicts">
              {pending.map((c) => (
                <li key={c.id} data-testid={`memory-v3-conflict-${c.id}`}>
                  <div>
                    <strong>{c.label}</strong> · {c.predicate}
                  </div>
                  <div>
                    {t('memory.v3.oldSide')}: {c.oldSide.text} ({t('memory.v3.version')} {c.oldSide.blockVersion ?? '?'})
                  </div>
                  <div>
                    {t('memory.v3.newSide')}: {c.newSide.text}
                    {c.newSide.confidence !== undefined ? ` (${t('memory.confidence')} ${c.newSide.confidence.toFixed(2)})` : ''}
                    {c.newSide.at ? ` · ${c.newSide.at.slice(0, 10)}` : ''}
                  </div>
                  <div className="row">
                    <button className="btn secondary" data-testid={`memory-v3-keep-${c.id}`} onClick={() => void resolve(c, 'keep-current')}>
                      {t('memory.v3.keepCurrent')}
                    </button>
                    <button className="btn secondary" data-testid={`memory-v3-accept-${c.id}`} onClick={() => void resolve(c, 'accept-new')}>
                      {t('memory.v3.acceptNew')}
                    </button>
                    <input
                      value={mergedText[c.id] ?? ''}
                      onChange={(e) => setMergedText((prev) => ({ ...prev, [c.id]: e.target.value }))}
                      placeholder={t('memory.v3.mergedPlaceholder')}
                      data-testid={`memory-v3-merged-input-${c.id}`}
                    />
                    <button className="btn secondary" data-testid={`memory-v3-merge-${c.id}`} onClick={() => void resolve(c, 'merged')}>
                      {t('memory.v3.merge')}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <h3>{t('memory.v3.contradictionsTitle')}</h3>
          <p className="hint">{t('memory.v3.contradictionsIntro')}</p>
          <div className="row" data-testid="memory-v3-contradictions">
            <label>
              {t('memory.v3.windowA')}
              <input type="date" value={windowAFrom} onChange={(e) => setWindowAFrom(e.target.value)} data-testid="memory-v3-window-a-from" />
              <input type="date" value={windowATo} onChange={(e) => setWindowATo(e.target.value)} data-testid="memory-v3-window-a-to" />
            </label>
            <label>
              {t('memory.v3.windowB')}
              <input type="date" value={windowBFrom} onChange={(e) => setWindowBFrom(e.target.value)} data-testid="memory-v3-window-b-from" />
              <input type="date" value={windowBTo} onChange={(e) => setWindowBTo(e.target.value)} data-testid="memory-v3-window-b-to" />
            </label>
            <button className="btn" onClick={() => void searchContradictions()} disabled={searching} data-testid="memory-v3-search-contradictions">
              {searching ? t('memory.loading') : t('memory.v3.searchContradictions')}
            </button>
          </div>
          {contradictions !== null && contradictions.length > 0 && (
            <ul>
              {contradictions.map((c, i) => (
                <li key={`${c.subjectName}-${c.predicate}-${i}`}>
                  <div>{c.summary}</div>
                  <div className="hint">
                    {t('memory.v3.evidence')}: “{c.earlier.sourceText}” [{c.earlier.at.slice(0, 10)}] — “{c.later.sourceText}” [{c.later.at.slice(0, 10)}]
                  </div>
                </li>
              ))}
            </ul>
          )}

          <h3>{t('memory.v3.historyTitle')}</h3>
          <p className="hint">{t('memory.v3.historyIntro')}</p>
          <div className="row" data-testid="memory-v3-block-history">
            <label>
              {t('memory.v3.blockLabel')}
              <input value={blockLabel} onChange={(e) => setBlockLabel(e.target.value)} data-testid="memory-v3-block-label" />
            </label>
            <button className="btn secondary" onClick={() => void loadHistory()} data-testid="memory-v3-load-history">
              {t('memory.v3.loadHistory')}
            </button>
          </div>
          {versions !== null && versions.length > 0 && (
            <ul>
              {versions.map((v) => (
                <li key={v.version}>
                  <strong>
                    {t('memory.v3.version')} {v.version}
                  </strong>{' '}
                  · {v.action} · {v.actor} · {v.at.slice(0, 19).replace('T', ' ')}
                  <div className="hint">{v.content}</div>
                  <button className="btn secondary" data-testid={`memory-v3-restore-${v.version}`} onClick={() => void restore(v)}>
                    {t('memory.v3.restore')}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
