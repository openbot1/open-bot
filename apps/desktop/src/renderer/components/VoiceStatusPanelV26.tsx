import { useT } from '../i18n/useT';
import type {
  VoiceV26DegradedPolicy,
  VoiceV26ResumeContext,
  VoiceV26StatusSnapshot,
  VoiceV26UiResource,
} from '@open-bot/core';
import './VoiceStatusPanelV26.css';

/**
 * Voice v26 live status panel. This read-only view is derived from the
 * current host props so refreshed snapshots are reflected immediately.
 * It never opens a microphone, polls a session, or changes voice policy.
 */
export function demoVoiceV26StatusSnapshot(): VoiceV26StatusSnapshot {
  return {
    sessionId: 'demo-session-v26', state: 'speaking', floor: 'speaking', floorHolder: 'agent',
    level: { atMs: 1200, level: 0.62, smoothed: 0.58, peak: 0.81, speaking: true },
    latencyMs: 1650, latencyP50Ms: 1520, budgetMs: 4000, overBudget: false,
    degradedLevel: 'off', providerId: 'mock-local-tts', providerName: 'Mock Local TTS',
    turnId: 'turn26-2', turnIndex: 1, bargeIns: 1, turns: 2, updatedAtMs: 1200,
  };
}

export function demoVoiceV26UiResource(): VoiceV26UiResource {
  const snapshot = demoVoiceV26StatusSnapshot();
  return {
    uri: 'ui://voice-v26/status?session=demo-session-v26',
    mimeType: 'application/vnd.open-bot.voice-status+json',
    title: 'Voice status — demo-session-v26',
    description: 'Live voice status: floor state, audio level, latency vs budget, degraded mode, active provider.',
    kind: 'voice-status',
    version: 26,
    snapshot,
    i18nKeys: [
      'voice.v26.panel.title', 'voice.v26.panel.listening', 'voice.v26.panel.thinking',
      'voice.v26.panel.speaking', 'voice.v26.panel.interrupted',
    ],
  };
}

/** Resolve current host data; preview fixtures are opt-in and never mask an empty session. */
export function resolveVoiceV26PanelSnapshot(
  snapshot: VoiceV26StatusSnapshot | null | undefined,
  uiResource: VoiceV26UiResource | null | undefined,
  demoPreview = false,
): { snapshot: VoiceV26StatusSnapshot | null; isDemo: boolean } {
  const current = snapshot ?? uiResource?.snapshot ?? null;
  if (current) return { snapshot: current, isDemo: false };
  if (demoPreview) return { snapshot: demoVoiceV26StatusSnapshot(), isDemo: true };
  return { snapshot: null, isDemo: false };
}

function stateTone(state: VoiceV26StatusSnapshot['state']): 'ok' | 'warn' | 'bad' {
  if (state === 'interrupted' || state === 'error') return 'bad';
  if (state === 'degraded') return 'warn';
  return 'ok';
}

// Keep dynamic host states mapped to complete, statically discoverable locale keys.
// Unknown future enum values fall back to a neutral label rather than a partial key.
const PANEL_STATE_LABELS: Record<string, { labelKey: string }> = {
  idle: { labelKey: 'voice.v26.panel.idle' },
  noSession: { labelKey: 'voice.v26.panel.noSession' },
  'no-session': { labelKey: 'voice.v26.panel.noSession' },
  listening: { labelKey: 'voice.v26.panel.listening' },
  thinking: { labelKey: 'voice.v26.panel.thinking' },
  speaking: { labelKey: 'voice.v26.panel.speaking' },
  interrupted: { labelKey: 'voice.v26.panel.interrupted' },
  degraded: { labelKey: 'voice.v26.panel.degraded' },
  error: { labelKey: 'voice.v26.panel.error' },
};

const DEGRADED_LEVEL_LABELS: Record<string, { labelKey: string }> = {
  off: { labelKey: 'voice.v26.panel.off' },
  light: { labelKey: 'voice.v26.panel.light' },
  heavy: { labelKey: 'voice.v26.panel.heavy' },
};

/** Core defines audio levels in the 0..1 range; clamp before CSS and ARIA. */
function levelPercent(value: number): number {
  const finite = Number.isFinite(value) ? value : 0;
  return Math.round(Math.max(0, Math.min(1, finite)) * 100);
}

/** Bound latency against its configured budget for a stable visual and ARIA meter. */
function budgetPercent(value: number, budget: number): number {
  const finiteValue = Number.isFinite(value) ? Math.max(0, value) : 0;
  const safeBudget = Number.isFinite(budget) && budget > 0 ? budget : 1;
  return Math.round(Math.max(0, Math.min(100, (finiteValue / safeBudget) * 100)));
}

export default function VoiceStatusPanelV26({
  snapshot: snapshotProp,
  uiResource: uiResourceProp,
  degradedPolicy: degradedPolicyProp,
  resume: resumeProp,
  onOpenResource,
  onResume,
  demoPreview = false,
}: {
  snapshot?: VoiceV26StatusSnapshot | null;
  uiResource?: VoiceV26UiResource | null;
  degradedPolicy?: VoiceV26DegradedPolicy | null;
  resume?: VoiceV26ResumeContext | null;
  onOpenResource?: (uri: string) => void;
  onResume?: (resume: VoiceV26ResumeContext) => void;
  /** Show the deterministic preview fixture only when explicitly requested. */
  demoPreview?: boolean;
}) {
  const t = useT();
  const { snapshot, isDemo } = resolveVoiceV26PanelSnapshot(snapshotProp, uiResourceProp, demoPreview);
  const resource = uiResourceProp ?? null;
  if (!snapshot) {
    return (
      <div className="voice-v26-panel" data-testid="voice-status-panel-v26">
        <header className="voice-v26-header">
          <h3>{t('voice.v26.panel.title')}</h3>
        </header>
        <p className="voice-v26-empty" data-testid="voice-v26-empty" role="status">{t('voice.v26.panel.noSession')}</p>
      </div>
    );
  }
  const level = snapshot.level;
  const smoothPercent = level ? levelPercent(level.smoothed) : null;
  const peakPercent = level ? levelPercent(level.peak) : null;
  const latencyMs = snapshot.latencyMs;
  const latencyPercent = latencyMs === null
    ? null
    : budgetPercent(latencyMs, snapshot.budgetMs);
  const latencyValueText = latencyMs === null
    ? ''
    : String(latencyMs.toLocaleString()) + 'ms / ' + String(snapshot.budgetMs.toLocaleString()) + 'ms';
  const degradedPolicy = degradedPolicyProp ?? null;
  const resume = resumeProp ?? null;
  const resourceUri = resource?.uri ?? ('ui://voice-v26/status?session=' + snapshot.sessionId);
  const floorLabel = t(snapshot.floorHolder === 'user'
    ? 'voice.v26.panel.floorUser'
    : snapshot.floorHolder === 'agent'
      ? 'voice.v26.panel.floorAgent'
      : 'voice.v26.panel.floorNone');
  const resumeStrategyKey =
    resume === null
      ? null
      : resume.strategy === 'resume-remaining'
        ? 'voice.v26.bargeIn.resumeRemaining'
        : resume.strategy === 'summarise-remainder'
          ? 'voice.v26.bargeIn.summariseRemainder'
          : resume.strategy === 'drop-remainder'
            ? 'voice.v26.bargeIn.dropRemainder'
            : 'voice.v26.bargeIn.askClarify';
  const stateLabelKey = (PANEL_STATE_LABELS[String(snapshot.state)] ?? { labelKey: 'voice.v26.panel.state' }).labelKey;
  const degradedLevelLabelKey =
    DEGRADED_LEVEL_LABELS[String(snapshot.degradedLevel)]?.labelKey ?? 'voice.v26.panel.off';
  const degradedPolicyLabelKey =
    DEGRADED_LEVEL_LABELS[String(degradedPolicy?.level ?? 'off')]?.labelKey ?? 'voice.v26.panel.off';

  return (
    <div className="voice-v26-panel" data-testid="voice-status-panel-v26">
      <header className="voice-v26-header">
        <div>
          <h3>{t('voice.v26.panel.title')}</h3>
          {isDemo ? <p className="voice-v26-demo">{t('voice.v26.panel.demo')}</p> : null}
        </div>
        <span className={'badge voice-v26-state voice-v26-state--' + stateTone(snapshot.state)} role="status">
          {t(stateLabelKey)}
        </span>
      </header>

      <section className="voice-v26-overview" aria-label={t('voice.v26.panel.title')}>
        <article className="voice-v26-metric">
          <span className="voice-v26-metric__label">{t('voice.v26.panel.turn')}</span>
          <strong>{snapshot.turnIndex === null ? '—' : '#' + snapshot.turnIndex}</strong>
          <span className="voice-v26-metric__hint">{floorLabel}</span>
        </article>

        <article className="voice-v26-metric voice-v26-audio">
          <span className="voice-v26-metric__label">{t('voice.v26.panel.level')}</span>
          {smoothPercent !== null && peakPercent !== null ? (
            <>
              <div
                className="voice-v26-audio__meter"
                role="meter"
                aria-label={t('voice.v26.panel.level')}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={smoothPercent}
                aria-valuetext={String(smoothPercent) + '%'}
                data-testid="voice-v26-audio-meter"
              >
                <span className="voice-v26-audio__fill" style={{ width: String(smoothPercent) + '%' }} />
                <span className="voice-v26-audio__peak" style={{ left: String(peakPercent) + '%' }} />
              </div>
              <strong>{smoothPercent}%</strong>
              <span className="voice-v26-metric__hint">{t('voice.v26.panel.peak')}: {peakPercent}%</span>
            </>
          ) : <strong>—</strong>}
        </article>

        <article className="voice-v26-metric">
          <span className="voice-v26-metric__label">{t('voice.v26.panel.latency')}</span>
          <strong>{snapshot.latencyMs === null ? '—' : String(snapshot.latencyMs.toLocaleString()) + 'ms'}</strong>
          {latencyPercent !== null ? (
            <div
              className={'voice-v26-latency-meter' + (snapshot.overBudget ? ' is-over' : '')}
              role="meter"
              aria-label={t('voice.v26.panel.latency')}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={latencyPercent}
              aria-valuetext={latencyValueText}
              data-testid="voice-v26-latency-meter"
            >
              <span className="voice-v26-latency-meter__fill" style={{ width: String(latencyPercent) + '%' }} />
            </div>
          ) : null}
          <span className="voice-v26-metric__hint">{t('voice.v26.panel.budget')}: {snapshot.budgetMs.toLocaleString()}ms</span>
          <span className={'voice-v26-budget-state ' + (snapshot.overBudget ? 'is-over' : 'is-within')}>
            {snapshot.overBudget ? t('voice.v26.panel.overBudget') : t('voice.v26.panel.withinBudget')}
          </span>
        </article>

        <article className="voice-v26-metric">
          <span className="voice-v26-metric__label">{t('voice.v26.panel.provider')}</span>
          <strong className="voice-v26-provider">{snapshot.providerName ?? snapshot.providerId ?? '—'}</strong>
          <span className="voice-v26-metric__hint">
            {t('voice.v26.panel.degraded')}: {t(degradedLevelLabelKey)}
          </span>
        </article>
      </section>

      <section className="voice-v26-details" aria-label={t('voice.v26.panel.turns')}>
        <div className="voice-v26-detail">
          <span>{t('voice.v26.panel.bargeIns')}</span>
          <strong data-testid="voice-v26-barge-ins">{snapshot.bargeIns.toLocaleString()}</strong>
        </div>
        <div className="voice-v26-detail">
          <span>{t('voice.v26.panel.turns')}</span>
          <strong data-testid="voice-v26-turns">{snapshot.turns.toLocaleString()}</strong>
        </div>
        <div className="voice-v26-detail voice-v26-detail--resource">
          <span>{t('voice.v26.panel.resourceUri')}</span>
          <code>{resourceUri}</code>
          {onOpenResource ? (
            <button type="button" className="btn secondary" onClick={() => onOpenResource(resourceUri)}>
              {t('voice.v26.panel.openAsResource')}
            </button>
          ) : null}
        </div>
      </section>

      {degradedPolicy && degradedPolicy.level !== 'off' ? (
        <section className="voice-v26-callout" aria-labelledby="voice-v26-degraded-heading">
          <h4 id="voice-v26-degraded-heading">{t('voice.v26.panel.degraded')}</h4>
          <p>
            {t(degradedPolicyLabelKey)}
            {degradedPolicy.maxReplyChars !== null ? ' · max ' + degradedPolicy.maxReplyChars + ' chars' : ''}
            {degradedPolicy.fastVoice ? ' · fast voice' : ''}
            {degradedPolicy.skipProsody ? ' · no prosody' : ''}
            {degradedPolicy.lightStt ? ' · light STT' : ''}
            {degradedPolicy.skipEval ? ' · no eval' : ''}
          </p>
        </section>
      ) : null}

      {resume && resumeStrategyKey ? (
        <section className="voice-v26-resume" aria-labelledby="voice-v26-resume-heading">
          <div>
            <h4 id="voice-v26-resume-heading">{t('voice.v26.bargeIn.title')}</h4>
            <p>
              {t(resumeStrategyKey)} · {t('voice.v26.panel.speaking')}:
              {' '}{resume.spokenChars}/{resume.spokenChars + resume.remainingChars} chars
            </p>
          </div>
          <div className="voice-v26-resume__text">
            <q>{resume.spokenText}</q>
            {resume.remainingText ? <q>{resume.remainingText}</q> : null}
          </div>
          {onResume ? (
            <button type="button" className="btn secondary" onClick={() => onResume(resume)}>
              {t(resumeStrategyKey)}
            </button>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
