import type { TaskView } from '../types';
import { useT } from '../i18n/useT';
import './TaskPanel.css';

interface Props {
  tasks: TaskView[];
  loading: boolean;
  error?: boolean;
  onRefresh: () => void;
}

export default function TaskPanel({ tasks, loading, error = false, onRefresh }: Props) {
  const t = useT();
  return (
    <div className="panel">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2>{t('task.title')}</h2>
        <span
          className="task-panel__live-status"
          role="status"
          aria-live="polite"
          aria-atomic="true"
          data-testid="task-panel-live-status"
        >
          {loading ? t('task.loading') : error ? t('app.loadBotsError') : tasks.length === 0 ? [t('task.emptyLine1'), t('task.emptyLine2')].join(' ') : ''}
        </span>
        <button className="btn secondary task-panel__refresh" onClick={onRefresh} disabled={loading}>
          {t('task.refresh')}
        </button>
      </div>
      {!loading && error && (
        <p className="task-panel__error" role="alert">
          {t('app.loadBotsError')}
        </p>
      )}
      {!loading && !error && tasks.length === 0 && (
        <p className="empty">
          {t('task.emptyLine1')}
          <br />
          {t('task.emptyLine2')}
        </p>
      )}
      <ul className="task-list" aria-busy={loading}>
        {tasks.map((task) => (
          <li key={task.id}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <strong>{task.title}</strong>
              <span className={`badge ${task.status}`}>{t(`task.status.${task.status}`)}</span>
            </div>
            {task.detail && <p style={{ margin: '6px 0 0', color: 'var(--text-dim)' }}>{task.detail}</p>}
          </li>
        ))}
      </ul>
    </div>
  );
}
