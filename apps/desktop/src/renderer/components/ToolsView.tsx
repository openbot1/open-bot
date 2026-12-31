/**
 * v0.59 (UI-3): a dedicated "Tools" screen per bot — answers "what
 * tools does this bot have, which are on, which cost many tokens".
 *
 * Tools used to leak only in scattered places (tool-call cards in
 * chat show only tools already called, the MCP marketplace lists
 * servers only, Connected apps are buried inside Settings). This
 * screen reuses the registry/filter/cap data already available via
 * IPC `tools:list` (coordinator RPC `listBotTools`) and toggles via
 * IPC `tools:toggle` (the policy's denyTools — no parallel mechanism).
 *
 * Search + group filtering follow the same rules as `filterToolList`
 * (packages/core/src/agent/toolFilter.ts — the renderer is
 * self-contained so it does not import core; the logic is mirrored
 * compactly here, see `matchesQuery`).
 */
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type {
  BotSkillInfoView,
  BotToolInfoView,
  ListBotSkillsResultView,
  ListBotToolsResultView,
} from '../types';
import { useT } from '../i18n/useT';
import { redactAgentWorkflowError } from './agentWorkflowErrorRedaction';
import './ToolsView.css';

/** Essential communication tools — disabling one leaves the agent unable to ask the user back (see ESSENTIAL_TOOLS in toolFilter.ts). */
const TOOL_PAGE_SIZE = 40;
const SKILL_PAGE_SIZE = 24;

const ESSENTIAL_TOOLS = new Set([
  'ask_user',
  'send_message_to_user',
  'send_progress_update',
  'send_final_summary',
]);

function matchesQuery(tool: BotToolInfoView, query: string): boolean {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = `${tool.name} ${tool.description} ${tool.group}`.toLowerCase();
  return words.every((w) => haystack.includes(w));
}


interface InventoryPaginationProps {
  page: number;
  pageCount: number;
  ariaLabel: string;
  previousLabel: string;
  nextLabel: string;
  pageLabel: string;
  testId: string;
  announcePage?: boolean;
  announcementDetails?: string;
  onPrevious: () => void;
  onNext: () => void;
}

function InventoryPagination({
  page,
  pageCount,
  ariaLabel,
  previousLabel,
  nextLabel,
  pageLabel,
  testId,
  announcePage = false,
  announcementDetails,
  onPrevious,
  onNext,
}: InventoryPaginationProps) {
  if (pageCount <= 1) return null;
  return (
    <nav className="tools-pagination" aria-label={ariaLabel} data-testid={testId} data-page={page} data-page-count={pageCount}>
      <button className="btn secondary" type="button" data-testid={`${testId}-previous`} aria-disabled={page <= 1} onClick={() => { if (page > 1) onPrevious(); }}>
        {previousLabel}
      </button>
      <span className="tools-page-indicator" role={announcePage ? "status" : undefined} aria-live={announcePage ? "polite" : undefined}>{pageLabel}{announcePage && announcementDetails ? <span className="tools-visually-hidden">. {announcementDetails}</span> : null}</span>
      <button className="btn secondary" type="button" data-testid={`${testId}-next`} aria-disabled={page >= pageCount} onClick={() => { if (page < pageCount) onNext(); }}>
        {nextLabel}
      </button>
    </nav>
  );
}

interface Props {
  botId: string | null;
  botName?: string | null;
  onBack: () => void;
}

export default function ToolsView({ botId, botName, onBack }: Props) {
  const t = useT();
  const [data, setData] = useState<ListBotToolsResultView | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState<string>('all');
  const [enabledOnly, setEnabledOnly] = useState(false);
  const [busyTool, setBusyTool] = useState<string | null>(null);
  // v0.64 (skills per-bot): per-bot skill list, loaded next to the
  // tools (same screen, separate IPC so a skills failure never hides
  // the tools list, and vice versa).
  const [skillsData, setSkillsData] = useState<ListBotSkillsResultView | null>(null);
  const [skillsError, setSkillsError] = useState('');
  const [busySkill, setBusySkill] = useState<string | null>(null);
  const [toolPage, setToolPage] = useState(0);
  const [skillPage, setSkillPage] = useState(0);
  // Separate bot ownership from read freshness: retrying a load must not
  // invalidate an in-flight mutation for the same bot, while a bot switch
  // invalidates both reads and mutations before the next paint.
  const botGeneration = useRef(0);
  const loadGeneration = useRef(0);
  const selectedBotIdRef = useRef<string | null>(botId);
  const mountedRef = useRef(false);
  // Keep a mutation lock across bot switches. The renderer may change away
  // and back while the original IPC call is still pending.
  const busyToolLockRef = useRef(false);
  const busySkillLockRef = useRef(false);

  const load = async (id: string, botIdGeneration: number, requestId: number) => {
    const isCurrent = () =>
      botGeneration.current === botIdGeneration && loadGeneration.current === requestId;
    if (!isCurrent()) return;
    setLoading(true);
    setError('');
    setSkillsError('');
    try {
      const tools = await window.openBot.listBotTools(id);
      if (!isCurrent()) return;
      setData(tools);
    } catch (e) {
      if (isCurrent()) setError(redactAgentWorkflowError(e, t('tools.loadError')));
    } finally {
      if (isCurrent()) setLoading(false);
    }
    if (!isCurrent()) return;
    try {
      const loadedSkills = await window.openBot.listBotSkills(id);
      if (!isCurrent()) return;
      setSkillsData(loadedSkills);
    } catch (e) {
      if (isCurrent()) {
        setSkillsData(null);
        setSkillsError(redactAgentWorkflowError(e, t('tools.skillsLoadError')));
      }
    }
  };

  const reload = (id: string) => {
    const botIdGeneration = botGeneration.current;
    const requestId = ++loadGeneration.current;
    setData(null);
    setSkillsData(null);
    setLoading(true);
    setError('');
    setSkillsError('');
    void load(id, botIdGeneration, requestId);
  };

  const refreshSelectedBot = async (targetBotId: string): Promise<boolean> => {
    if (!mountedRef.current || selectedBotIdRef.current !== targetBotId) return false;
    const currentBotGeneration = botGeneration.current;
    const requestId = ++loadGeneration.current;
    await load(targetBotId, currentBotGeneration, requestId);
    return mountedRef.current && selectedBotIdRef.current === targetBotId;
  };

  useLayoutEffect(() => {
    // Invalidate the old bot before paint, so rows from it are never briefly
    // presented under the newly selected bot's heading. Mutation locks remain
    // held until their IPC operations settle, even across a bot switch.
    const botIdGeneration = ++botGeneration.current;
    const requestId = ++loadGeneration.current;
    mountedRef.current = true;
    selectedBotIdRef.current = botId;
    setData(null);
    setSkillsData(null);
    setError('');
    setSkillsError('');
    setLoading(Boolean(botId));
    if (botId) {
      setGroup('all');
      setQuery('');
      setEnabledOnly(false);
      setToolPage(0);
      setSkillPage(0);
      void load(botId, botIdGeneration, requestId);
    } else {
      setLoading(false);
    }
    return () => {
      if (selectedBotIdRef.current === botId) selectedBotIdRef.current = null;
      mountedRef.current = false;
      botGeneration.current += 1;
      loadGeneration.current += 1;
    };
    // Reload whenever the selected bot changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [botId]);

  /** Groups present in the list (first-appearance order) + tool count per group. */
  const groups = useMemo(() => {
    const out: Array<{ name: string; count: number }> = [];
    const byName = new Map<string, { name: string; count: number }>();
    for (const tool of data?.tools ?? []) {
      let entry = byName.get(tool.group);
      if (!entry) {
        entry = { name: tool.group, count: 0 };
        byName.set(tool.group, entry);
        out.push(entry);
      }
      entry.count += 1;
    }
    return out;
  }, [data]);

  const filtered = useMemo(() => {
    return (data?.tools ?? []).filter((tool) => {
      if (group !== 'all' && tool.group !== group) return false;
      if (enabledOnly && !tool.enabled) return false;
      return matchesQuery(tool, query);
    });
  }, [data, group, enabledOnly, query]);

  const toolPageCount = Math.max(1, Math.ceil(filtered.length / TOOL_PAGE_SIZE));
  const safeToolPage = Math.min(toolPage, toolPageCount - 1);
  const visibleTools = filtered.slice(safeToolPage * TOOL_PAGE_SIZE, (safeToolPage + 1) * TOOL_PAGE_SIZE);
  const skills = skillsData?.skills ?? [];
  const skillPageCount = Math.max(1, Math.ceil(skills.length / SKILL_PAGE_SIZE));
  const safeSkillPage = Math.min(skillPage, skillPageCount - 1);
  const visibleSkills = skills.slice(safeSkillPage * SKILL_PAGE_SIZE, (safeSkillPage + 1) * SKILL_PAGE_SIZE);

  const toggle = async (tool: BotToolInfoView) => {
    const targetBotId = botId;
    if (!targetBotId || busyToolLockRef.current) return;
    busyToolLockRef.current = true;
    // Invalidate reads that began before the mutation. The final refresh below
    // is deliberately bound to the currently selected bot, not the generation
    // captured here: the user may switch away and back while IPC is pending.
    loadGeneration.current += 1;
    setBusyTool(tool.name);
    setError('');
    const nextEnabled = !tool.enabled;
    setData((prev) =>
      prev
        ? {
            ...prev,
            tools: prev.tools.map((x) =>
              x.name === tool.name ? { ...x, enabled: nextEnabled } : x,
            ),
            enabledTools: prev.enabledTools + (nextEnabled ? 1 : -1),
            enabledTokens: prev.enabledTokens + (nextEnabled ? tool.tokenEstimate : -tool.tokenEstimate),
          }
        : prev,
    );
    try {
      await window.openBot.setBotToolEnabled(targetBotId, tool.name, nextEnabled);
      await refreshSelectedBot(targetBotId);
    } catch (e) {
      if (mountedRef.current && selectedBotIdRef.current === targetBotId) {
        // The commit failed. Clear the optimistic snapshot and reload the
        // authoritative state for the still-selected bot before showing error.
        setData(null);
        await refreshSelectedBot(targetBotId);
        if (mountedRef.current && selectedBotIdRef.current === targetBotId) {
          setError(redactAgentWorkflowError(e, t('tools.toggleError')));
        }
      }
    } finally {
      busyToolLockRef.current = false;
      if (mountedRef.current) setBusyTool(null);
    }
  };

  const sourceLabel = (source: BotToolInfoView['source']) =>
    source === 'composio'
      ? t('tools.sourceComposio')
      : source === 'plugin'
        ? t('tools.sourcePlugin')
        : t('tools.sourceCore');

  // v0.64 (skills per-bot): same optimistic toggle as tools — flip
  // the row immediately, roll back from the previous data on error.
  // A globally disabled skill has its checkbox locked (see the row
  // below); this handler never runs for it.
  const toggleSkill = async (skill: BotSkillInfoView) => {
    const targetBotId = botId;
    if (!targetBotId || busySkillLockRef.current) return;
    busySkillLockRef.current = true;
    loadGeneration.current += 1;
    setBusySkill(skill.name);
    setSkillsError('');
    const nextEnabled = !skill.enabled;
    setSkillsData((prev) =>
      prev
        ? {
            ...prev,
            skills: prev.skills.map((x) =>
              x.name === skill.name ? { ...x, enabled: nextEnabled } : x,
            ),
            enabledSkills: prev.enabledSkills + (nextEnabled ? 1 : -1),
          }
        : prev,
    );
    try {
      await window.openBot.setBotSkillEnabled(targetBotId, skill.name, nextEnabled);
      await refreshSelectedBot(targetBotId);
    } catch (e) {
      if (mountedRef.current && selectedBotIdRef.current === targetBotId) {
        setSkillsData(null);
        await refreshSelectedBot(targetBotId);
        if (mountedRef.current && selectedBotIdRef.current === targetBotId) {
          setSkillsError(redactAgentWorkflowError(e, t('tools.skillsToggleError')));
        }
      }
    } finally {
      busySkillLockRef.current = false;
      if (mountedRef.current) setBusySkill(null);
    }
  };

  return (
    <div data-testid="tools-view" className="tools-view">
      <button className="btn secondary" onClick={onBack}>
        {t('tools.back')}
      </button>
      <h2 className="tools-view-title">
        {botName ? t('tools.title', { bot: botName }) : 'Tools'}
      </h2>
      {!botId && <p className="empty">{t('tools.noBot')}</p>}
      {botId && loading && <p role="status" aria-live="polite">{t('tools.loading')}</p>}
      {botId && !loading && data && (
        <>
          <p className="tools-inventory-summary">
            {t('tools.summary', {
              enabled: data.enabledTools,
              total: data.totalTools,
              enabledTokens: data.enabledTokens,
              totalTokens: data.totalTokens,
            })}
          </p>
          <div className="tools-toolbar">
            <input
              data-testid="tools-search"
              type="search"
              value={query}
              placeholder={t('tools.searchPlaceholder')}
              aria-label={t('tools.searchPlaceholder')}
              onChange={(event) => { setQuery(event.target.value); setToolPage(0); }}
            />
            <select
              data-testid="tools-group-filter"
              value={group}
              onChange={(e) => { setGroup(e.target.value); setToolPage(0); }}
              aria-label={t('tools.allGroups')}
            >
              <option value="all">
                {t('tools.allGroups')} ({data.totalTools})
              </option>
              {groups.map((g) => (
                <option key={g.name} value={g.name}>
                  {g.name} ({g.count})
                </option>
              ))}
            </select>
            <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <input
                type="checkbox"
                checked={enabledOnly}
                onChange={(e) => { setEnabledOnly(e.target.checked); setToolPage(0); }}
              />
              {t('tools.enabledOnly')}
            </label>
          </div>
          <p
            className="tools-showing-count"
            data-testid="tools-showing-count"
            data-visible-count={visibleTools.length}
            data-matching-count={filtered.length}
          >
            {t('tools.showing', { shown: visibleTools.length, total: filtered.length })}
          </p>
          <InventoryPagination
            page={safeToolPage + 1}
            pageCount={toolPageCount}
            ariaLabel={t('tools.pagination')}
            previousLabel={t('tools.previousPage')}
            nextLabel={t('tools.nextPage')}
            pageLabel={t('tools.page', { page: safeToolPage + 1, pages: toolPageCount })}
            testId="tools-pagination-top"
            announcePage
            announcementDetails={t('tools.showing', { shown: visibleTools.length, total: filtered.length })}
            onPrevious={() => setToolPage(Math.max(0, safeToolPage - 1))}
            onNext={() => setToolPage(Math.min(toolPageCount - 1, safeToolPage + 1))}
          />
          {filtered.length === 0 && <p className="empty">{t('tools.noMatch')}</p>}
          {visibleTools.map((tool) => {
            const params = Object.entries(tool.parameters.properties);
            return (
              <div
                key={tool.name}
                data-testid={`tool-row-${tool.name}`}
                className="tools-inventory-row"
                data-enabled={tool.enabled ? 'true' : 'false'}
              >
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <code style={{ fontWeight: 600 }}>{tool.name}</code>
                  <span className="badge">{tool.group}</span>
                  <span className="badge">{sourceLabel(tool.source)}</span>
                  {tool.readOnly && <span className="badge">{t('tools.readOnly')}</span>}
                  {tool.cappedByApp && <span className="badge">⚠️ {t('tools.capped')}</span>}
                  {tool.needsApproval && <span className="badge">{t('tools.needsApproval')}</span>}
                  <span style={{ marginLeft: 'auto', color: 'var(--text-dim)', fontSize: 13 }}>
                    {t('tools.tokens', { tokens: tool.tokenEstimate })}
                  </span>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <input
                      data-testid={`tool-toggle-${tool.name}`}
                      type="checkbox"
                      aria-label={tool.name}
                      checked={tool.enabled}
                      disabled={busyTool !== null}
                      onChange={() => void toggle(tool)}
                    />
                    {tool.enabled ? t('tools.enabled') : t('tools.disabled')}
                  </label>
                </div>
                {tool.description && (
                  <p style={{ margin: '6px 0 0', color: 'var(--text-dim)' }}>{tool.description}</p>
                )}
                {ESSENTIAL_TOOLS.has(tool.name) && (
                  <p style={{ margin: '6px 0 0', fontSize: 13 }}>ℹ️ {t('tools.essentialNote')}</p>
                )}
                <details style={{ marginTop: 6 }}>
                  <summary style={{ cursor: 'pointer', fontSize: 13 }}>
                    {t('tools.schema')}
                    {params.length > 0 ? ` (${params.length})` : ''}
                  </summary>
                  {params.length === 0 ? (
                    <p style={{ fontSize: 13, color: 'var(--text-dim)' }}>{t('tools.noParams')}</p>
                  ) : (
                    <ul style={{ fontSize: 13, margin: '4px 0 0', paddingLeft: 18 }}>
                      {params.map(([name, type]) => (
                        <li key={name}>
                          <code>{name}</code>: {type}
                          {tool.parameters.required.includes(name)
                            ? ` (${t('tools.required')})`
                            : ''}
                        </li>
                      ))}
                    </ul>
                  )}
                </details>
              </div>
            );
          })}
          <InventoryPagination
            page={safeToolPage + 1}
            pageCount={toolPageCount}
            ariaLabel={t('tools.pagination')}
            previousLabel={t('tools.previousPage')}
            nextLabel={t('tools.nextPage')}
            pageLabel={t('tools.page', { page: safeToolPage + 1, pages: toolPageCount })}
            testId="tools-pagination-bottom"
            onPrevious={() => setToolPage(Math.max(0, safeToolPage - 1))}
            onNext={() => setToolPage(Math.min(toolPageCount - 1, safeToolPage + 1))}
          />
        </>
      )}
      {error && (
        <>
          <p className="error" role="alert" aria-live="assertive" aria-atomic="true">{error}</p>
          {/* v0.71 (audit): the tools load had a loading line and an
              error but no retry — switching bots was the only reload. */}
          <button className="btn secondary" data-testid="tools-retry" onClick={() => botId && reload(botId)}>
            {t('tools.retry')}
          </button>
        </>
      )}
      {botId && !loading && skillsData && (
        <>
          <h3>{t('tools.skillsTitle')}</h3>
          <p style={{ color: 'var(--text-dim)' }}>
            {t('tools.skillsSummary', {
              enabled: skillsData.enabledSkills,
              total: skillsData.totalSkills,
            })}
          </p>
          {skillsData.skills.length === 0 && (
            <p className="empty">{t('tools.skillsEmpty')}</p>
          )}
          {visibleSkills.map((skill) => (
            <div
              key={skill.name}
              data-testid={`skill-row-${skill.name}`}
              className="tools-inventory-row"
              data-enabled={skill.enabled ? 'true' : 'false'}
            >
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <code style={{ fontWeight: 600 }}>{skill.name}</code>
                {skill.context === 'fork' && <span className="badge">{t('tools.skillFork')}</span>}
                {!skill.globallyEnabled && (
                  <span className="badge">{t('tools.skillDisabledGlobally')}</span>
                )}
                <label style={{ display: 'flex', alignItems: 'center', gap: 4, marginLeft: 'auto' }}>
                  <input
                    data-testid={`skill-toggle-${skill.name}`}
                    type="checkbox"
                    aria-label={skill.name}
                    checked={skill.enabled}
                    disabled={busySkill !== null || !skill.globallyEnabled}
                    onChange={() => void toggleSkill(skill)}
                  />
                  {skill.enabled ? t('tools.enabled') : t('tools.disabled')}
                </label>
              </div>
              {skill.description && (
                <p style={{ margin: '6px 0 0', color: 'var(--text-dim)' }}>{skill.description}</p>
              )}
            </div>
          ))}
          <InventoryPagination
            page={safeSkillPage + 1}
            pageCount={skillPageCount}
            ariaLabel={t('tools.skillsPagination')}
            previousLabel={t('tools.previousPage')}
            nextLabel={t('tools.nextPage')}
            pageLabel={t('tools.page', { page: safeSkillPage + 1, pages: skillPageCount })}
            testId="skills-pagination"
            announcePage
            onPrevious={() => setSkillPage(Math.max(0, safeSkillPage - 1))}
            onNext={() => setSkillPage(Math.min(skillPageCount - 1, safeSkillPage + 1))}
          />
        </>
      )}
      {skillsError && (
        <>
          <p className="error" role="alert" aria-live="assertive" aria-atomic="true">{skillsError}</p>
          {/* v0.71 (audit): same retry as the tools load above — one
              load() reloads both lists. */}
          <button className="btn secondary" data-testid="tools-skills-retry" onClick={() => botId && reload(botId)}>
            {t('tools.retry')}
          </button>
        </>
      )}
    </div>
  );
}
