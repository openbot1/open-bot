/**
 * A2A network settings (v0.97, Team T2): loopback-only by default.
 *
 * External A2A access requires both the explicit toggle and the
 * separate warning acknowledgement. The Local API mount itself
 * remains loopback-bound; this policy governs push webhooks and
 * outgoing A2A calls.
 */
import { useEffect, useId, useState } from 'react';
import { useT } from '../i18n/useT';

export default function A2aNetworkSettings() {
  const t = useT();
  const externalInputId = useId();
  const acknowledgementInputId = useId();
  const warningId = useId();
  const headingId = useId();
  const [allowExternal, setAllowExternal] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loopbackNote, setLoopbackNote] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void window.openBot
      .getA2aNetworkPolicy()
      .then((policy) => {
        if (cancelled) return;
        setAllowExternal(policy.allowExternal);
        setAcknowledged(policy.warningAcknowledged);
      })
      .catch(() => {
        if (cancelled) return;
        setError(t('a2a.v097.networkLoadError'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // Load once when the section mounts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const save = async () => {
    if (saving) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const res = await window.openBot.setA2aNetworkPolicy({
        allowExternal,
        warningAcknowledged: acknowledged,
      });
      setLoopbackNote(res.localApiStillLoopback);
      setNotice(t('a2a.v097.networkSaved'));
    } catch {
      setError(t('a2a.v097.networkSaveError'));
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <p className="a2a-network-settings__loading" role="status">{t('a2a.loading')}</p>;

  return (
    <section className="a2a-client-panel a2a-network-settings" aria-labelledby={headingId}>
      <div className="a2a-client-panel__heading">
        <div>
          <p className="a2a-client-workspace__eyebrow">NETWORK POLICY</p>
          <h3 id={headingId}>{t('a2a.v097.networkTitle')}</h3>
        </div>
        <span className="a2a-client-panel__step">03</span>
      </div>
      <p className="a2a-client-panel__description">{t('a2a.v097.networkIntro')}</p>

      <label className="a2a-network-settings__check" htmlFor={externalInputId}>
        <input
          id={externalInputId}
          type="checkbox"
          checked={allowExternal}
          onChange={(e) => {
            setAllowExternal(e.target.checked);
            if (!e.target.checked) setAcknowledged(false);
          }}
        />
        <span>{t('a2a.v097.networkAllowExternal')}</span>
      </label>

      {allowExternal && (
        <div className="a2a-network-settings__warning">
          <p id={warningId} role="note">{t('a2a.v097.networkWarning')}</p>
          <label className="a2a-network-settings__check" htmlFor={acknowledgementInputId}>
            <input
              id={acknowledgementInputId}
              type="checkbox"
              checked={acknowledged}
              aria-describedby={warningId}
              onChange={(e) => setAcknowledged(e.target.checked)}
            />
            <span>{t('a2a.v097.networkAcknowledge')}</span>
          </label>
        </div>
      )}

      {error && <p className="a2a-client-workspace__message a2a-client-workspace__message--error" role="alert">{error}</p>}
      {notice && <p className="a2a-client-workspace__message a2a-client-workspace__message--success" role="status" aria-live="polite">{notice}</p>}
      {loopbackNote && <p className="a2a-network-settings__loopback" role="status">{t('a2a.v097.networkLoopbackNote')}</p>}

      <div className="a2a-client-panel__footer">
        <span className="a2a-client-panel__hint">{t('a2a.v097.networkIntro')}</span>
        <button
          className="a2a-client-button a2a-client-button--primary"
          type="button"
          onClick={() => void save()}
          disabled={saving || (allowExternal && !acknowledged)}
        >
          {saving ? t('a2a.v097.networkSaving') : t('a2a.v097.networkSave')}
        </button>
      </div>
    </section>
  );
}
