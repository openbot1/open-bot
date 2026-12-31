/**
 * A2A network settings (v0.97, Team T2): loopback-only by default.
 *
 * External agents require an explicit opt-in and warning acknowledgement.
 * The Local API mount itself remains loopback-bound.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useT } from '../i18n/useT';
import { redactIntegrationErrorMessage } from './integrationOperationsErrorRedaction';
import {
  canEditA2aNetworkPolicy,
  canSaveA2aNetworkPolicy,
  getA2aNetworkStatusClassName,
  shouldApplyA2aPolicyLoad,
  shouldApplyA2aPolicySave,
} from './a2aNetworkSettingsModel';

export default function A2aNetworkSettings() {
  const t = useT();
  const tRef = useRef(t);
  tRef.current = t;

  const [allowExternal, setAllowExternal] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [loading, setLoading] = useState(true);
  const [policyLoaded, setPolicyLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loopbackNote, setLoopbackNote] = useState(false);

  const mountedRef = useRef(false);
  const dirtyRef = useRef(false);
  const savingRef = useRef(false);
  const loadGenerationRef = useRef(0);
  const saveGenerationRef = useRef(0);

  // Keep the callback stable across locale changes. Translation identity must
  // never trigger another policy read and overwrite an in-progress edit.
  const loadPolicy = useCallback(async () => {
    if (dirtyRef.current || savingRef.current) return;
    const generation = ++loadGenerationRef.current;
    setLoading(true);
    setError('');
    try {
      const policy = await window.openBot.getA2aNetworkPolicy();
      if (!shouldApplyA2aPolicyLoad({
        mounted: mountedRef.current,
        generation,
        currentGeneration: loadGenerationRef.current,
        dirty: dirtyRef.current,
        saving: savingRef.current,
      })) return;
      setAllowExternal(policy.allowExternal);
      setAcknowledged(policy.warningAcknowledged);
      setPolicyLoaded(true);
    } catch (e) {
      if (!mountedRef.current || generation !== loadGenerationRef.current) return;
      setPolicyLoaded(false);
      setError(redactIntegrationErrorMessage(e, tRef.current('a2a.v097.networkLoadError')));
    } finally {
      if (mountedRef.current && generation === loadGenerationRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void loadPolicy();
    return () => {
      mountedRef.current = false;
      loadGenerationRef.current += 1;
      saveGenerationRef.current += 1;
    };
  }, [loadPolicy]);

  const save = async () => {
    if (!canSaveA2aNetworkPolicy({
      loaded: policyLoaded, loading, saving, allowExternal, acknowledged,
    })) return;

    const generation = ++saveGenerationRef.current;
    savingRef.current = true;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const res = await window.openBot.setA2aNetworkPolicy({
        allowExternal,
        warningAcknowledged: acknowledged,
      });
      if (!shouldApplyA2aPolicySave({
        mounted: mountedRef.current,
        generation,
        currentGeneration: saveGenerationRef.current,
      })) return;
      dirtyRef.current = false;
      setLoopbackNote(res.localApiStillLoopback);
      setNotice(tRef.current('a2a.v097.networkSaved'));
    } catch (e) {
      if (!shouldApplyA2aPolicySave({
        mounted: mountedRef.current,
        generation,
        currentGeneration: saveGenerationRef.current,
      })) return;
      setError(redactIntegrationErrorMessage(e, tRef.current('a2a.v097.networkLoadError')));
    } finally {
      if (shouldApplyA2aPolicySave({
        mounted: mountedRef.current,
        generation,
        currentGeneration: saveGenerationRef.current,
      })) {
        savingRef.current = false;
        setSaving(false);
      }
    }
  };

  const editable = canEditA2aNetworkPolicy(policyLoaded, loading, saving);
  const canSave = canSaveA2aNetworkPolicy({
    loaded: policyLoaded, loading, saving, allowExternal, acknowledged,
  });

  return (
    <div className="card" style={{ marginTop: 24 }} aria-busy={loading || saving}>
      <h3>{t('a2a.v097.networkTitle')}</h3>
      <p style={{ color: 'var(--text-dim)' }}>{t('a2a.v097.networkIntro')}</p>
      {loading && <p>{t('a2a.loading')}</p>}
      {error && <p className="error" role="alert" aria-live="assertive" aria-atomic="true">{error}</p>}
      {!policyLoaded && !loading && (
        <button className="btn secondary" onClick={() => void loadPolicy()} disabled={loading || saving}>
          {t('a2a.retry')}
        </button>
      )}
      <fieldset disabled={!editable} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
        <label style={{ display: 'block', marginBottom: 8 }}>
          <input
            type="checkbox"
            checked={allowExternal}
            onChange={(e) => {
              dirtyRef.current = true;
              setNotice('');
              setAllowExternal(e.target.checked);
              if (!e.target.checked) setAcknowledged(false);
            }}
          />{' '}
          {t('a2a.v097.networkAllowExternal')}
        </label>
        {allowExternal && (
          <>
            <p className="error">{t('a2a.v097.networkWarning')}</p>
            <label style={{ display: 'block', marginBottom: 8 }}>
              <input
                type="checkbox"
                checked={acknowledged}
                onChange={(e) => {
                  dirtyRef.current = true;
                  setNotice('');
                  setAcknowledged(e.target.checked);
                }}
              />{' '}
              {t('a2a.v097.networkAcknowledge')}
            </label>
          </>
        )}
      </fieldset>
      {/* Keep the polite live region mounted, but visually hide it until it has content. */}
      <p
        className={getA2aNetworkStatusClassName(notice)}
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {notice}
      </p>
      {loopbackNote && <p style={{ color: 'var(--text-dim)' }}>{t('a2a.v097.networkLoopbackNote')}</p>}
      <button className="btn" onClick={() => void save()} disabled={!canSave}>
        {saving ? t('a2a.v097.networkSaving') : t('a2a.v097.networkSave')}
      </button>
    </div>
  );
}
