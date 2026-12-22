import { useEffect, useState } from 'react';
import { useT } from '../i18n/useT';
import type { VoiceV26StatusEntryView } from '../types';
import VoiceStatusPanelV26 from './VoiceStatusPanelV26';

const LIST_POLL_MS = 2000;

interface Props {
  onBack?: () => void;
}

function entryKey(entry: VoiceV26StatusEntryView): string {
  return entry.botId + ':' + entry.snapshot.sessionId;
}

/**
 * Desktop host workspace for coordinator-owned Voice v26 status snapshots.
 * This is deliberately read-only: the actual synthetic/local session remains
 * inside the coordinator and no microphone or audio device is opened here.
 */
export default function VoiceStatusWorkspaceV26({ onBack }: Props) {
  const t = useT();
  const [entries, setEntries] = useState<VoiceV26StatusEntryView[]>([]);
  const [selectedKey, setSelectedKey] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    let inFlight = false;

    const load = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const rows = await window.openBot.voiceV26List();
        if (!active) return;
        const next = Array.isArray(rows)
          ? [...rows].sort((a, b) => b.snapshot.updatedAtMs - a.snapshot.updatedAtMs)
          : [];
        setEntries(next);
        setSelectedKey((current) =>
          current && next.some((entry) => entryKey(entry) === current)
            ? current
            : (next[0] ? entryKey(next[0]) : ''),
        );
        setError('');
      } catch {
        if (active) {
          // Never present an old host snapshot as live after the IPC source fails.
          setEntries([]);
          setSelectedKey('');
          setError(t('voice.v26.panel.loadError'));
        }
      } finally {
        inFlight = false;
        if (active) setLoading(false);
      }
    };

    void load();
    const timer = setInterval(() => void load(), LIST_POLL_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [t]);

  const selected = entries.find((entry) => entryKey(entry) === selectedKey) ?? entries[0] ?? null;

  return (
    <section className="panel" data-testid="voice-v26-workspace" aria-labelledby="voice-v26-workspace-title">
      {onBack && (
        <button type="button" className="btn secondary" onClick={onBack}>
          {t('voice.v7.back')}
        </button>
      )}
      <h2 id="voice-v26-workspace-title">{t('voice.v26.panel.title')}</h2>
      <p className="hint" data-testid="voice-v26-simulation-disclosure">{t('voice.v26.panel.hostStatus')}</p>
      {entries.length > 1 && (
        <label className="row" htmlFor="voice-v26-session-select">
          <span>{t('voice.v26.panel.session')}</span>
          <select
            id="voice-v26-session-select"
            aria-label={t('voice.v26.panel.session')}
            value={selected ? entryKey(selected) : ''}
            onChange={(event) => setSelectedKey(event.target.value)}
          >
            {entries.map((entry) => (
              <option key={entryKey(entry)} value={entryKey(entry)}>
                {entry.snapshot.sessionId} · {entry.botId}
              </option>
            ))}
          </select>
        </label>
      )}
      {loading && <p className="hint" role="status">{t('voice.v7.loading')}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {!error ? <VoiceStatusPanelV26 snapshot={selected?.snapshot ?? null} /> : null}
    </section>
  );
}
