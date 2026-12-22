/**
 * MemoryView — long-term memory management (v0.95, Team D4).
 *
 * List / search / view / edit / delete memories of one bot (plus shared
 * memories), export to JSON. Everything local: memories live in
 * `<workspace>/.open-bot/memories.json`, embeddings via local Ollama
 * (nomic-embed-text); embedding vectors are NEVER shown in the UI.
 *
 * Props follow the CanvasView/AutomationsView pattern (bots + botId +
 * onSelectBot + onBack). Inline edit: value + tags (comma-separated).
 * Delete asks for confirmation in two steps (no window.confirm).
 */
import { type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useT } from '../i18n/useT';
import type { BotConfigLike, MemoryEntryView } from '../types';
import MemoryBlocksView from './MemoryBlocksView';
import MemoryBlocksEditor from './MemoryBlocksEditor';
import MemoryV2View from './MemoryV2View';
import GraphView from './GraphView';
import MemoryNotesView from './MemoryNotesView';
import VerbatimMemoryView from './VerbatimMemoryView';
import MemoryV3View from './MemoryV3View';
import MemoryV5View from './MemoryV5View';
import MemoryLettaView from './MemoryLettaView';
import MemoryTimelineView from './MemoryTimelineView';
import MemoryV10View from './MemoryV10View';
import MemoryV11View from './MemoryV11View';
import MemoryPanelV11 from './MemoryPanelV11';
import './MemoryView.css';

const MEMORY_TABS = [
  'memories', 'blocks', 'blocks-editor', 'v2', 'graph', 'verbatim', 'notes',
  'v3', 'v5', 'timeline', 'letta', 'v10', 'v11', 'v11-panel',
] as const;
type MemoryTab = (typeof MEMORY_TABS)[number];

interface Props {
  bots: BotConfigLike[];
  botId: string | null;
  onBack: () => void;
  onSelectBot: (id: string) => void;
}

function parseTags(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of text.split(',')) {
    const item = part.trim().toLowerCase();
    if (item === '' || seen.has(item)) continue;
    seen.add(item);
    out.push(item);
  }
  return out;
}

export default function MemoryView({ bots, botId, onBack, onSelectBot }: Props) {
  const t = useT();
  const [entries, setEntries] = useState<MemoryEntryView[]>([]);
  const [status, setStatus] = useState<{ total: number; embedded: number; ollamaAvailable: boolean; embeddingModel: string } | null>(null);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editingId, setEditingId] = useState('');
  const [editValue, setEditValue] = useState('');
  const [editTags, setEditTags] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState('');
  const [notice, setNotice] = useState('');
  // Prevent double-submit of save/delete for the same bot+memory while the
  // host mutation is in flight. Keep the ref as the synchronous single-flight
  // guard; state drives the accessible disabled/busy UI.
  const pendingMemoryMutationKeysRef = useRef(new Set<string>());
  const [pendingMemoryMutationKeys, setPendingMemoryMutationKeys] = useState<Set<string>>(new Set());
  const loadSequence = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  // v0.96 (Team T1): memory blocks tab — same MemoryView screen.
  // v0.96 (Team T1): memory blocks tab — same MemoryView screen.
  // v0.97 (Team T4): memory v2 tab (graph + hybrid search + sleep agent).
  // v0.98 (Team T1): knowledge graph tab.
  // v1.01 (Team T4): verbatim memory tab (verbatim, local-first).
  // v1.01 (Team T5): evolving notes tab.
  // v1.02 (Team T2): memory v3 tab (block conflicts, temporal contradictions, block history).
  // v1.04 (Team T1): memory v5 tab (health dashboard + consolidation v2).
  // v1.06 (Team T5): timeline tab — chronological memory events.
  // v1.08 (Team T5): blocks editor tab — versions + diff + restore.
  // v1.09 (Team T2): Letta-style memory v9 tab (core/recall/archival + sleep).
  // v1.10 (Team T1): memory v10 tab (Mem0 pipeline + bi-temporal graph +
  // CoALA + versioned blocks + fused 3-signal retrieval).
  // v1.11 (Doi T1): memory v11 tab (shared supervisor blocks + unified
  // block_history + <memory_blocks> + sleep-time consolidation).
  const [tab, setTab] = useState<MemoryTab>('memories');

  const activeBot = bots.find((b) => b.id === botId) ?? bots[0] ?? null;
  // Async mutations may outlive a bot switch. Keep their UI effects scoped to
  // the bot that initiated them so a late response cannot alter another bot's
  // entries, editor state or announcements.
  const activeBotIdRef = useRef<string | null>(activeBot?.id ?? null);
  const memoryMutationKey = (operationBotId: string, memoryId: string) =>
    JSON.stringify([operationBotId, memoryId]);
  const reserveMemoryMutation = (key: string): boolean => {
    if (pendingMemoryMutationKeysRef.current.has(key)) return false;
    pendingMemoryMutationKeysRef.current.add(key);
    setPendingMemoryMutationKeys(new Set(pendingMemoryMutationKeysRef.current));
    return true;
  };
  const releaseMemoryMutation = (key: string): void => {
    pendingMemoryMutationKeysRef.current.delete(key);
    if (mountedRef.current) {
      setPendingMemoryMutationKeys(new Set(pendingMemoryMutationKeysRef.current));
    }
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, current: MemoryTab) => {
    const currentIndex = MEMORY_TABS.indexOf(current);
    let nextIndex = currentIndex;
    switch (event.key) {
      case 'ArrowRight':
        nextIndex = (currentIndex + 1) % MEMORY_TABS.length;
        break;
      case 'ArrowLeft':
        nextIndex = (currentIndex - 1 + MEMORY_TABS.length) % MEMORY_TABS.length;
        break;
      case 'Home':
        nextIndex = 0;
        break;
      case 'End':
        nextIndex = MEMORY_TABS.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    const nextTab = MEMORY_TABS[nextIndex];
    setTab(nextTab);
    document.getElementById(`memory-tab-${nextTab}`)?.focus();
  };

  const load = async (id: string | null, q: string) => {
    const requestId = ++loadSequence.current;
    if (!id) {
      setEntries([]);
      setStatus(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setStatus(null);
    setError('');
    try {
      const [list, st] = await Promise.all([
        window.openBot.listMemories({ botId: id, ...(q.trim() ? { query: q.trim() } : {}) }),
        window.openBot.getMemoryStatus({ botId: id }),
      ]);
      // A slower search or previous bot must not replace the newest snapshot.
      if (requestId !== loadSequence.current) return;
      setEntries(list);
      setStatus(st);
    } catch (e) {
      if (requestId === loadSequence.current) {
        setError(e instanceof Error ? e.message : t('memory.loadError'));
      }
    } finally {
      if (requestId === loadSequence.current) setLoading(false);
    }
  };

  useLayoutEffect(() => {
    // Update the committed bot identity and hide the previous bot's snapshot
    // before paint. This prevents a one-frame cross-bot memory/status flash.
    activeBotIdRef.current = activeBot?.id ?? null;
    // Never keep the previous bot's rows available if the new bot load fails.
    setEntries([]);
    setQuery('');
    setEditingId('');
    setEditValue('');
    setEditTags('');
    setConfirmDeleteId('');
    setError('');
    setNotice('');
    void load(activeBot?.id ?? null, '');
    return () => {
      loadSequence.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBot?.id]);

  const search = () => {
    setNotice('');
    void load(activeBot?.id ?? null, query);
  };

  const startEdit = (entry: MemoryEntryView) => {
    setEditingId(entry.id);
    setEditValue(entry.value);
    setEditTags(entry.tags.join(', '));
    setConfirmDeleteId('');
    setNotice('');
  };

  const saveEdit = async (entry: MemoryEntryView) => {
    if (!activeBot) return;
    const operationBotId = activeBot.id;
    const mutationKey = memoryMutationKey(operationBotId, entry.id);
    if (!reserveMemoryMutation(mutationKey)) return;
    setError('');
    try {
      const updated = await window.openBot.updateMemory({
        botId: operationBotId,
        id: entry.id,
        value: editValue,
        tags: parseTags(editTags),
      });
      if (!mountedRef.current || activeBotIdRef.current !== operationBotId) return;
      setEntries((prev) => prev.map((e) => (e.id === entry.id ? updated : e)));
      // A save may settle after leaving and returning to this bot. Do not close
      // a different entry that the operator has started editing in the meantime.
      setEditingId((current) => (current === entry.id ? '' : current));
      setNotice(t('memory.updated'));
    } catch (e) {
      if (mountedRef.current && activeBotIdRef.current === operationBotId) {
        setError(e instanceof Error ? e.message : t('memory.saveError'));
      }
    } finally {
      releaseMemoryMutation(mutationKey);
    }
  };

  const remove = async (entry: MemoryEntryView) => {
    if (!activeBot) return;
    const operationBotId = activeBot.id;
    const mutationKey = memoryMutationKey(operationBotId, entry.id);
    if (!reserveMemoryMutation(mutationKey)) return;
    setError('');
    try {
      const res = await window.openBot.deleteMemory({ botId: operationBotId, id: entry.id });
      if (!mountedRef.current || activeBotIdRef.current !== operationBotId) return;
      if (res.deleted) {
        setEntries((prev) => prev.filter((e) => e.id !== entry.id));
        setNotice(t('memory.deleted'));
      } else {
        setError(t('memory.deleteError'));
      }
    } catch (e) {
      if (mountedRef.current && activeBotIdRef.current === operationBotId) {
        setError(e instanceof Error ? e.message : t('memory.deleteError'));
      }
    } finally {
      if (mountedRef.current && activeBotIdRef.current === operationBotId) {
        // A late delete must not dismiss a confirmation for another memory.
        setConfirmDeleteId((current) => (current === entry.id ? '' : current));
      }
      releaseMemoryMutation(mutationKey);
    }
  };

  const exportAll = async () => {
    if (!activeBot) return;
    const operationBotId = activeBot.id;
    setError('');
    try {
      const json = await window.openBot.exportMemories({ botId: operationBotId });
      // Do not download another bot's export or perform DOM work after this view is gone.
      if (!mountedRef.current || activeBotIdRef.current !== operationBotId) return;
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `open-bot-memories-${operationBotId}-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      if (mountedRef.current && activeBotIdRef.current === operationBotId) setNotice(t('memory.exported'));
    } catch (e) {
      if (mountedRef.current && activeBotIdRef.current === operationBotId) {
        setError(e instanceof Error ? e.message : t('memory.exportError'));
      }
    }
  };

  const scopeLabel = (entry: MemoryEntryView): string =>
    entry.botId === '' ? t('memory.shared') : (bots.find((b) => b.id === entry.botId)?.name ?? entry.botId);

  return (
    <div className="main memory-workspace">
      <div className="row memory-workspace-header" style={{ justifyContent: 'space-between' }}>
        <h2>{t('memory.title')}</h2>
        <button className="btn secondary" data-testid="memory-back" onClick={onBack}>
          {t('memory.back')}
        </button>
      </div>
      <p className="hint">{t('memory.intro')}</p>
      <p className="hint">{t('memory.localOnly')}</p>
      <div className="memory-workspace-tabs" data-testid="memory-tabs" role="tablist" aria-label={t('memory.title')} aria-orientation="horizontal">
        <button
          type="button"
          id="memory-tab-memories"
          className="memory-workspace-tab"
          data-testid="memory-tab-memories"
          data-memory-tab="memories"
          role="tab"
          aria-selected={tab === 'memories'}
          aria-controls="memory-tab-panel"
          tabIndex={tab === 'memories' ? 0 : -1}
          onClick={() => setTab('memories')}
          onKeyDown={(event) => handleTabKeyDown(event, 'memories')}
        >
          {t('memory.tabMemories')}
        </button>
        <button
          type="button"
          id="memory-tab-blocks"
          className="memory-workspace-tab"
          data-testid="memory-tab-blocks"
          data-memory-tab="blocks"
          role="tab"
          aria-selected={tab === 'blocks'}
          aria-controls="memory-tab-panel"
          tabIndex={tab === 'blocks' ? 0 : -1}
          onClick={() => setTab('blocks')}
          onKeyDown={(event) => handleTabKeyDown(event, 'blocks')}
        >
          {t('memory.tabBlocks')}
        </button>
        <button
          type="button"
          id="memory-tab-blocks-editor"
          className="memory-workspace-tab"
          data-testid="memory-tab-blocks-editor"
          data-memory-tab="blocks-editor"
          role="tab"
          aria-selected={tab === 'blocks-editor'}
          aria-controls="memory-tab-panel"
          tabIndex={tab === 'blocks-editor' ? 0 : -1}
          onClick={() => setTab('blocks-editor')}
          onKeyDown={(event) => handleTabKeyDown(event, 'blocks-editor')}
        >
          {t('memory.tabBlocksEditor')}
        </button>
        <button
          type="button"
          id="memory-tab-v2"
          className="memory-workspace-tab"
          data-testid="memory-tab-v2"
          data-memory-tab="v2"
          role="tab"
          aria-selected={tab === 'v2'}
          aria-controls="memory-tab-panel"
          tabIndex={tab === 'v2' ? 0 : -1}
          onClick={() => setTab('v2')}
          onKeyDown={(event) => handleTabKeyDown(event, 'v2')}
        >
          {t('memory.tabV2')}
        </button>
        <button
          type="button"
          id="memory-tab-graph"
          className="memory-workspace-tab"
          data-testid="memory-tab-graph"
          data-memory-tab="graph"
          role="tab"
          aria-selected={tab === 'graph'}
          aria-controls="memory-tab-panel"
          tabIndex={tab === 'graph' ? 0 : -1}
          onClick={() => setTab('graph')}
          onKeyDown={(event) => handleTabKeyDown(event, 'graph')}
        >
          {t('memory.tabGraph')}
        </button>
        <button
          type="button"
          id="memory-tab-verbatim"
          className="memory-workspace-tab"
          data-testid="memory-tab-verbatim"
          data-memory-tab="verbatim"
          role="tab"
          aria-selected={tab === 'verbatim'}
          aria-controls="memory-tab-panel"
          tabIndex={tab === 'verbatim' ? 0 : -1}
          onClick={() => setTab('verbatim')}
          onKeyDown={(event) => handleTabKeyDown(event, 'verbatim')}
        >
          {t('memory.tabVerbatim')}
        </button>
        <button
          type="button"
          id="memory-tab-notes"
          className="memory-workspace-tab"
          data-testid="memory-tab-notes"
          data-memory-tab="notes"
          role="tab"
          aria-selected={tab === 'notes'}
          aria-controls="memory-tab-panel"
          tabIndex={tab === 'notes' ? 0 : -1}
          onClick={() => setTab('notes')}
          onKeyDown={(event) => handleTabKeyDown(event, 'notes')}
        >
          {t('memory.tabNotes')}
        </button>
        <button
          type="button"
          id="memory-tab-v3"
          className="memory-workspace-tab"
          data-testid="memory-tab-v3"
          data-memory-tab="v3"
          role="tab"
          aria-selected={tab === 'v3'}
          aria-controls="memory-tab-panel"
          tabIndex={tab === 'v3' ? 0 : -1}
          onClick={() => setTab('v3')}
          onKeyDown={(event) => handleTabKeyDown(event, 'v3')}
        >
          {t('memory.tabV3')}
        </button>
        <button
          type="button"
          id="memory-tab-v5"
          className="memory-workspace-tab"
          data-testid="memory-tab-v5"
          data-memory-tab="v5"
          role="tab"
          aria-selected={tab === 'v5'}
          aria-controls="memory-tab-panel"
          tabIndex={tab === 'v5' ? 0 : -1}
          onClick={() => setTab('v5')}
          onKeyDown={(event) => handleTabKeyDown(event, 'v5')}
        >
          {t('memory.tabV5')}
        </button>
        <button
          type="button"
          id="memory-tab-timeline"
          className="memory-workspace-tab"
          data-testid="memory-tab-timeline"
          data-memory-tab="timeline"
          role="tab"
          aria-selected={tab === 'timeline'}
          aria-controls="memory-tab-panel"
          tabIndex={tab === 'timeline' ? 0 : -1}
          onClick={() => setTab('timeline')}
          onKeyDown={(event) => handleTabKeyDown(event, 'timeline')}
        >
          {t('memory.tabTimeline')}
        </button>
        <button
          type="button"
          id="memory-tab-letta"
          className="memory-workspace-tab"
          data-testid="memory-tab-letta"
          data-memory-tab="letta"
          role="tab"
          aria-selected={tab === 'letta'}
          aria-controls="memory-tab-panel"
          tabIndex={tab === 'letta' ? 0 : -1}
          onClick={() => setTab('letta')}
          onKeyDown={(event) => handleTabKeyDown(event, 'letta')}
        >
          {t('memory.tabLetta')}
        </button>
        <button
          type="button"
          id="memory-tab-v10"
          className="memory-workspace-tab"
          data-testid="memory-tab-v10"
          data-memory-tab="v10"
          role="tab"
          aria-selected={tab === 'v10'}
          aria-controls="memory-tab-panel"
          tabIndex={tab === 'v10' ? 0 : -1}
          onClick={() => setTab('v10')}
          onKeyDown={(event) => handleTabKeyDown(event, 'v10')}
        >
          {t('memory.tabV10')}
        </button>
        <button
          type="button"
          id="memory-tab-v11"
          className="memory-workspace-tab"
          data-testid="memory-tab-v11"
          data-memory-tab="v11"
          role="tab"
          aria-selected={tab === 'v11'}
          aria-controls="memory-tab-panel"
          tabIndex={tab === 'v11' ? 0 : -1}
          onClick={() => setTab('v11')}
          onKeyDown={(event) => handleTabKeyDown(event, 'v11')}
        >
          {t('memory.tabV11')}
        </button>
        <button
          type="button"
          id="memory-tab-v11-panel"
          className="memory-workspace-tab"
          data-testid="memory-tab-v11-panel"
          data-memory-tab="v11-panel"
          role="tab"
          aria-selected={tab === 'v11-panel'}
          aria-controls="memory-tab-panel"
          tabIndex={tab === 'v11-panel' ? 0 : -1}
          onClick={() => setTab('v11-panel')}
          onKeyDown={(event) => handleTabKeyDown(event, 'v11-panel')}
        >
          {t('memory.tabV11Panel')}
        </button>
      </div>
      <div
        id="memory-tab-panel"
        className="memory-workspace-panel"
        role="tabpanel"
        aria-labelledby={`memory-tab-${tab}`}
        tabIndex={0}
      >
      {tab === 'v11-panel' ? (
        <MemoryPanelV11 />
      ) : tab === 'v11' ? (
        <MemoryV11View bots={bots} botId={botId} onSelectBot={onSelectBot} />
      ) : tab === 'v10' ? (
        <MemoryV10View bots={bots} botId={botId} onSelectBot={onSelectBot} />
      ) : tab === 'letta' ? (
        <MemoryLettaView bots={bots} botId={botId} onSelectBot={onSelectBot} />
      ) : tab === 'timeline' ? (
        <MemoryTimelineView bots={bots} botId={botId} onSelectBot={onSelectBot} />
      ) : tab === 'verbatim' ? (
        <VerbatimMemoryView bots={bots} botId={botId} onSelectBot={onSelectBot} />
      ) : tab === 'v5' ? (
        <MemoryV5View bots={bots} botId={botId} onSelectBot={onSelectBot} />
      ) : tab === 'v3' ? (
        <MemoryV3View bots={bots} botId={botId} onSelectBot={onSelectBot} />
      ) : tab === 'v2' ? (
        <MemoryV2View bots={bots} botId={botId} onSelectBot={onSelectBot} />
      ) : tab === 'blocks' ? (
        <MemoryBlocksView bots={bots} botId={botId} onSelectBot={onSelectBot} />
      ) : tab === 'blocks-editor' ? (
        <MemoryBlocksEditor bots={bots} botId={botId} onSelectBot={onSelectBot} />
      ) : tab === 'graph' ? (
        <GraphView bots={bots} botId={botId} onSelectBot={onSelectBot} />
      ) : tab === 'notes' ? (
        <MemoryNotesView bots={bots} botId={botId} onSelectBot={onSelectBot} />
      ) : (
        <>
      {status && (
        <p className="hint" data-testid="memory-status">
          {t('memory.status', {
            total: status.total,
            embedded: status.embedded,
            ollama: status.ollamaAvailable ? t('memory.ollamaOn') : t('memory.ollamaOff'),
            model: status.embeddingModel,
          })}
        </p>
      )}
      <div className="memory-workspace-toolbar">
        <label>
          {t('memory.bot')}
          <select
            value={activeBot?.id ?? ''}
            data-testid="memory-bot-select"
            onChange={(e) => onSelectBot(e.target.value)}
          >
            {bots.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
        <label style={{ flex: 1 }}>
          {t('memory.search')}
          <input
            type="text"
            value={query}
            data-testid="memory-search"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') search();
            }}
            placeholder={t('memory.searchPlaceholder')}
          />
        </label>
        <button className="btn secondary" data-testid="memory-search-btn" onClick={search}>
          {t('memory.searchButton')}
        </button>
        <button className="btn secondary" data-testid="memory-export" onClick={() => void exportAll()} disabled={!activeBot}>
          {t('memory.export')}
        </button>
      </div>
      {loading && <p className="hint" role="status" aria-live="polite" data-testid="memory-loading">{t('memory.loading')}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="hint" role="status" aria-live="polite" data-testid="memory-notice">{notice}</p>}
      {!loading && !activeBot && <p className="hint">{t('memory.noBot')}</p>}
      {!loading && activeBot && entries.length === 0 && (
        <p className="hint" data-testid="memory-empty">{t('memory.empty')}</p>
      )}
      {!loading && entries.length > 0 && (
        <ul className="memory-workspace-list" data-testid="memory-list">
          {entries.map((entry) => {
            const mutationKey = activeBot ? memoryMutationKey(activeBot.id, entry.id) : '';
            const mutationPending = mutationKey !== '' && pendingMemoryMutationKeys.has(mutationKey);
            return (
            <li
              key={entry.id}
              className="card memory-entry-card"
              data-testid={`memory-row-${entry.id}`}
              aria-busy={mutationPending || undefined}
            >
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <strong>{entry.key}</strong>
                <span className="hint">{scopeLabel(entry)}</span>
              </div>
              {editingId === entry.id ? (
                <>
                  <textarea
                    autoFocus
                    aria-label={`${t('memory.edit')}: ${entry.key}`}
                    value={editValue}
                    data-testid={`memory-edit-value-${entry.id}`}
                    disabled={mutationPending}
                    onChange={(e) => setEditValue(e.target.value)}
                    rows={3}
                  />
                  <label>
                    {t('memory.tags')}
                    <input
                      type="text"
                      value={editTags}
                      data-testid={`memory-edit-tags-${entry.id}`}
                      disabled={mutationPending}
                      onChange={(e) => setEditTags(e.target.value)}
                      placeholder={t('memory.tagsPlaceholder')}
                    />
                  </label>
                  <div className="row">
                    <button className="btn" data-testid={`memory-save-${entry.id}`} onClick={() => void saveEdit(entry)} disabled={mutationPending} aria-busy={mutationPending || undefined}>
                      {t('memory.save')}
                    </button>
                    <button className="btn secondary" onClick={() => setEditingId('')} disabled={mutationPending}>
                      {t('memory.cancel')}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p>{entry.value}</p>
                  <p className="hint">
                    {entry.tags.length > 0 ? `${t('memory.tags')}: ${entry.tags.join(', ')} · ` : ''}
                    {t('memory.confidence')}: {entry.confidence.toFixed(2)}
                  </p>
                  <div className="row">
                    <button className="btn secondary" data-testid={`memory-edit-${entry.id}`} onClick={() => startEdit(entry)} disabled={mutationPending}>
                      {t('memory.edit')}
                    </button>
                    {confirmDeleteId === entry.id ? (
                      <>
                        <button className="btn" data-testid={`memory-delete-confirm-${entry.id}`} onClick={() => void remove(entry)} disabled={mutationPending} aria-busy={mutationPending || undefined}>
                          {t('memory.deleteConfirm')}
                        </button>
                        <button className="btn secondary" onClick={() => setConfirmDeleteId('')} disabled={mutationPending}>
                          {t('memory.cancel')}
                        </button>
                      </>
                    ) : (
                      <button
                        className="btn secondary"
                        data-testid={`memory-delete-${entry.id}`}
                        onClick={() => setConfirmDeleteId(entry.id)}
                        disabled={mutationPending}
                      >
                        {t('memory.delete')}
                      </button>
                    )}
                  </div>
                </>
              )}
            </li>
            );
          })}
        </ul>
      )}
        </>
      )}
      </div>
    </div>
  );
}
