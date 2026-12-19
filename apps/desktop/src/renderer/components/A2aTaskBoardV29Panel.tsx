import { useMemo, useState } from 'react';
import './A2aTaskBoardV29Panel.css';
import { useT } from '../i18n/useT';

/**
 * A2A task board panel — fleet v29 (v1.42, Team T6).
 *
 * The multi-agent coordination board: every A2A task delegated to a
 * peer, its state (submitted → working → input-required / completed /
 * failed / cancelled), streaming progress, cost and latency. Tasks
 * waiting for user input are surfaced first — an `input-required`
 * task cannot finish until the user answers.
 *
 * Data must come from the host via the `panel` prop. If host wiring is absent, the
 * component renders an explicit unavailable state and no sample
 * records. When the host reports local-simulation mode, each task is
 * marked simulated; simulated tasks are never presented as live peer work.
 */

export type A2aTaskBoardV29State =
  | 'submitted'
  | 'working'
  | 'input-required'
  | 'auth-required'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'rejected';

export interface A2aTaskBoardV29TaskView {
  taskId: string;
  contextId: string;
  peerId: string;
  delegatedBy: string;
  title: string;
  state: A2aTaskBoardV29State;
  progress: number | null;
  partialText: string;
  progressEvents: number;
  costUsd: number | null;
  lastLatencyMs: number | null;
  awaitingInput: boolean;
  inputQuestion: string | null;
  createdAt: string;
  updatedAt: string;
  simulated: boolean;
  costCapBreached: boolean;
}

export interface A2aTaskBoardV29PanelView {
  summary: string;
  transportWired: boolean;
  totalTasks: number;
  activeTasks: number;
  awaitingInput: number;
  countsByState: Record<string, number>;
  tasks: A2aTaskBoardV29TaskView[];
  nextCursor: string | null;
}

const STATE_ORDER: A2aTaskBoardV29State[] = [
  'submitted',
  'working',
  'input-required',
  'auth-required',
  'completed',
  'failed',
  'cancelled',
  'rejected',
];

function progressPercent(fraction: number): number {
  if (!Number.isFinite(fraction)) return 0;
  return Math.max(0, Math.min(100, Math.round(fraction * 100)));
}

export interface A2aTaskBoardV29PanelProps {
  panel?: A2aTaskBoardV29PanelView;
  /** Called when the user cancels a task (host wires the tool call). */
  onCancelTask?: (taskId: string) => void;
  /** Called when the user answers an input-required task. */
  onProvideInput?: (taskId: string, answer: string) => void;
  /** Called when the user asks for the next page (cursor pagination). */
  onNextPage?: (cursor: string) => void;
}

export default function A2aTaskBoardV29Panel({ panel, onCancelTask, onProvideInput, onNextPage }: A2aTaskBoardV29PanelProps) {
  const t = useT();
  const [stateFilter, setStateFilter] = useState<string>('all');
  const [peerFilter, setPeerFilter] = useState<string>('all');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const peers = useMemo(() => (panel ? [...new Set(panel.tasks.map((task) => task.peerId))].sort() : []), [panel?.tasks]);
  if (!panel) {
    return (
      <section className="a2a-task-board" aria-label={t('fleet.v29.boardTitle')}>
        <header className="a2a-task-board__header">
          <div className="a2a-task-board__intro">
            <h2 className="a2a-task-board__title">{t('fleet.v29.boardTitle')}</h2>
            <p className="a2a-task-board__summary">
              {t('fleet.v29.hostNotConnectedDetail')}
            </p>
          </div>
          <span className="a2a-task-board__mode" data-mode="simulation">
            {t('fleet.v29.hostNotConnected')}
          </span>
        </header>
        <div className="a2a-task-board__empty" role="status">
          <strong>{t('fleet.v29.noTasks')}</strong>
        </div>
      </section>
    );
  }
  const view = panel;
  const filtered = view.tasks.filter((task) => {
    if (stateFilter !== 'all' && task.state !== stateFilter) return false;
    if (peerFilter !== 'all' && task.peerId !== peerFilter) return false;
    return true;
  });
  const awaiting = view.tasks.filter((task) => task.awaitingInput);
  const totalCost = view.tasks.length > 0 && view.tasks.every((task) => task.costUsd !== null && Number.isFinite(task.costUsd))
    ? view.tasks.reduce((sum, task) => sum + (task.costUsd as number), 0)
    : null;

  return (
    <section className="a2a-task-board" aria-label={t('fleet.v29.boardTitle')}>
      <header className="a2a-task-board__header">
        <div className="a2a-task-board__intro">
          <h2 className="a2a-task-board__title">{t('fleet.v29.boardTitle')}</h2>
          <p className="a2a-task-board__summary">{view.summary}</p>
        </div>
        <span className="a2a-task-board__mode" data-mode={view.transportWired ? 'live' : 'simulation'}>
          {view.transportWired ? t('fleet.v29.liveMode') : t('fleet.v29.simulationMode')}
        </span>
      </header>

      <dl className="a2a-task-board__metrics" aria-label={t('fleet.v29.boardTitle')}>
        <div className="a2a-task-board__metric">
          <dt>{t('fleet.v29.activeTasks')}</dt>
          <dd>{view.activeTasks}</dd>
        </div>
        <div className="a2a-task-board__metric">
          <dt>{t('fleet.v29.totalTasks')}</dt>
          <dd>{view.totalTasks}</dd>
        </div>
        <div className="a2a-task-board__metric">
          <dt>{t('fleet.v29.awaitingInput')}</dt>
          <dd>{view.awaitingInput}</dd>
        </div>
        <div className="a2a-task-board__metric">
          <dt>{t('fleet.v29.totalCost')}</dt>
          <dd>{totalCost === null ? '—' : '}</dd>
        </div>
      </dl>

      {awaiting.length > 0 && (
        <section className="a2a-task-board__attention" aria-labelledby="a2a-task-board-attention-title">
          <div className="a2a-task-board__attention-heading">
            <h3 id="a2a-task-board-attention-title">{t('fleet.v29.awaitingInput')}</h3>
            <span className="a2a-task-board__attention-count">{awaiting.length}</span>
          </div>
          <ul>
            {awaiting.map((task) => (
              <li key={task.taskId}>
                <strong>{task.title}</strong>
                {task.inputQuestion && <span> — {task.inputQuestion}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="a2a-task-board__filters">
        <label>
          <span>{t('fleet.v29.filterByState')}</span>
          <select value={stateFilter} onChange={(e) => setStateFilter(e.target.value)}>
            <option value="all">{t('fleet.v29.allStates')}</option>
            {STATE_ORDER.map((state) => (
              <option key={state} value={state}>
                {t(`fleet.v29.state.${state}`)}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>{t('fleet.v29.filterByPeer')}</span>
          <select value={peerFilter} onChange={(e) => setPeerFilter(e.target.value)}>
            <option value="all">{t('fleet.v29.allPeers')}</option>
            {peers.map((peerId) => (
              <option key={peerId} value={peerId}>
                {peerId}
              </option>
            ))}
          </select>
        </label>
        <p className="a2a-task-board__result-count">{filtered.length} / {view.tasks.length}</p>
      </div>

      {filtered.length === 0 ? (
        <div className="a2a-task-board__empty" role="status">
          <strong>{t('fleet.v29.noTasks')}</strong>
        </div>
      ) : (
        <ul className="a2a-task-board__list">
          {filtered.map((task) => {
            const isOpen = expanded === task.taskId;
            const isTerminal = ['completed', 'failed', 'cancelled', 'rejected'].includes(task.state);
            const taskAnswer = answers[task.taskId] ?? '';
            const detailsId = 'a2a-task-details-' + encodeURIComponent(task.taskId);
            const progress = task.progress === null ? null : progressPercent(task.progress);

            return (
              <li key={task.taskId} className="a2a-task-board__task" data-state={task.state}>
                <button
                  className="a2a-task-board__toggle"
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={detailsId}
                  onClick={() => setExpanded(isOpen ? null : task.taskId)}
                >
                  <span className="a2a-task-board__task-title">{task.title}</span>
                  <span className="a2a-task-board__status" data-state={task.state}>
                    {t(`fleet.v29.state.${task.state}`)}
                  </span>
                  {task.simulated && <span className="a2a-task-board__tag">{t('fleet.v29.simulated')}</span>}
                  {task.costCapBreached && <span className="a2a-task-board__tag a2a-task-board__tag--warning">{t('fleet.v29.costCapBreached')}</span>}
                  <span className="a2a-task-board__chevron" aria-hidden="true">{isOpen ? '−' : '+'}</span>
                </button>

                {progress !== null && task.state === 'working' && (
                  <div className="a2a-task-board__progress">
                    <div className="a2a-task-board__progress-label">
                      <span>{t('fleet.v29.progressEvents')}: {task.progressEvents}</span>
                      <span>{progress}%</span>
                    </div>
                    <div
                      className="a2a-task-board__progress-track"
                      role="meter"
                      aria-label={task.title + ' progress'}
                      aria-valuenow={progress}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuetext={progress + '%'}
                    >
                      <div className="a2a-task-board__progress-fill" style={{ width: progress + '%' }} />
                    </div>
                  </div>
                )}

                <div id={detailsId} className="a2a-task-board__details" hidden={!isOpen}>
                  <dl>
                    <dt>{t('fleet.v29.taskId')}</dt><dd>{task.taskId}</dd>
                    <dt>{t('fleet.v29.peer')}</dt><dd>{task.peerId}</dd>
                    <dt>{t('fleet.v29.delegatedBy')}</dt><dd>{task.delegatedBy}</dd>
                    <dt>{t('fleet.v29.cost')}</dt><dd>{task.costUsd === null ? '—' : '}</dd>
                    <dt>{t('fleet.v29.latency')}</dt><dd>{task.lastLatencyMs === null ? '—' : task.lastLatencyMs + ' ms'}</dd>
                    <dt>{t('fleet.v29.progressEvents')}</dt><dd>{task.progressEvents}</dd>
                    {task.partialText && <><dt>{t('fleet.v29.partialText')}</dt><dd>{task.partialText}</dd></>}
                    {task.inputQuestion && <><dt>{t('fleet.v29.inputQuestion')}</dt><dd>{task.inputQuestion}</dd></>}
                  </dl>
                </div>

                {task.awaitingInput && onProvideInput && (
                  <div className="a2a-task-board__answer">
                    <input
                      type="text"
                      value={taskAnswer}
                      onChange={(e) => setAnswers((previous) => ({ ...previous, [task.taskId]: e.target.value }))}
                      placeholder={t('fleet.v29.answerPlaceholder')}
                      aria-label={t('fleet.v29.inputQuestion')}
                    />
                    <button
                      className="a2a-task-board__action a2a-task-board__action--primary"
                      type="button"
                      disabled={!taskAnswer.trim()}
                      onClick={() => {
                        const trimmed = taskAnswer.trim();
                        if (trimmed) {
                          onProvideInput(task.taskId, trimmed);
                          setAnswers((previous) => {
                            const next = { ...previous };
                            delete next[task.taskId];
                            return next;
                          });
                        }
                      }}
                    >
                      {t('fleet.v29.submitInput')}
                    </button>
                  </div>
                )}

                {!isTerminal && onCancelTask && (
                  <div className="a2a-task-board__task-actions">
                    <button className="a2a-task-board__action" type="button" onClick={() => onCancelTask(task.taskId)}>
                      {t('fleet.v29.cancel')}
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {view.nextCursor && onNextPage && (
        <button className="a2a-task-board__next" type="button" onClick={() => onNextPage(view.nextCursor as string)}>
          {t('fleet.v29.nextPage')}
        </button>
      )}
    </section>
  );
}
 + totalCost.toFixed(4)}</dd>
        </div>
      </dl>

      {awaiting.length > 0 && (
        <section className="a2a-task-board__attention" aria-labelledby="a2a-task-board-attention-title">
          <div className="a2a-task-board__attention-heading">
            <h3 id="a2a-task-board-attention-title">{t('fleet.v29.awaitingInput')}</h3>
            <span className="a2a-task-board__attention-count">{awaiting.length}</span>
          </div>
          <ul>
            {awaiting.map((task) => (
              <li key={task.taskId}>
                <strong>{task.title}</strong>
                {task.inputQuestion && <span> — {task.inputQuestion}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="a2a-task-board__filters">
        <label>
          <span>{t('fleet.v29.filterByState')}</span>
          <select value={stateFilter} onChange={(e) => setStateFilter(e.target.value)}>
            <option value="all">{t('fleet.v29.allStates')}</option>
            {STATE_ORDER.map((state) => (
              <option key={state} value={state}>
                {t(`fleet.v29.state.${state}`)}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>{t('fleet.v29.filterByPeer')}</span>
          <select value={peerFilter} onChange={(e) => setPeerFilter(e.target.value)}>
            <option value="all">{t('fleet.v29.allPeers')}</option>
            {peers.map((peerId) => (
              <option key={peerId} value={peerId}>
                {peerId}
              </option>
            ))}
          </select>
        </label>
        <p className="a2a-task-board__result-count">{filtered.length} / {view.tasks.length}</p>
      </div>

      {filtered.length === 0 ? (
        <div className="a2a-task-board__empty" role="status">
          <strong>{t('fleet.v29.noTasks')}</strong>
        </div>
      ) : (
        <ul className="a2a-task-board__list">
          {filtered.map((task) => {
            const isOpen = expanded === task.taskId;
            const isTerminal = ['completed', 'failed', 'cancelled', 'rejected'].includes(task.state);
            const taskAnswer = answers[task.taskId] ?? '';
            const detailsId = 'a2a-task-details-' + encodeURIComponent(task.taskId);
            const progress = task.progress === null ? null : progressPercent(task.progress);

            return (
              <li key={task.taskId} className="a2a-task-board__task" data-state={task.state}>
                <button
                  className="a2a-task-board__toggle"
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={detailsId}
                  onClick={() => setExpanded(isOpen ? null : task.taskId)}
                >
                  <span className="a2a-task-board__task-title">{task.title}</span>
                  <span className="a2a-task-board__status" data-state={task.state}>
                    {t(`fleet.v29.state.${task.state}`)}
                  </span>
                  {task.simulated && <span className="a2a-task-board__tag">{t('fleet.v29.simulated')}</span>}
                  {task.costCapBreached && <span className="a2a-task-board__tag a2a-task-board__tag--warning">{t('fleet.v29.costCapBreached')}</span>}
                  <span className="a2a-task-board__chevron" aria-hidden="true">{isOpen ? '−' : '+'}</span>
                </button>

                {progress !== null && task.state === 'working' && (
                  <div className="a2a-task-board__progress">
                    <div className="a2a-task-board__progress-label">
                      <span>{t('fleet.v29.progressEvents')}: {task.progressEvents}</span>
                      <span>{progress}%</span>
                    </div>
                    <div
                      className="a2a-task-board__progress-track"
                      role="meter"
                      aria-label={task.title + ' progress'}
                      aria-valuenow={progress}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuetext={progress + '%'}
                    >
                      <div className="a2a-task-board__progress-fill" style={{ width: progress + '%' }} />
                    </div>
                  </div>
                )}

                <div id={detailsId} className="a2a-task-board__details" hidden={!isOpen}>
                  <dl>
                    <dt>{t('fleet.v29.taskId')}</dt><dd>{task.taskId}</dd>
                    <dt>{t('fleet.v29.peer')}</dt><dd>{task.peerId}</dd>
                    <dt>{t('fleet.v29.delegatedBy')}</dt><dd>{task.delegatedBy}</dd>
                    <dt>{t('fleet.v29.cost')}</dt><dd>{'$' + task.costUsd.toFixed(4)}</dd>
                    <dt>{t('fleet.v29.latency')}</dt><dd>{task.lastLatencyMs === null ? '—' : task.lastLatencyMs + ' ms'}</dd>
                    <dt>{t('fleet.v29.progressEvents')}</dt><dd>{task.progressEvents}</dd>
                    {task.partialText && <><dt>{t('fleet.v29.partialText')}</dt><dd>{task.partialText}</dd></>}
                    {task.inputQuestion && <><dt>{t('fleet.v29.inputQuestion')}</dt><dd>{task.inputQuestion}</dd></>}
                  </dl>
                </div>

                {task.awaitingInput && onProvideInput && (
                  <div className="a2a-task-board__answer">
                    <input
                      type="text"
                      value={taskAnswer}
                      onChange={(e) => setAnswers((previous) => ({ ...previous, [task.taskId]: e.target.value }))}
                      placeholder={t('fleet.v29.answerPlaceholder')}
                      aria-label={t('fleet.v29.inputQuestion')}
                    />
                    <button
                      className="a2a-task-board__action a2a-task-board__action--primary"
                      type="button"
                      disabled={!taskAnswer.trim()}
                      onClick={() => {
                        const trimmed = taskAnswer.trim();
                        if (trimmed) {
                          onProvideInput(task.taskId, trimmed);
                          setAnswers((previous) => {
                            const next = { ...previous };
                            delete next[task.taskId];
                            return next;
                          });
                        }
                      }}
                    >
                      {t('fleet.v29.submitInput')}
                    </button>
                  </div>
                )}

                {!isTerminal && onCancelTask && (
                  <div className="a2a-task-board__task-actions">
                    <button className="a2a-task-board__action" type="button" onClick={() => onCancelTask(task.taskId)}>
                      {t('fleet.v29.cancel')}
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {view.nextCursor && onNextPage && (
        <button className="a2a-task-board__next" type="button" onClick={() => onNextPage(view.nextCursor as string)}>
          {t('fleet.v29.nextPage')}
        </button>
      )}
    </section>
  );
}
 + task.costUsd.toFixed(4)}</dd>
                    <dt>{t('fleet.v29.latency')}</dt><dd>{task.lastLatencyMs === null ? '—' : task.lastLatencyMs + ' ms'}</dd>
                    <dt>{t('fleet.v29.progressEvents')}</dt><dd>{task.progressEvents}</dd>
                    {task.partialText && <><dt>{t('fleet.v29.partialText')}</dt><dd>{task.partialText}</dd></>}
                    {task.inputQuestion && <><dt>{t('fleet.v29.inputQuestion')}</dt><dd>{task.inputQuestion}</dd></>}
                  </dl>
                </div>

                {task.awaitingInput && onProvideInput && (
                  <div className="a2a-task-board__answer">
                    <input
                      type="text"
                      value={taskAnswer}
                      onChange={(e) => setAnswers((previous) => ({ ...previous, [task.taskId]: e.target.value }))}
                      placeholder={t('fleet.v29.answerPlaceholder')}
                      aria-label={t('fleet.v29.inputQuestion')}
                    />
                    <button
                      className="a2a-task-board__action a2a-task-board__action--primary"
                      type="button"
                      disabled={!taskAnswer.trim()}
                      onClick={() => {
                        const trimmed = taskAnswer.trim();
                        if (trimmed) {
                          onProvideInput(task.taskId, trimmed);
                          setAnswers((previous) => {
                            const next = { ...previous };
                            delete next[task.taskId];
                            return next;
                          });
                        }
                      }}
                    >
                      {t('fleet.v29.submitInput')}
                    </button>
                  </div>
                )}

                {!isTerminal && onCancelTask && (
                  <div className="a2a-task-board__task-actions">
                    <button className="a2a-task-board__action" type="button" onClick={() => onCancelTask(task.taskId)}>
                      {t('fleet.v29.cancel')}
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {view.nextCursor && onNextPage && (
        <button className="a2a-task-board__next" type="button" onClick={() => onNextPage(view.nextCursor as string)}>
          {t('fleet.v29.nextPage')}
        </button>
      )}
    </section>
  );
}
 + totalCost.toFixed(4)}</dd>
        </div>
      </dl>

      {awaiting.length > 0 && (
        <section className="a2a-task-board__attention" aria-labelledby="a2a-task-board-attention-title">
          <div className="a2a-task-board__attention-heading">
            <h3 id="a2a-task-board-attention-title">{t('fleet.v29.awaitingInput')}</h3>
            <span className="a2a-task-board__attention-count">{awaiting.length}</span>
          </div>
          <ul>
            {awaiting.map((task) => (
              <li key={task.taskId}>
                <strong>{task.title}</strong>
                {task.inputQuestion && <span> — {task.inputQuestion}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="a2a-task-board__filters">
        <label>
          <span>{t('fleet.v29.filterByState')}</span>
          <select value={stateFilter} onChange={(e) => setStateFilter(e.target.value)}>
            <option value="all">{t('fleet.v29.allStates')}</option>
            {STATE_ORDER.map((state) => (
              <option key={state} value={state}>
                {t(`fleet.v29.state.${state}`)}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>{t('fleet.v29.filterByPeer')}</span>
          <select value={peerFilter} onChange={(e) => setPeerFilter(e.target.value)}>
            <option value="all">{t('fleet.v29.allPeers')}</option>
            {peers.map((peerId) => (
              <option key={peerId} value={peerId}>
                {peerId}
              </option>
            ))}
          </select>
        </label>
        <p className="a2a-task-board__result-count">{filtered.length} / {view.tasks.length}</p>
      </div>

      {filtered.length === 0 ? (
        <div className="a2a-task-board__empty" role="status">
          <strong>{t('fleet.v29.noTasks')}</strong>
        </div>
      ) : (
        <ul className="a2a-task-board__list">
          {filtered.map((task) => {
            const isOpen = expanded === task.taskId;
            const isTerminal = ['completed', 'failed', 'cancelled', 'rejected'].includes(task.state);
            const taskAnswer = answers[task.taskId] ?? '';
            const detailsId = 'a2a-task-details-' + encodeURIComponent(task.taskId);
            const progress = task.progress === null ? null : progressPercent(task.progress);

            return (
              <li key={task.taskId} className="a2a-task-board__task" data-state={task.state}>
                <button
                  className="a2a-task-board__toggle"
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={detailsId}
                  onClick={() => setExpanded(isOpen ? null : task.taskId)}
                >
                  <span className="a2a-task-board__task-title">{task.title}</span>
                  <span className="a2a-task-board__status" data-state={task.state}>
                    {t(`fleet.v29.state.${task.state}`)}
                  </span>
                  {task.simulated && <span className="a2a-task-board__tag">{t('fleet.v29.simulated')}</span>}
                  {task.costCapBreached && <span className="a2a-task-board__tag a2a-task-board__tag--warning">{t('fleet.v29.costCapBreached')}</span>}
                  <span className="a2a-task-board__chevron" aria-hidden="true">{isOpen ? '−' : '+'}</span>
                </button>

                {progress !== null && task.state === 'working' && (
                  <div className="a2a-task-board__progress">
                    <div className="a2a-task-board__progress-label">
                      <span>{t('fleet.v29.progressEvents')}: {task.progressEvents}</span>
                      <span>{progress}%</span>
                    </div>
                    <div
                      className="a2a-task-board__progress-track"
                      role="meter"
                      aria-label={task.title + ' progress'}
                      aria-valuenow={progress}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuetext={progress + '%'}
                    >
                      <div className="a2a-task-board__progress-fill" style={{ width: progress + '%' }} />
                    </div>
                  </div>
                )}

                <div id={detailsId} className="a2a-task-board__details" hidden={!isOpen}>
                  <dl>
                    <dt>{t('fleet.v29.taskId')}</dt><dd>{task.taskId}</dd>
                    <dt>{t('fleet.v29.peer')}</dt><dd>{task.peerId}</dd>
                    <dt>{t('fleet.v29.delegatedBy')}</dt><dd>{task.delegatedBy}</dd>
                    <dt>{t('fleet.v29.cost')}</dt><dd>{'$' + task.costUsd.toFixed(4)}</dd>
                    <dt>{t('fleet.v29.latency')}</dt><dd>{task.lastLatencyMs === null ? '—' : task.lastLatencyMs + ' ms'}</dd>
                    <dt>{t('fleet.v29.progressEvents')}</dt><dd>{task.progressEvents}</dd>
                    {task.partialText && <><dt>{t('fleet.v29.partialText')}</dt><dd>{task.partialText}</dd></>}
                    {task.inputQuestion && <><dt>{t('fleet.v29.inputQuestion')}</dt><dd>{task.inputQuestion}</dd></>}
                  </dl>
                </div>

                {task.awaitingInput && onProvideInput && (
                  <div className="a2a-task-board__answer">
                    <input
                      type="text"
                      value={taskAnswer}
                      onChange={(e) => setAnswers((previous) => ({ ...previous, [task.taskId]: e.target.value }))}
                      placeholder={t('fleet.v29.answerPlaceholder')}
                      aria-label={t('fleet.v29.inputQuestion')}
                    />
                    <button
                      className="a2a-task-board__action a2a-task-board__action--primary"
                      type="button"
                      disabled={!taskAnswer.trim()}
                      onClick={() => {
                        const trimmed = taskAnswer.trim();
                        if (trimmed) {
                          onProvideInput(task.taskId, trimmed);
                          setAnswers((previous) => {
                            const next = { ...previous };
                            delete next[task.taskId];
                            return next;
                          });
                        }
                      }}
                    >
                      {t('fleet.v29.submitInput')}
                    </button>
                  </div>
                )}

                {!isTerminal && onCancelTask && (
                  <div className="a2a-task-board__task-actions">
                    <button className="a2a-task-board__action" type="button" onClick={() => onCancelTask(task.taskId)}>
                      {t('fleet.v29.cancel')}
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {view.nextCursor && onNextPage && (
        <button className="a2a-task-board__next" type="button" onClick={() => onNextPage(view.nextCursor as string)}>
          {t('fleet.v29.nextPage')}
        </button>
      )}
    </section>
  );
}
