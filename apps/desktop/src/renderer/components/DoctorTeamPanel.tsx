/**
 * DoctorTeamPanel — Doctor + Team + Engine picker (v1.06, Team T5 — UI v3).
 *
 * Three sections, one screen, all wired to real services:
 *
 * - Doctor: runs the checks in doctorChecks.ts (detected engines,
 *   Ollama, memory health, failing MCP tasks, loaded team) and shows
 *   a pass/warn/fail checklist. There is no `doctor` command in the
 *   repo yet — the panel aggregates the signals the app already
 *   exposes instead of inventing a backend.
 * - Team: the team from `team:get` (name, members, shared bots) plus
 *   the portable export/import flow (`team:export` / `team:import` /
 *   `team:import-apply`, same conflict handling as TeamView — a
 *   conflicting import waits for "only what's new" vs "overwrite
 *   all", never overwrites silently).
 * - Engine picker: the model rail (`models:rail`) filtered to CLI
 *   drivers (entries with a `detectedKind`) plus Ollama; picking a
 *   driver + model for a bot saves it with `bots:update`.
 */
import { useEffect, useRef, useState } from 'react';
import { useT } from '../i18n/useT';
import type {
  BotConfigLike,
  ProviderRailEntryView,
  ProviderRailView,
  TeamBundleView,
  TeamConfigLike,
  TeamImportConflictView,
  TeamImportSummaryView,
} from '../types';
import {
  DOCTOR_CHECK_LABEL_KEYS,
  runDoctorChecks,
  type DoctorCheckResult,
} from './doctorChecks';
import './DoctorTeamPanel.css';

interface Props {
  bots: BotConfigLike[];
  botId: string | null;
  onSelectBot: (id: string) => void;
  /** Called with the saved bot after the engine picker writes it. */
  onBotUpdated: (bot: BotConfigLike) => void;
  onBack: () => void;
}

/** Static doctor status -> i18n key map (kept literal so the key scan finds every key). */
const STATUS_KEYS: Record<DoctorCheckResult['status'], string> = {
  pass: 'doctorTeam.status.pass',
  warn: 'doctorTeam.status.warn',
  fail: 'doctorTeam.status.fail',
};

/** Rail entries a bot can actually run on: CLI drivers + local Ollama. */
function engineEntries(rail: ProviderRailView | null): ProviderRailEntryView[] {
  if (!rail) return [];
  return rail.entries.filter(
    (e) => e.selectable && (e.detectedKind !== undefined || e.providerId === 'ollama'),
  );
}

export default function DoctorTeamPanel({ bots, botId, onSelectBot, onBotUpdated, onBack }: Props) {
  const t = useT();
  const activeBot = bots.find((b) => b.id === botId) ?? bots[0] ?? null;

  // ---- Doctor ----
  const activeBotId = activeBot?.id ?? null;
  const activeBotIdRef = useRef(activeBotId);
  activeBotIdRef.current = activeBotId;
  const doctorRunSeqRef = useRef(0);
  const [checks, setChecks] = useState<DoctorCheckResult[] | null>(null);
  const [checksBotId, setChecksBotId] = useState<string | null>(null);
  const [doctorRunning, setDoctorRunning] = useState(false);
  const [doctorError, setDoctorError] = useState('');

  // Results belong to one bot. Switching bots invalidates an in-flight
  // diagnosis and prevents the previous bot's checks flashing as current.
  useEffect(() => {
    doctorRunSeqRef.current += 1;
    setChecks(null);
    setChecksBotId(null);
    setDoctorError('');
    setDoctorRunning(false);
  }, [activeBotId]);

  const runDoctor = async () => {
    const targetBotId = activeBotId;
    const runSeq = ++doctorRunSeqRef.current;
    setDoctorRunning(true);
    setDoctorError('');
    try {
      const result = await runDoctorChecks(window.openBot, targetBotId);
      if (doctorRunSeqRef.current !== runSeq || activeBotIdRef.current !== targetBotId) return;
      setChecks(result);
      setChecksBotId(targetBotId);
    } catch (e) {
      if (doctorRunSeqRef.current !== runSeq || activeBotIdRef.current !== targetBotId) return;
      setDoctorError(e instanceof Error ? e.message : t('doctorTeam.loadError'));
    } finally {
      if (doctorRunSeqRef.current === runSeq && activeBotIdRef.current === targetBotId) {
        setDoctorRunning(false);
      }
    }
  };

  const visibleChecks = checksBotId === activeBotId ? checks : null;
  const checkCounts = visibleChecks?.reduce(
    (counts, check) => {
      counts[check.status] += 1;
      return counts;
    },
    { pass: 0, warn: 0, fail: 0 },
  );

  // ---- Team ----
  const [team, setTeam] = useState<TeamConfigLike | null>(null);
  const [sharedBotIds, setSharedBotIds] = useState<string[]>([]);
  const [teamLoading, setTeamLoading] = useState(true);
  const [teamError, setTeamError] = useState('');
  const [teamNotice, setTeamNotice] = useState('');
  const [teamBusy, setTeamBusy] = useState<string | null>(null);
  const [importPending, setImportPending] = useState<{
    summary: TeamImportSummaryView;
    conflicts: TeamImportConflictView[];
    bundle: TeamBundleView;
  } | null>(null);

  const loadTeam = async () => {
    setTeamLoading(true);
    setTeamError('');
    try {
      const [teamConfig, shared] = await Promise.all([
        window.openBot.getTeam(),
        window.openBot.listSharedBots(),
      ]);
      setTeam(teamConfig);
      setSharedBotIds(shared);
    } catch {
      setTeamError(t('team.loadError'));
    } finally {
      setTeamLoading(false);
    }
  };

  useEffect(() => {
    void loadTeam();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const doExportTeam = async () => {
    setTeamBusy('export');
    setTeamError('');
    setTeamNotice('');
    try {
      const res = await window.openBot.exportTeam();
      if (res.cancelled) return;
      let msg = t('team.exportSaved', { path: res.path });
      if (res.skippedSkills.length > 0) {
        const parts = res.skippedSkills.map((s) =>
          s.reason === 'oversize'
            ? t('team.exportSkippedOversize', { name: s.name, chars: String(s.chars), max: String(200000) })
            : t('team.exportSkippedEmpty', { name: s.name }),
        );
        msg += ` ${parts.join(' ')}`;
      }
      setTeamNotice(msg);
    } catch {
      setTeamError(t('team.exportError'));
    } finally {
      setTeamBusy(null);
    }
  };

  const applyImport = async (bundle: TeamBundleView, overwrite: boolean) => {
    setImportPending(null);
    setTeamBusy('import');
    setTeamError('');
    setTeamNotice('');
    try {
      const res = await window.openBot.importTeamApply({ bundle, overwrite });
      const r = res.report;
      let msg = t('team.importDone', {
        bots: String(r.botsAdded + r.botsReplaced),
        automations: String(r.automationsAdded + r.automationsReplaced),
        skills: String(r.skillsWritten),
      });
      if (res.skipped.length > 0) {
        msg += ` ${t('team.importSkipped', { count: String(res.skipped.length) })}`;
      }
      if (r.webhookDisabled > 0) {
        msg += ` ${t('team.importWebhooksDisabled', { count: String(r.webhookDisabled) })}`;
      }
      if (res.failures.length > 0) {
        setTeamError(res.failures.join('\n'));
      }
      setTeamNotice(msg);
      await loadTeam();
    } catch (e) {
      setTeamError(t('team.importError', { error: e instanceof Error ? e.message : t('team.loadError') }));
    } finally {
      setTeamBusy(null);
    }
  };

  const doImportTeam = async () => {
    setTeamBusy('import');
    setTeamError('');
    setTeamNotice('');
    try {
      const res = await window.openBot.importTeam();
      if (res.cancelled) return;
      if (res.conflicts.length === 0) {
        await applyImport(res.bundle, false);
      } else {
        setImportPending({ summary: res.summary, conflicts: res.conflicts, bundle: res.bundle });
      }
    } catch (e) {
      setTeamError(t('team.importError', { error: e instanceof Error ? e.message : t('team.loadError') }));
    } finally {
      setTeamBusy(null);
    }
  };

  // ---- Engine picker ----
  const [rail, setRail] = useState<ProviderRailView | null>(null);
  const [railError, setRailError] = useState('');
  const [redetecting, setRedetecting] = useState(false);
  const [pickedProviderId, setPickedProviderId] = useState('');
  const [pickedModel, setPickedModel] = useState('');
  const [savingEngine, setSavingEngine] = useState(false);
  const [engineNotice, setEngineNotice] = useState('');
  const [engineError, setEngineError] = useState('');

  const loadRail = async () => {
    setRailError('');
    try {
      setRail(await window.openBot.listModelRail());
    } catch {
      setRailError(t('doctorTeam.loadError'));
    }
  };

  useEffect(() => {
    void loadRail();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (activeBot) {
      setPickedProviderId(activeBot.providerId);
      setPickedModel(activeBot.model);
    }
  }, [activeBot?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const entries = engineEntries(rail);
  const pickedEntry = entries.find((e) => e.providerId === pickedProviderId) ?? null;
  const modelOptions =
    pickedEntry && pickedEntry.models.length > 0 ? pickedEntry.models : pickedEntry ? [pickedEntry.defaultModel] : [];
  const engineChanged =
    !!activeBot &&
    (pickedProviderId !== activeBot.providerId || pickedModel !== activeBot.model);

  const redetect = async () => {
    setRedetecting(true);
    setEngineError('');
    try {
      await window.openBot.redetectEngines();
      await loadRail();
    } catch {
      setEngineError(t('doctorTeam.loadError'));
    } finally {
      setRedetecting(false);
    }
  };

  const saveEngine = async () => {
    if (!activeBot || !engineChanged) return;
    setSavingEngine(true);
    setEngineError('');
    setEngineNotice('');
    try {
      const saved = await window.openBot.updateBot({
        ...activeBot,
        providerId: pickedProviderId,
        model: pickedModel,
      });
      onBotUpdated(saved);
      setEngineNotice(t('doctorTeam.savedOk'));
    } catch (e) {
      setEngineError(e instanceof Error ? e.message : t('doctorTeam.saveError'));
    } finally {
      setSavingEngine(false);
    }
  };

  return (
    <div className="panel doctor-team-panel" data-testid="doctor-team-panel">
      <header className="doctor-team-header">
        <div>
          <p className="doctor-team-eyebrow">{t('doctorTeam.doctorTitle')} · {t('doctorTeam.teamTitle')}</p>
          <h2>{t('doctorTeam.title')}</h2>
          <p className="hint">{t('doctorTeam.intro')}</p>
        </div>
        <button className="btn secondary" onClick={onBack}>{t('mcp.back')}</button>
      </header>

      <section className="doctor-team-section" aria-labelledby="doctor-team-doctor-heading" aria-busy={doctorRunning}>
        <div className="doctor-team-section-head">
          <div>
            <h3 id="doctor-team-doctor-heading">{t('doctorTeam.doctorTitle')}</h3>
            <p className="doctor-team-section-caption">{t('doctorTeam.intro')}</p>
          </div>
          <button type="button" className="btn" onClick={() => void runDoctor()} disabled={doctorRunning} data-testid="doctor-team-run">
            {doctorRunning ? t('doctorTeam.running') : t('doctorTeam.runDoctor')}
          </button>
        </div>
        {doctorError !== '' && <p className="error doctor-team-error" role="alert">{doctorError}</p>}
        {visibleChecks === null ? (
          <p className="hint doctor-team-state" role="status" data-testid="doctor-team-not-run">{t('doctorTeam.notRunYet')}</p>
        ) : (
          <>
            <div className="doctor-team-check-summary" role="status" aria-label={t('doctorTeam.doctorTitle')} data-testid="doctor-team-summary">
              <span className="doctor-team-count doctor-team-count--pass" data-testid="doctor-team-summary-pass">
                <strong>{checkCounts?.pass ?? 0}</strong><span>{t('doctorTeam.status.pass')}</span>
              </span>
              <span className="doctor-team-count doctor-team-count--warn" data-testid="doctor-team-summary-warn">
                <strong>{checkCounts?.warn ?? 0}</strong><span>{t('doctorTeam.status.warn')}</span>
              </span>
              <span className="doctor-team-count doctor-team-count--fail" data-testid="doctor-team-summary-fail">
                <strong>{checkCounts?.fail ?? 0}</strong><span>{t('doctorTeam.status.fail')}</span>
              </span>
            </div>
            <ul className="doctor-team-checks" data-testid="doctor-team-checks">
              {visibleChecks.map((check) => (
                <li key={check.id} className={`doctor-team-check doctor-team-check--${check.status}`} data-testid={`doctor-team-check-${check.id}`}>
                  <span className={`badge ${check.status} doctor-team-status`}>{t(STATUS_KEYS[check.status])}</span>
                  <strong>{t(DOCTOR_CHECK_LABEL_KEYS[check.id])}</strong>
                  <span className="doctor-team-check-detail">{t(check.detailKey, check.vars)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className="doctor-team-section" aria-labelledby="doctor-team-team-heading" aria-busy={teamLoading || teamBusy !== null}>
        <div className="doctor-team-section-head">
          <div>
            <h3 id="doctor-team-team-heading">{t('doctorTeam.teamTitle')}</h3>
            <p className="doctor-team-section-caption">{t('team.membersTitle')} · {t('team.botsTitle')}</p>
          </div>
        </div>
        {teamLoading ? (
          <p className="hint doctor-team-state" role="status">{t('team.loading')}</p>
        ) : teamError ? (
          <p className="error doctor-team-error" role="alert" data-testid="doctor-team-error">{teamError}</p>
        ) : team ? (
          <>
            <p className="doctor-team-team-name" data-testid="doctor-team-name">
              {t('doctorTeam.teamName', { name: team.name })} · {t('doctorTeam.teamId', { id: team.id })}
            </p>
            <div className="doctor-team-data-grid">
              <div className="doctor-team-data-card">
                <h4>{t('team.membersTitle')}</h4>
                {team.members.length === 0 ? (
                  <p className="hint">{t('team.emptyMembers')}</p>
                ) : (
                  <ul className="doctor-team-list" data-testid="doctor-team-members">
                    {team.members.map((m) => (
                      <li key={m.userId}>
                        <span className="doctor-team-list-primary">{m.name}</span>
                        <span className="doctor-team-list-secondary">{m.userId} · {m.role}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="doctor-team-data-card">
                <h4>{t('team.botsTitle')}</h4>
                {sharedBotIds.length === 0 ? (
                  <p className="hint">{t('team.emptyBots')}</p>
                ) : (
                  <ul className="doctor-team-list" data-testid="doctor-team-shared-bots">
                    {sharedBotIds.map((id) => (
                      <li key={id}><span className="doctor-team-list-primary">{bots.find((b) => b.id === id)?.name ?? id}</span></li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </>
        ) : (
          <p className="hint doctor-team-state" role="status">{t('doctorTeam.noTeam')}</p>
        )}
        <div className="row doctor-team-actions">
          <button type="button" className="btn secondary" onClick={() => void doExportTeam()} disabled={teamBusy !== null || teamLoading} data-testid="doctor-team-export">
            {t('team.exportTeam')}
          </button>
          <button type="button" className="btn secondary" onClick={() => void doImportTeam()} disabled={teamBusy !== null || teamLoading} data-testid="doctor-team-import">
            {t('team.importTeam')}
          </button>
        </div>
        {teamNotice !== '' && <p className="hint doctor-team-notice" role="status" aria-live="polite" data-testid="doctor-team-notice">{teamNotice}</p>}
        {importPending && (
          <div className="card doctor-team-conflicts" role="group" aria-labelledby="doctor-team-import-conflicts-heading" data-testid="doctor-team-import-pending">
            <strong id="doctor-team-import-conflicts-heading">{t('team.importConflictsTitle')}</strong>
            <p>
              {t('team.importSummary', {
                name: importPending.summary.teamName,
                bots: String(importPending.summary.bots),
                automations: String(importPending.summary.automations),
                skills: String(importPending.summary.skills),
              })}
            </p>
            <ul>
              {importPending.conflicts.map((c) => <li key={`${c.kind}:${c.id}`}>{c.kind}: {c.id} — {c.detail}</li>)}
            </ul>
            <div className="row doctor-team-actions">
              <button type="button" className="btn secondary" onClick={() => void applyImport(importPending.bundle, false)} disabled={teamBusy !== null}>
                {t('team.importKeepExisting')}
              </button>
              <button type="button" className="btn secondary" onClick={() => void applyImport(importPending.bundle, true)} disabled={teamBusy !== null}>
                {t('team.importOverwrite')}
              </button>
            </div>
          </div>
        )}
      </section>

      <section className="doctor-team-section" aria-labelledby="doctor-team-engine-heading" aria-busy={redetecting || savingEngine}>
        <div className="doctor-team-section-head">
          <div>
            <h3 id="doctor-team-engine-heading">{t('doctorTeam.engineTitle')}</h3>
            <p className="doctor-team-section-caption">{t('doctorTeam.engineIntro')}</p>
          </div>
        </div>
        {railError !== '' && <p className="error doctor-team-error" role="alert">{railError}</p>}
        {engineError !== '' && <p className="error doctor-team-error" role="alert">{engineError}</p>}
        {engineNotice !== '' && <p className="hint doctor-team-notice" role="status" aria-live="polite" data-testid="doctor-team-engine-notice">{engineNotice}</p>}
        {!activeBot ? (
          <p className="hint doctor-team-state" role="status">{t('doctorTeam.noBots')}</p>
        ) : entries.length === 0 ? (
          <p className="hint doctor-team-state" role="status" data-testid="doctor-team-no-engines">{t('doctorTeam.noEngines')}</p>
        ) : (
          <>
            <p className="hint doctor-team-current-engine" data-testid="doctor-team-current-engine">
              {t('doctorTeam.currentEngine', { provider: activeBot.providerId, model: activeBot.model })}
            </p>
            <div className="doctor-team-engine-grid">
              <label className="doctor-team-field">
                {t('doctorTeam.bot')}
                <select value={activeBot.id} onChange={(e) => onSelectBot(e.target.value)} disabled={savingEngine || redetecting} data-testid="doctor-team-bot-select">
                  {bots.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </label>
              <label className="doctor-team-field">
                {t('doctorTeam.engine')}
                <select
                  value={pickedProviderId}
                  onChange={(e) => {
                    const entry = entries.find((x) => x.providerId === e.target.value) ?? null;
                    setPickedProviderId(e.target.value);
                    if (entry) setPickedModel(entry.defaultModel);
                  }}
                  disabled={savingEngine || redetecting}
                  data-testid="doctor-team-engine-select"
                >
                  {entries.map((e) => (
                    <option key={e.providerId} value={e.providerId}>
                      {e.label}
                      {e.status !== 'usable' ? ` (${t('doctorTeam.unavailable')})` : ''}
                      {e.accountLabel ? ` — ${e.accountLabel}` : ''}
                    </option>
                  ))}
                </select>
              </label>
              <label className="doctor-team-field">
                {t('doctorTeam.model')}
                <select value={pickedModel} onChange={(e) => setPickedModel(e.target.value)} disabled={savingEngine || redetecting} data-testid="doctor-team-model-select">
                  {modelOptions.map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
              </label>
            </div>
            <div className="row doctor-team-actions">
              <button type="button" className="btn" onClick={() => void saveEngine()} disabled={!engineChanged || savingEngine || redetecting} data-testid="doctor-team-save-engine">
                {savingEngine ? t('doctorTeam.saving') : t('doctorTeam.saveEngine')}
              </button>
              <button type="button" className="btn secondary" onClick={() => void redetect()} disabled={redetecting || savingEngine} data-testid="doctor-team-redetect">
                {redetecting ? t('settings.enginesRedetecting') : t('settings.enginesRedetect')}
              </button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
