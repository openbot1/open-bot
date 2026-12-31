/**
 * OnboardingView — first-run screen.
 *
 * Presents the existing sample-bot and custom-bot actions as a responsive
 * local-first setup workspace. App continues to own persistence, template
 * selection and bot creation; this component remains presentation-only.
 */
import { useT } from '../i18n/useT';
import { onboardingModelPaths } from './onboarding';
import './OnboardingView.css';

interface Props {
  onCreateSample: () => void;
  onCreateBot: () => void;
  onDismiss: () => void;
  creatingSample: boolean;
  sampleError: string | null;
}

export default function OnboardingView({
  onCreateSample,
  onCreateBot,
  onDismiss,
  creatingSample,
  sampleError,
}: Props) {
  const t = useT();
  const stripStepOrdinal = (title: string) => title.replace(/^\s*\d+\.\s*/, '');

  return (
    <div className="panel onboarding-panel">
      <section
        className="onboarding onboarding-screen"
        aria-labelledby="onboarding-title"
        aria-describedby="onboarding-intro"
        aria-busy={creatingSample}
      >
        <div className="onboarding-shell">
          <header className="onboarding-hero">
            <div className="onboarding-hero-copy">
              <h1 id="onboarding-title">{t('onboarding.title')}</h1>
              <p id="onboarding-intro">{t('onboarding.intro')}</p>
            </div>
          </header>

          <div className="onboarding-content">
            <div className="onboarding-steps-column">
              <ol className="onboarding-steps">
                <li className="onboarding-step">
                  <span className="onboarding-step-index" aria-hidden="true">01</span>
                  <div className="onboarding-step-copy">
                    <h2>{stripStepOrdinal(t('onboarding.step1Title'))}</h2>
                    <p>{t('onboarding.step1Text')}</p>
                  </div>
                </li>
                <li className="onboarding-step">
                  <span className="onboarding-step-index" aria-hidden="true">02</span>
                  <div className="onboarding-step-copy">
                    <h2>{stripStepOrdinal(t('onboarding.step2Title'))}</h2>
                    <p>{t('onboarding.step2Text')}</p>
                  </div>
                </li>
                <li className="onboarding-step">
                  <span className="onboarding-step-index" aria-hidden="true">03</span>
                  <div className="onboarding-step-copy">
                    <h2>{stripStepOrdinal(t('onboarding.step3Title'))}</h2>
                    <p>{t('onboarding.step3Text')}</p>
                  </div>
                </li>
              </ol>
            </div>

            <aside className="onboarding-model-card" aria-labelledby="onboarding-model-title">
              <div className="onboarding-model-heading">
                <h2 id="onboarding-model-title">{t('onboarding.keylessTitle')}</h2>
              </div>
              <ul className="onboarding-paths">
                {onboardingModelPaths().map((p) => (
                  <li className="onboarding-path" key={p.id} data-model-path={p.id}>
                    <span className="onboarding-path-index" aria-hidden="true">
                      {p.id.slice(0, 2).toUpperCase()}
                    </span>
                    <div className="onboarding-path-copy">
                      <h3>{t(p.titleKey)}</h3>
                      <p>{t(p.textKey)}</p>
                    </div>
                  </li>
                ))}
              </ul>
              <p className="onboarding-hint">{t('onboarding.keyHint')}</p>
            </aside>
          </div>

          {sampleError && (
            <p className="onboarding-error error" role="alert">
              {t('common.error', { message: sampleError })}
            </p>
          )}

          <footer className="onboarding-actions">
            <div className="row onboarding-actions-primary">
              <button
                type="button"
                className="btn onboarding-create-sample"
                data-testid="onboarding-create-sample"
                disabled={creatingSample}
                onClick={onCreateSample}
              >
                {creatingSample ? t('onboarding.creatingSample') : t('onboarding.createSample')}
              </button>
              <button type="button" className="btn secondary onboarding-create-own" disabled={creatingSample} onClick={onCreateBot}>
                {t('onboarding.createOwn')}
              </button>
            </div>
            <button type="button" className="onboarding-dismiss" disabled={creatingSample} onClick={onDismiss}>
              {t('onboarding.dismiss')}
            </button>
          </footer>
        </div>
      </section>
      <span className="onboarding-status" role="status" aria-live="polite" aria-atomic="true">
        {creatingSample ? t('onboarding.creatingSample') : ''}
      </span>
    </div>
  );
}
