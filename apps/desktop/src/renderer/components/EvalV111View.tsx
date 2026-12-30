import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useT } from '../i18n/useT';
import { validateProfileCatalog, validateTaskCatalog, type CatalogProfile, type CatalogTask } from './evalV111CatalogValidation';
import './EvalV111View.css';

/**
 * Harbor eval + training-data UI (v1.11, Team T2).
 *
 * Shows the built-in Harbor sample tasks and the Agent Profiles
 * that ship with open-bot, plus how to run them. The panel itself
 * runs nothing: bots run evals with the `eval_v111_run_task` /
 * `eval_v111_run_suite` tools (sandboxed, rollouts written to
 * `eval-harbor/rollouts.jsonl`), and results are read back with
 * the `eval_v111_report` tool.
 *
 * Data source: the panel first tries the `evalV111:*` IPC channels
 * (when the main process wires them); until then it falls back to
 * the static catalog below, which mirrors the built-in tasks in
 * `packages/core/src/eval/harborLibrary.ts` and the built-in
 * profiles in `packages/core/src/eval/profiles.ts`. The fallback
 * is labelled honestly (see `evalV111.noIpc`) — the panel never
 * pretends a run happened when none did.
 */

/** Static catalog mirroring the core built-ins (fallback when no IPC). */
const FALLBACK_TASKS: CatalogTask[] = [
  {
    id: 'hello-file',
    name: 'Hello file',
    kind: 'general',
    description: 'Create greeting.txt with the exact greeting.',
    tests: [
      { name: 'file-exists', weight: 1 },
      { name: 'exact-content', weight: 2 },
    ],
    timeoutMs: 60_000,
  },
  {
    id: 'sum-csv',
    name: 'Sum CSV',
    kind: 'coding',
    description: 'Sum the numbers in data/numbers.csv into result.txt.',
    tests: [
      { name: 'result-exists', weight: 1 },
      { name: 'correct-sum', weight: 2 },
      { name: 'plain-number', weight: 1 },
    ],
    timeoutMs: 120_000,
  },
  {
    id: 'fix-add',
    name: 'Fix add()',
    kind: 'coding',
    description: 'Fix add() in calc.py so it returns a + b.',
    tests: [
      { name: 'add-positive', weight: 2 },
      { name: 'add-negative', weight: 1 },
      { name: 'add-zero', weight: 1 },
    ],
    timeoutMs: 120_000,
  },
  {
    id: 'markdown-table',
    name: 'Markdown table',
    kind: 'writing',
    description: 'Create report.md with a table of 3 items and the total.',
    tests: [
      { name: 'report-exists', weight: 1 },
      { name: 'has-table', weight: 2 },
      { name: 'correct-total', weight: 1 },
    ],
    timeoutMs: 60_000,
  },
];

const FALLBACK_PROFILES: CatalogProfile[] = [
  { id: 'coding', label: 'Coding', kind: 'coding', description: 'Write and fix code, verify with tests.', provider: 'ollama', model: '', tools: ['read_file', 'write_file', 'list_files', 'shell_exec', 'git_status', 'git_diff'], turnBudget: 30, enabled: true },
  { id: 'research', label: 'Research', kind: 'research', description: 'Research and synthesize sources with citations.', provider: 'ollama', model: '', tools: ['web_search', 'web_fetch', 'read_file', 'write_file', 'list_files'], turnBudget: 25, enabled: true },
  { id: 'writing', label: 'Writing', kind: 'writing', description: 'Write clear docs, reports and content.', provider: 'ollama', model: '', tools: ['read_file', 'write_file', 'list_files'], turnBudget: 20, enabled: true },
  { id: 'review', label: 'Review', kind: 'review', description: 'Review code and docs, point out issues and fixes.', provider: 'ollama', model: '', tools: ['read_file', 'list_files', 'git_status', 'git_diff', 'shell_exec'], turnBudget: 20, enabled: true },
  { id: 'general', label: 'General', kind: 'general', description: 'General-purpose tasks of no specific kind.', provider: 'ollama', model: '', tools: [], turnBudget: 20, enabled: true },
  { id: 'data', label: 'Data', kind: 'data', description: 'Compute and process data, write results to a new file.', provider: 'ollama', model: '', tools: ['read_file', 'write_file', 'list_files', 'shell_exec'], turnBudget: 25, enabled: true },
];

async function callOpenBot<T>(channel: string, camel: string, ...args: unknown[]): Promise<T | null> {
  const api = (window.openBot ?? {}) as unknown as Record<string, unknown>;
  const fn = api[channel] ?? api[camel];
  if (typeof fn !== 'function') return null;
  return (fn as (...a: unknown[]) => Promise<T>).apply(window.openBot, args);
}

function formatTimeout(ms: number): string {
  return `${Math.round(ms / 1000)}s`;
}

function moveCatalogRadioSelection<T extends {id: string}>(
  event: ReactKeyboardEvent<HTMLButtonElement>,
  items: readonly T[],
  selectedId: string,
  select: (id: string) => void,
): void {
  if (items.length === 0) return;
  const currentIndex = items.findIndex((item) => item.id === selectedId);
  if (currentIndex < 0) return;
  let nextIndex = currentIndex;
  switch (event.key) {
    case 'ArrowRight':
    case 'ArrowDown':
      nextIndex = (currentIndex + 1) % items.length;
      break;
    case 'ArrowLeft':
    case 'ArrowUp':
      nextIndex = (currentIndex - 1 + items.length) % items.length;
      break;
    case 'Home':
      nextIndex = 0;
      break;
    case 'End':
      nextIndex = items.length - 1;
      break;
    default:
      return;
  }
  event.preventDefault();
  select(items[nextIndex]!.id);
  const radios = event.currentTarget.closest('[role="radiogroup"]')
    ?.querySelectorAll<HTMLButtonElement>('[role="radio"]');
  radios?.[nextIndex]?.focus();
}

interface Props {
  onBack: () => void;
}

export default function EvalV111View({ onBack }: Props) {
  const t = useT();
  const [tasks, setTasks] = useState<CatalogTask[]>(FALLBACK_TASKS);
  const [profiles, setProfiles] = useState<CatalogProfile[]>(FALLBACK_PROFILES);
  const [selectedTaskId, setSelectedTaskId] = useState(FALLBACK_TASKS[0].id);
  const [selectedProfileId, setSelectedProfileId] = useState(FALLBACK_PROFILES[0].id);
  const [catalogSource, setCatalogSource] = useState<'loading' | 'live' | 'partial' | 'fallback'>('loading');
  const mountedRef = useRef(false);
  const requestGeneration = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++requestGeneration.current;
    const isCurrent = () => mountedRef.current && requestGeneration.current === requestId;
    const [taskResult, profileResult] = await Promise.allSettled([
      callOpenBot<unknown>('evalV111:listTasks', 'listEvalV111Tasks'),
      callOpenBot<unknown>('evalV111:listProfiles', 'listEvalV111Profiles'),
    ]);
    if (!isCurrent()) return;
    const taskList =
      taskResult.status === 'fulfilled' && validateTaskCatalog(taskResult.value)
        ? taskResult.value
        : null;
    const profileList =
      profileResult.status === 'fulfilled' && validateProfileCatalog(profileResult.value)
        ? profileResult.value
        : null;
    const nextTasks = taskList ?? FALLBACK_TASKS;
    const nextProfiles = profileList ?? FALLBACK_PROFILES;

    setTasks(nextTasks);
    setProfiles(nextProfiles);
    setCatalogSource(
      taskList !== null && profileList !== null
        ? 'live'
        : taskList !== null || profileList !== null
          ? 'partial'
          : 'fallback',
    );
    setSelectedTaskId((current) =>
      nextTasks.some((task) => task.id === current) ? current : (nextTasks[0]?.id ?? ''),
    );
    setSelectedProfileId((current) =>
      nextProfiles.some((profile) => profile.id === current)
        ? current
        : (nextProfiles[0]?.id ?? ''),
    );
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void load();
    return () => {
      mountedRef.current = false;
      requestGeneration.current += 1;
    };
  }, [load]);

  const selectedTask = tasks.find((task) => task.id === selectedTaskId) ?? tasks[0];
  const selectedProfile = profiles.find((profile) => profile.id === selectedProfileId) ?? profiles[0];
  const kindLabels: Record<string, string> = {
    coding: t('evalV111.kind.coding'),
    data: t('evalV111.kind.data'),
    general: t('evalV111.kind.general'),
    research: t('evalV111.kind.research'),
    review: t('evalV111.kind.review'),
    writing: t('evalV111.kind.writing'),
  };
  const formatKindLabel = (kind: string) => kindLabels[kind] ?? t('evalV111.kindOther');

  return (
    <main className="view eval-v111-view" aria-labelledby="eval-v111-title" aria-busy={catalogSource === 'loading'}>
      <header className="eval-v111-hero">
        <button type="button" className="btn-ghost eval-v111-back" onClick={onBack}>
          {t('evalV111.back')}
        </button>
        <div className="eval-v111-hero-copy">
          <p className="eval-v111-eyebrow">Harbor · v1.11</p>
          <h2 id="eval-v111-title">{t('evalV111.title')}</h2>
          <p className="eval-v111-intro">{t('evalV111.intro')}</p>
        </div>
      </header>

      <div className="eval-v111-context">
        {catalogSource === 'fallback' ? (
          <p className="eval-v111-source-note" role="status" data-testid="eval-v111-source-status">
            {t('evalV111.noIpc')}
          </p>
        ) : catalogSource === 'partial' ? (
          <p className="eval-v111-source-note" role="status" data-testid="eval-v111-source-status">
            {t('evalV111.partialIpc')}
          </p>
        ) : null}
        <p className="eval-v111-sandbox-note">{t('evalV111.sandboxNote')}</p>
      </div>

      {catalogSource === 'loading' ? (
        <p className="eval-v111-loading" role="status" aria-live="polite" data-testid="eval-v111-loading">
          {t('evalV111.loading')}
        </p>
      ) : (
        <>
      <div className="eval-v111-grid">
        <section className="eval-v111-panel" aria-labelledby="eval-v111-tasks-title">
          <div className="eval-v111-section-head">
            <div>
              <p className="eval-v111-eyebrow">{t('evalV111.taskKind')}</p>
              <h3 id="eval-v111-tasks-title">{t('evalV111.tasks')}</h3>
            </div>
            <span className="eval-v111-count">{t('evalV111.taskCount', { count: tasks.length })}</span>
          </div>

          <div className="eval-v111-browser">
            <div className="eval-v111-picker" role="radiogroup" aria-label={t('evalV111.tasks')}>
              {tasks.length === 0 ? (
                <p className="eval-v111-empty">{t('evalV111.noTasks')}</p>
              ) : (
                tasks.map((task) => (
                  <button
                    key={task.id}
                    type="button"
                    className={task.id === selectedTaskId ? 'eval-v111-item selected' : 'eval-v111-item'}
                    role="radio"
                    aria-checked={task.id === selectedTaskId}
                    tabIndex={task.id === selectedTaskId ? 0 : -1}
                    data-testid="eval-v111-task"
                    onClick={() => setSelectedTaskId(task.id)}
                    onKeyDown={(event) => moveCatalogRadioSelection(event, tasks, selectedTaskId, setSelectedTaskId)}
                  >
                    <span className="eval-v111-item-copy">
                      <strong>{task.name}</strong>
                      <span>{task.description}</span>
                    </span>
                    <span className="eval-v111-item-meta">{formatKindLabel(task.kind)}</span>
                  </button>
                ))
              )}
            </div>
            <p className="eval-v111-sr-only" role="status" aria-live="polite" aria-atomic="true" data-testid="eval-v111-task-announcement">
              {selectedTask
                ? t('evalV111.selectedTask', { name: selectedTask.name })
                : t('evalV111.noTasks')}
            </p>

            {selectedTask ? (
              <article className="eval-v111-detail" aria-labelledby="eval-v111-task-detail-title">
                <div className="eval-v111-detail-head">
                  <div>
                    <p className="eval-v111-eyebrow">{t('evalV111.taskTests')}</p>
                    <h4 id="eval-v111-task-detail-title">{selectedTask.name}</h4>
                  </div>
                  <span className="eval-v111-timeout">
                    {t('evalV111.taskTimeout')} · {formatTimeout(selectedTask.timeoutMs)}
                  </span>
                </div>
                <p className="eval-v111-description">{selectedTask.description}</p>
                <ul className="eval-v111-test-list" aria-label={t('evalV111.taskTests')}>
                  {selectedTask.tests.map((check) => (
                    <li key={check.name}>
                      <span>{check.name}</span>
                      <span className="eval-v111-weight">{check.weight}</span>
                    </li>
                  ))}
                </ul>
              </article>
            ) : (
              <div className="eval-v111-detail eval-v111-detail-empty">
                <p>{t('evalV111.noTasks')}</p>
              </div>
            )}
          </div>
        </section>

        <section className="eval-v111-panel" aria-labelledby="eval-v111-profiles-title">
          <div className="eval-v111-section-head">
            <div>
              <p className="eval-v111-eyebrow">{t('evalV111.profileKind')}</p>
              <h3 id="eval-v111-profiles-title">{t('evalV111.profiles')}</h3>
            </div>
            <span className="eval-v111-count">{t('evalV111.profileCount', { count: profiles.length })}</span>
          </div>

          <div className="eval-v111-browser">
            <div className="eval-v111-picker" role="radiogroup" aria-label={t('evalV111.profiles')}>
              {profiles.length === 0 ? (
                <p className="eval-v111-empty">{t('evalV111.noProfiles')}</p>
              ) : (
                profiles.map((profile) => (
                  <button
                    key={profile.id}
                    type="button"
                    className={profile.id === selectedProfileId ? 'eval-v111-item selected' : 'eval-v111-item'}
                    role="radio"
                    aria-checked={profile.id === selectedProfileId}
                    tabIndex={profile.id === selectedProfileId ? 0 : -1}
                    data-testid="eval-v111-profile"
                    onClick={() => setSelectedProfileId(profile.id)}
                    onKeyDown={(event) => moveCatalogRadioSelection(event, profiles, selectedProfileId, setSelectedProfileId)}
                  >
                    <span className="eval-v111-item-copy">
                      <strong>{profile.label}</strong>
                      <span>{profile.description}</span>
                    </span>
                    <span className={profile.enabled ? 'eval-v111-state enabled' : 'eval-v111-state disabled'}>
                      {profile.enabled ? t('evalV111.profileEnabled') : t('evalV111.profileDisabled')}
                    </span>
                  </button>
                ))
              )}
            </div>
            <p className="eval-v111-sr-only" role="status" aria-live="polite" aria-atomic="true" data-testid="eval-v111-profile-announcement">
              {selectedProfile
                ? t('evalV111.selectedProfile', { name: selectedProfile.label })
                : t('evalV111.noProfiles')}
            </p>

            {selectedProfile ? (
              <article className="eval-v111-detail" aria-labelledby="eval-v111-profile-detail-title">
                <div className="eval-v111-detail-head">
                  <div>
                    <p className="eval-v111-eyebrow">{t('evalV111.profileKind')}</p>
                    <h4 id="eval-v111-profile-detail-title">{selectedProfile.label}</h4>
                  </div>
                  <span className={selectedProfile.enabled ? 'eval-v111-state enabled' : 'eval-v111-state disabled'}>
                    {selectedProfile.enabled ? t('evalV111.profileEnabled') : t('evalV111.profileDisabled')}
                  </span>
                </div>
                <p className="eval-v111-description">{selectedProfile.description}</p>
                <div className="eval-v111-profile-meta">
                  <div>
                    <span>{t('evalV111.profileModel')}</span>
                    <strong>
                      {selectedProfile.provider}/
                      {selectedProfile.model === '' ? t('evalV111.profileRegistryDefault') : selectedProfile.model}
                    </strong>
                  </div>
                  <div>
                    <span>{t('evalV111.profileKind')}</span>
                    <strong>{formatKindLabel(selectedProfile.kind)}</strong>
                  </div>
                </div>
                <div className="eval-v111-tools">
                  <span className="eval-v111-tools-label">{t('evalV111.profileTools')}</span>
                  {selectedProfile.tools.length === 0 ? (
                    <p className="eval-v111-empty-tools">—</p>
                  ) : (
                    <ul aria-label={t('evalV111.profileTools')}>
                      {selectedProfile.tools.map((tool) => (
                        <li key={tool}><code>{tool}</code></li>
                      ))}
                    </ul>
                  )}
                </div>
              </article>
            ) : (
              <div className="eval-v111-detail eval-v111-detail-empty">
                <p>{t('evalV111.noProfiles')}</p>
              </div>
            )}
          </div>
        </section>
      </div>

      <section className="eval-v111-guidance" aria-labelledby="eval-v111-guidance-title">
        <div>
          
          <h3 id="eval-v111-guidance-title">{t('evalV111.howToRun')}</h3>
          <p>{t('evalV111.howToRunBody')}</p>
        </div>
        <p className="eval-v111-guidance-note">{t('evalV111.rolloutNote')}</p>
      </section>
        </>
      )}
    </main>
  );
}
