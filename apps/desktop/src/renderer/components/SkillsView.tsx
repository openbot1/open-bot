import { useEffect, useRef, useState } from 'react';
import { useT } from '../i18n/useT';

interface SkillRow {
  name: string;
  description: string;
  version: string;
  whenToUse: string;
  tools: string[];
  source: string;
  pluginId: string | null;
  enabled: boolean;
}

export default function SkillsView({ onBack }: { onBack: () => void }) {
  const t = useT();
  const [skills, setSkills] = useState<SkillRow[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  // v0.66b: the skill whose full SKILL.md is open + the loaded content.
  const [viewing, setViewing] = useState('');
  const [viewContent, setViewContent] = useState('');
  const [viewLoading, setViewLoading] = useState(false);
  // v0.66b: form to install a new skill from pasted text.
  const [installName, setInstallName] = useState('');
  const [installContent, setInstallContent] = useState('');
  const [installing, setInstalling] = useState(false);
  const [installError, setInstallError] = useState('');
  const [installSuccess, setInstallSuccess] = useState('');
  const mountedRef = useRef(false);
  const listGeneration = useRef(0);
  const viewGeneration = useRef(0);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const actionGeneration = useRef(0);
  const actionInFlight = useRef(false);

  const load = async () => {
    if (!mountedRef.current) return;
    const requestId = ++listGeneration.current;
    const isCurrent = () => mountedRef.current && requestId === listGeneration.current;
    setLoading(true);
    try {
      const result = await window.openBot.listSkills();
      if (!isCurrent()) return;
      setSkills(result);
      setError('');
    } catch (e) {
      if (isCurrent()) setError(e instanceof Error ? e.message : t('skills.loadError'));
    } finally {
      if (isCurrent()) setLoading(false);
    }
  };
  useEffect(() => {
    mountedRef.current = true;
    void load();
    return () => {
      mountedRef.current = false;
      listGeneration.current += 1;
      viewGeneration.current += 1;
      actionGeneration.current += 1;
      actionInFlight.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const beginAction = (label: string): number | null => {
    if (!mountedRef.current || loading || actionInFlight.current) return null;
    actionInFlight.current = true;
    const requestId = ++actionGeneration.current;
    setActionBusy(label);
    return requestId;
  };

  const isCurrentAction = (requestId: number): boolean =>
    mountedRef.current && requestId === actionGeneration.current;

  const finishAction = (requestId: number) => {
    if (requestId !== actionGeneration.current) return;
    actionInFlight.current = false;
    if (mountedRef.current) setActionBusy(null);
  };

  const toggle = async (name: string, enabled: boolean) => {
    const requestId = beginAction('toggle');
    if (requestId === null) return;
    try {
      await window.openBot.toggleSkill(name, enabled);
      if (isCurrentAction(requestId)) {
        setSkills((prev) => prev.map((s) => (s.name === name ? { ...s, enabled } : s)));
      }
    } catch (e) {
      if (isCurrentAction(requestId)) setError(e instanceof Error ? e.message : t('skills.toggleError'));
    } finally {
      finishAction(requestId);
    }
  };

  // Reload from disk, then refresh the list. A reload error count is shown
  // after the refresh because load() clears the error on success.
  const reload = async () => {
    const requestId = beginAction('reload');
    if (requestId === null) return;
    try {
      const res = await window.openBot.reloadSkills();
      if (!isCurrentAction(requestId)) return;
      await load();
      if (isCurrentAction(requestId) && res.errors.length > 0) {
        setError(t('skills.reloadErrors', { count: String(res.errors.length) }));
      }
    } catch (e) {
      if (isCurrentAction(requestId)) setError(e instanceof Error ? e.message : t('skills.loadError'));
    } finally {
      finishAction(requestId);
    }
  };

  // v0.66b: open/close the panel showing one skill's full SKILL.md.
  // The content loads on demand (not preloaded for every listed skill).
  const viewSkill = async (name: string) => {
    if (!mountedRef.current) return;
    if (viewing === name) {
      viewGeneration.current += 1;
      setViewing('');
      setViewContent('');
      setViewLoading(false);
      return;
    }
    const requestId = ++viewGeneration.current;
    const isCurrent = () => mountedRef.current && requestId === viewGeneration.current;
    setViewing(name);
    setViewContent('');
    setViewLoading(true);
    try {
      const res = await window.openBot.readSkill(name);
      if (!isCurrent()) return;
      setViewContent(res.content);
      setError('');
    } catch (e) {
      if (!isCurrent()) return;
      setError(e instanceof Error ? e.message : t('skills.readError'));
      setViewing('');
    } finally {
      if (isCurrent()) setViewLoading(false);
    }
  };

  // v0.66b: install a new skill from text the user pasted. Main + core
  // validate (name, frontmatter, builtin clash, secret) before writing
  // the file; any error is shown, nothing is half-written.
  const install = async () => {
    const requestId = beginAction('install');
    if (requestId === null) return;
    setInstallError('');
    setInstallSuccess('');
    setInstalling(true);
    try {
      const installed = await window.openBot.installSkill(installName.trim(), installContent);
      if (!isCurrentAction(requestId)) return;
      setInstallSuccess(t('skills.installSuccess', { name: installed.name }));
      setInstallName('');
      setInstallContent('');
      viewGeneration.current += 1;
      setViewing('');
      setViewContent('');
      await load();
    } catch (e) {
      if (isCurrentAction(requestId)) setInstallError(e instanceof Error ? e.message : t('skills.installError'));
    } finally {
      if (mountedRef.current) setInstalling(false);
      finishAction(requestId);
    }
  };

  return (
    <div className="panel">
      <button className="btn secondary" onClick={onBack}>{t('skills.back')}</button>
      <h2>{t('skills.title')}</h2>
      <p>{t('skills.intro')}</p>
      {loading && <p data-testid="skills-loading">{t('skills.loading')}</p>}
      {error && <p className="error">{error}</p>}
      {skills.map((s) => (
        <section key={s.name} className="card">
          <h3>{s.name} <span className="badge">v{s.version}</span> {s.source === 'builtin' && <span>{t('skills.builtin')}</span>}</h3>
          <p>{s.description}</p>
          {s.whenToUse && <p><em>{t('skills.whenToUse')}: {s.whenToUse}</em></p>}
          {s.tools.length > 0 && <p>{t('skills.tools')}: {s.tools.join(', ')}</p>}
          {s.pluginId && <p>{t('skills.fromPlugin')}: {s.pluginId}</p>}
          <label>
            <input type="checkbox" checked={s.enabled} disabled={actionBusy !== null} onChange={(e) => void toggle(s.name, e.target.checked)} />
            {t('skills.enabled')}
          </label>
          <button
            className="btn secondary"
            data-testid={`skill-view-${s.name}`}
            onClick={() => void viewSkill(s.name)}
          >
            {viewing === s.name ? t('skills.hideContent') : t('skills.viewContent')}
          </button>
          {viewing === s.name && (
            <div>
              {viewLoading && <p>{t('skills.contentLoading')}</p>}
              {!viewLoading && viewContent && (
                <pre
                  data-testid="skill-content"
                  style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxHeight: '60vh', overflow: 'auto' }}
                >
                  {viewContent}
                </pre>
              )}
              {!viewLoading && viewContent && (
                <button className="btn secondary" onClick={() => { setViewing(''); setViewContent(''); }}>
                  {t('skills.close')}
                </button>
              )}
            </div>
          )}
        </section>
      ))}
      {/* v0.68c: the empty line used to show next to the load error
          (both render when the list is empty) — it now waits for a
          finished load without an error. The Reload button below
          already doubles as the retry after a load error. */}
      {skills.length === 0 && !loading && !error && <p>{t('skills.empty')}</p>}
      <button className="btn secondary" disabled={actionBusy !== null} onClick={() => void reload()}>{t('skills.reload')}</button>
      <section className="card">
        <h3>{t('skills.installTitle')}</h3>
        <p>{t('skills.installIntro')}</p>
        {installError && <p className="error">{installError}</p>}
        {installSuccess && <p>{installSuccess}</p>}
        <label>
          {t('skills.installName')}
          <input
            id="skill-install-name"
            type="text"
            value={installName}
            placeholder={t('skills.installNamePlaceholder')}
            onChange={(e) => setInstallName(e.target.value)}
          />
        </label>
        <label>
          {t('skills.installContent')}
          <textarea
            id="skill-install-content"
            value={installContent}
            placeholder={t('skills.installContentPlaceholder')}
            rows={12}
            onChange={(e) => setInstallContent(e.target.value)}
          />
        </label>
        <button
          className="btn"
          data-testid="skill-install"
          disabled={actionBusy !== null || installing || installName.trim() === '' || installContent.trim() === ''}
          onClick={() => void install()}
        >
          {installing ? t('skills.installing') : t('skills.installButton')}
        </button>
      </section>
    </div>
  );
}
