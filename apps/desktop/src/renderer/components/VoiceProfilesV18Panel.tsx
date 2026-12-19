import { useT } from '../i18n/useT';
import './VoiceProfilesV18Panel.css';

/**
 * Voice profiles v18 panel (v1.20, Team T5) — multi-voice
 * profiles v2 (hold-guarded switching, alert override, language
 * pins, usage counts) + voice budget meters (voice minutes,
 * TTS/STT tokens, thresholds, auto-degrade).
 *
 * This is a read-only view over the host snapshot. Keep the render
 * derived from props so refreshed IPC snapshots are reflected on the
 * next render; the demo data is used only when a snapshot is absent.
 */

export interface VoiceProfilesV18RowView {
  id: string;
  displayName: string;
  botId: string;
  context?: string;
  language: string;
  rate: number;
  pitch: number;
  activeForBots: string[];
  usageTurns: number;
}

export interface VoiceProfilesV18PanelView {
  rows: VoiceProfilesV18RowView[];
  activeByBot: Record<string, string>;
  totalProfiles: number;
  activeBots: number;
  summary: string;
}

export interface VoiceBudgetV18PanelView {
  dayKey: string;
  dayVoiceMinutes: number;
  dayTtsTokens: number;
  daySttTokens: number;
  level: string;
  degradedTurns: number;
  blockedTurns: number;
  summary: string;
}

export function demoVoiceProfilesV18Panel(): VoiceProfilesV18PanelView {
  return {
    rows: [
      {
        id: 'preset-vi-nu-nhe', displayName: 'Vietnamese — female, soft', botId: 'bot-a',
        language: 'vi', rate: 1, pitch: 2, activeForBots: ['bot-a'], usageTurns: 12,
      },
      {
        id: 'preset-en-brisk', displayName: 'English — brisk', botId: 'bot-a', context: 'announcement',
        language: 'en', rate: 1.15, pitch: 1, activeForBots: [], usageTurns: 3,
      },
    ],
    activeByBot: { 'bot-a': 'preset-vi-nu-nhe' },
    totalProfiles: 2,
    activeBots: 1,
    summary: 'Demo: voice profiles v18: 2 profiles, 1 bot, 1 active bot, 0 switches (0 refused), 15 usage turns.',
  };
}

export function demoVoiceBudgetV18Panel(): VoiceBudgetV18PanelView {
  return {
    dayKey: '2026-11-16',
    dayVoiceMinutes: 4.5,
    dayTtsTokens: 1200,
    daySttTokens: 800,
    level: 'ok',
    degradedTurns: 0,
    blockedTurns: 0,
    summary: 'Demo: voice budget v18: day 2026-11-16, voiceMinutes 4.5/∞ (ok), ttsTokens 1200/∞ (ok), sttTokens 800/∞ (ok), 0 degraded turns, 0 blocked turns.',
  };
}

function budgetLevelLabel(t: (key: string) => string, level: string): string {
  switch (level) {
    case 'ok':
      return t('voice.v26.panel.withinBudget');
    case 'warn':
      return t('voice.realtime.v18.budget.warn');
    case 'critical':
      return t('voice.realtime.v18.budget.critical');
    case 'exceeded':
      return t('voice.realtime.v18.budget.exceeded');
    default:
      return level;
  }
}

export default function VoiceProfilesV18Panel({
  profiles: profilesProp,
  budget: budgetProp,
}: {
  profiles?: VoiceProfilesV18PanelView | null;
  budget?: VoiceBudgetV18PanelView | null;
}) {
  const t = useT();
  const profilesAreSample = profilesProp == null;
  const budgetIsSample = budgetProp == null;
  const profiles = profilesProp ?? demoVoiceProfilesV18Panel();
  const budget = budgetProp ?? demoVoiceBudgetV18Panel();

  return (
    <div className="voice-v18-panel" data-testid="voice-profiles-v18-panel">
      <section className="voice-v18-overview" aria-labelledby="voice-v18-profiles-heading">
        <div className="voice-v18-overview__copy">
          <h3 id="voice-v18-profiles-heading">{t('voice.realtime.v18.profiles.title')}</h3>
          {profilesAreSample ? (
            <span className="voice-v18-demo-label" role="status" data-testid="voice-v18-profiles-sample">
              {t('voice.realtime.v18.sampleData')}
            </span>
          ) : null}
          <p className="voice-v18-summary">{profiles.summary}</p>
        </div>
        <dl className="voice-v18-overview__stats">
          <div className="voice-v18-stat">
            <dt>{t('voice.realtime.v18.profiles.title')}</dt>
            <dd data-testid="voice-v18-total-profiles">{profiles.totalProfiles}</dd>
          </div>
          <div className="voice-v18-stat">
            <dt>{t('voice.realtime.v18.profiles.active')}</dt>
            <dd data-testid="voice-v18-active-bots">{profiles.activeBots}</dd>
          </div>
        </dl>
      </section>

      <section className="voice-v18-section" aria-labelledby="voice-v18-list-heading">
        <div className="voice-v18-section__heading">
          <div>
            <h4 id="voice-v18-list-heading">{t('voice.realtime.v18.profiles.title')}</h4>
            <p className="voice-v18-section__hint">
              {profiles.rows.length} / {profiles.totalProfiles}
            </p>
          </div>
        </div>
        {profiles.rows.length === 0 ? (
          <p className="voice-v18-empty" data-testid="voice-v18-empty">
            {t('voice.realtime.v18.profiles.create')}
          </p>
        ) : (
          <ul className="voice-v18-profile-grid" data-testid="voice-v18-profile-list">
            {profiles.rows.map((row) => (
              <li className="voice-v18-profile-card" key={row.id} data-testid="voice-v18-profile-card">
                <div className="voice-v18-profile-card__header">
                  <div className="voice-v18-profile-card__identity">
                    <h5>{row.displayName}</h5>
                    <p>{row.id}</p>
                  </div>
                  {row.activeForBots.length > 0 ? (
                    <span className="badge done voice-v18-active-badge" role="status">
                      {t('voice.realtime.v18.profiles.active')}
                    </span>
                  ) : null}
                </div>

                <dl className="voice-v18-profile-details">
                  <div>
                    <dt>{t('voice.realtime.v18.profiles.languagePin')}</dt>
                    <dd>{row.language}</dd>
                  </div>
                  <div>
                    <dt>{t('voice.realtime.v18.tts.quality')}</dt>
                    <dd>{row.rate.toFixed(2)}x / {row.pitch}</dd>
                  </div>
                  <div>
                    <dt>{t('voice.realtime.v18.profiles.usage')}</dt>
                    <dd>{row.usageTurns.toLocaleString()}</dd>
                  </div>

                </dl>

                <div className="voice-v18-profile-card__footer">
                  {row.context ? <span className="voice-v18-context-tag">{row.context}</span> : null}
                  <span className="voice-v18-profile-card__owner">{row.botId}</span>
                  {row.activeForBots.length > 0 ? (
                    <span className="voice-v18-profile-card__active-for">
                      {t('voice.realtime.v18.profiles.active')}: {row.activeForBots.join(', ')}
                    </span>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="voice-v18-budget" aria-labelledby="voice-v18-budget-heading">
        <div className="voice-v18-section__heading">
          <div>
            <h4 id="voice-v18-budget-heading">{t('voice.realtime.v18.budget.title')}</h4>
            <p className="voice-v18-section__hint">{budget.dayKey}</p>
            {budgetIsSample ? (
              <span className="voice-v18-demo-label" role="status" data-testid="voice-v18-budget-sample">
                {t('voice.realtime.v18.sampleData')}
              </span>
            ) : null}
          </div>
          <span className={'badge voice-v18-budget-level voice-v18-budget-level--' + (['ok', 'warn', 'critical', 'exceeded'].includes(budget.level) ? budget.level : 'unknown')} role="status">
            {budgetLevelLabel(t, budget.level)}
          </span>
        </div>

        <dl className="voice-v18-budget-grid" data-testid="voice-v18-budget-metrics">
          <div className="voice-v18-budget-card">
            <dt>{t('voice.realtime.v18.budget.voiceMinutes')}</dt>
            <dd data-testid="voice-v18-minutes">{budget.dayVoiceMinutes.toFixed(1)}</dd>
          </div>
          <div className="voice-v18-budget-card">
            <dt>{t('voice.realtime.v18.budget.ttsTokens')}</dt>
            <dd data-testid="voice-v18-tts-tokens">{budget.dayTtsTokens.toLocaleString()}</dd>
          </div>
          <div className="voice-v18-budget-card">
            <dt>{t('voice.realtime.v18.budget.sttTokens')}</dt>
            <dd data-testid="voice-v18-stt-tokens">{budget.daySttTokens.toLocaleString()}</dd>
          </div>
          <div className="voice-v18-budget-card">
            <dt>{t('voice.realtime.v18.budget.degraded')}</dt>
            <dd data-testid="voice-v18-degraded-turns">{budget.degradedTurns.toLocaleString()}</dd>
          </div>
          <div className="voice-v18-budget-card">
            <dt>{t('voice.realtime.v18.budget.blocked')}</dt>
            <dd data-testid="voice-v18-blocked-turns">{budget.blockedTurns.toLocaleString()}</dd>
          </div>
        </dl>
        <p className="voice-v18-budget__summary">{budget.summary}</p>
      </section>
    </div>
  );
}
