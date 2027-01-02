import { useEffect, useRef, useState } from 'react';
import './SkillsView.css';
import { useT } from '../i18n/useT';
import { redactDisplayValue } from './displayValueRedaction';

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
  // Ignore slow readSkill responses after another skill is opened, the panel closes, or the view unmounts.
  const skillReadSequenceRef = useRef(0);
  const listLoadRequestRef = useRef(0);
  const mountedRef = useRef(false);
  // v0.66b: form to install a new skill from pasted text.
  const [installName, setInstallName] = useState('');
  const [installContent, setInstallContent] = useState('');
  const [installing, setInstalling] = useState(false);
  const [installError, setInstallError] = useState('');
  const [installSuccess, setInstallSuccess] = useState('');

  const load = async () => {
    if (!mountedRef.current) return;
    const requestId = ++listLoadRequestRef.current;
    const isCurrent = () => mountedRef.current && listLoadRequestRef.current === requestId;
    setLoading(true);
    try {
      const nextSkills = await window.openBot.listSkills();
      if (!isCurrent()) return;
      setSkills(nextSkills);
      setError('');
    } catch (e) {
      if (isCurrent()) setError(String(redactDisplayValue(e instanceof Error ? e.message : t('skills.loadError'))));
    } finally {
      if (isCurrent()) setLoading(false);
    }
  };
  useEffect(() => {
    mountedRef.current = true;
    void load();
    return () => {
      mountedRef.current = false;
      listLoadRequestRef.current += 1;
      skillReadSequenceRef.current += 1;
    };
  }, []);

  const toggle = async (name: string, enabled: boolean) => {
    try {
      await window.openBot.toggleSkill(name, enabled);
      setSkills((prev) => prev.map((s) => (s.name === name ? { ...s, enabled } : s)));
    } catch (e) {
      setError(String(redactDisplayValue(e instanceof Error ? e.message : t('skills.toggleError'))));
    }
  };

  // Reload from disk, then refresh the list. A reload error count is shown
  // after the refresh because load() clears the error on success.
  const reload = async () => {
    try {
      const res = await window.openBot.reloadSkills();
      await load();
      if (res.errors.length > 0) {
        setError(t('skills.reloadErrors', { count: String(res.errors.length) }));
      }
    } catch (e) {
      setError(String(redactDisplayValue(e instanceof Error ? e.message : t('skills.loadError'))));
    }
  };

  // v0.66b: open/close the panel showing one skill's full SKILL.md.
  // The content loads on demand (not preloaded for every listed skill).
  const closeSkillContent = () => {
    skillReadSequenceRef.current += 1;
    setViewing('');
    setViewContent('');
    setViewLoading(false);
  };

  const viewSkill = async (name: string) => {
    if (viewing === name) {
      closeSkillContent();
      return;
    }
    const requestId = ++skillReadSequenceRef.current;
    setViewing(name);
    setViewContent('');
    setViewLoading(true);
    try {
      const res = await window.openBot.readSkill(name);
      if (requestId !== skillReadSequenceRef.current) return;
      setViewContent(res.content);
      setError('');
    } catch (e) {
      if (requestId === skillReadSequenceRef.current) {
        setError(String(redactDisplayValue(e instanceof Error ? e.message : t('skills.readError'))));
        setViewing('');
      }
    } finally {
      if (requestId === skillReadSequenceRef.current) setViewLoading(false);
    }
  };

  // v0.66b: install a new skill from text the user pasted. Main + core
  // validate (name, frontmatter, builtin clash, secret) before writing
  // the file; any error is shown, nothing is half-written.
  const install = async () => {
    setInstallError('');
    setInstallSuccess('');
    setInstalling(true);
    try {
      const installed = await window.openBot.installSkill(installName.trim(), installContent);
      setInstallSuccess(t('skills.installSuccess', { name: installed.name }));
      setInstallName('');
      setInstallContent('');
      closeSkillContent();
      await load();
    } catch (e) {
      setInstallError(String(redactDisplayValue(e instanceof Error ? e.message : t('skills.installError'))));
    } finally {
      setInstalling(false);
    }
  };

  return (
    <div className="panel skills-view">
      <span className="skills-view-status" role="status" aria-live="polite" aria-atomic="true">
        {loading ? t('skills.loading') : viewLoading ? t('skills.contentLoading') : installing ? t('skills.installing') : installSuccess}
      </span>
      <button className="btn secondary" onClick={onBack}>{t('skills.back')}</button>
      <h2>{t('skills.title')}</h2>
      <p>{t('skills.intro')}</p>
      {loading && <p data-testid="skills-loading">{t('skills.loading')}</p>}
      <div
        className={error ? 'error' : undefined}
        role="alert"
        aria-live="assertive"
        aria-atomic="true"
        data-testid="skills-error"
      >
        {error}
      </div>
      {skills.map((s) => (
        <section key={s.name} className="card skills-card">
          <h3>{s.name} <span className="badge">v{s.version}</span> {s.source === 'builtin' && <span>{t('skills.builtin')}</span>}</h3>
          <p>{s.description}</p>
          {s.whenToUse && <p><em>{t('skills.whenToUse')}: {s.whenToUse}</em></p>}
          {s.tools.length > 0 && <p>{t('skills.tools')}: {s.tools.join(', ')}</p>}
          {s.pluginId && <p>{t('skills.fromPlugin')}: {s.pluginId}</p>}
          <div className="skills-card-actions">
            <label className="skills-enabled-toggle">
              <input
                type="checkbox"
                checked={s.enabled}
                onChange={(e) => void toggle(s.name, e.target.checked)}
              />
              <span>{t('skills.enabled')}</span>
            </label>
            <button
              className="btn secondary"
            data-testid={`skill-view-${s.name}`}
            onClick={() => void viewSkill(s.name)}
          >
            {viewing === s.name ? t('skills.hideContent') : t('skills.viewContent')}
            </button>
          </div>
          {viewing === s.name && (
            <div>
              {viewLoading && <p>{t('skills.contentLoading')}</p>}
              {!viewLoading && viewContent && (
                <pre
                  data-testid="skill-content"
                  className="skills-skill-content"
                >
                  {viewContent}
                </pre>
              )}
              {!viewLoading && viewContent && (
                <button className="btn secondary" onClick={closeSkillContent}>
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
      <button className="btn secondary" onClick={() => void reload()}>{t('skills.reload')}</button>
      <section className="card skills-install-card">
        <h3>{t('skills.installTitle')}</h3>
        <p>{t('skills.installIntro')}</p>
        <div
          className={installError ? 'error' : undefined}
          role="alert"
          aria-live="assertive"
          aria-atomic="true"
          data-testid="skills-install-error"
        >
          {installError}
        </div>
        {installSuccess && <p>{installSuccess}</p>}
        <label className="skills-install-field">
          <span>{t('skills.installName')}</span>
          <input
            id="skill-install-name"
            type="text"
            value={installName}
            placeholder={t('skills.installNamePlaceholder')}
            onChange={(e) => setInstallName(e.target.value)}
          />
        </label>
        <label className="skills-install-field">
          <span>{t('skills.installContent')}</span>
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
          disabled={installing || installName.trim() === '' || installContent.trim() === ''}
          onClick={() => void install()}
        >
          {installing ? t('skills.installing') : t('skills.installButton')}
        </button>
      </section>
    </div>
  );
}
