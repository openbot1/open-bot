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

  return (
    <div className="panel onboarding-panel">
      <section
        className="onboarding-screen"
        aria-labelledby="onboarding-title"
        aria-describedby="onboarding-intro"
        aria-busy={creatingSample}
      >
        <div className="onboarding-shell">
          <header className="onboarding-hero">
            <div className="onboarding-kicker">
              <span className="onboarding-kicker-dot" aria-hidden="true" />
              <span>OPEN BOT / FIRST RUN</span>
            </div>
            <div className="onboarding-hero-copy">
              <h1 id="onboarding-title">{t('onboarding.title')}</h1>
              <p id="onboarding-intro">{t('onboarding.intro')}</p>
            </div>
          </header>

          <div className="onboarding-content">
            <div className="onboarding-steps-column">
              <div className="onboarding-section-heading">
                <span className="onboarding-eyebrow">01 — 03</span>
                <h2>{t('onboarding.step1Title').replace(/^1\.\s*/, '')}</h2>
              </div>
              <ol className="onboarding-steps">
                <li className="onboarding-step">
                  <span className="onboarding-step-index" aria-hidden="true">01</span>
                  <div className="onboarding-step-copy">
                    <h3>{t('onboarding.step1Title').replace(/^1\.\s*/, '')}</h3>
                    <p>{t('onboarding.step1Text')}</p>
                  </div>
                </li>
                <li className="onboarding-step">
                  <span className="onboarding-step-index" aria-hidden="true">02</span>
                  <div className="onboarding-step-copy">
                    <h3>{t('onboarding.step2Title').replace(/^2\.\s*/, '')}</h3>
                    <p>{t('onboarding.step2Text')}</p>
                  </div>
                </li>
                <li className="onboarding-step">
                  <span className="onboarding-step-index" aria-hidden="true">03</span>
                  <div className="onboarding-step-copy">
                    <h3>{t('onboarding.step3Title').replace(/^3\.\s*/, '')}</h3>
                    <p>{t('onboarding.step3Text')}</p>
                  </div>
                </li>
              </ol>
            </div>

            <aside className="onboarding-model-card" aria-labelledby="onboarding-model-title">
              <div className="onboarding-model-heading">
                <span className="onboarding-model-mark" aria-hidden="true">AI</span>
                <div>
                  <span className="onboarding-eyebrow">MODEL OPTIONS</span>
                  <h2 id="onboarding-model-title">{t('onboarding.keylessTitle')}</h2>
                </div>
              </div>
              <ul className="onboarding-paths">
                {onboardingModelPaths().map((path, index) => (
                  <li className="onboarding-path" key={path.id} data-model-path={path.id}>
                    <span className="onboarding-path-index" aria-hidden="true">
                      {String(index + 1).padStart(2, '0')}
                    </span>
                    <div className="onboarding-path-copy">
                      <h3>{t(path.titleKey)}</h3>
                      <p>{t(path.textKey)}</p>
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
            <div className="onboarding-actions-primary">
              <button
                type="button"
                className="btn onboarding-create-sample"
                disabled={creatingSample}
                onClick={onCreateSample}
              >
                <span aria-live="polite" aria-atomic="true">
                  {creatingSample ? t('onboarding.creatingSample') : t('onboarding.createSample')}
                </span>
                <span className="onboarding-action-arrow" aria-hidden="true">→</span>
              </button>
              <button type="button" className="btn secondary onboarding-create-own" onClick={onCreateBot}>
                {t('onboarding.createOwn')}
              </button>
            </div>
            <button type="button" className="onboarding-dismiss" onClick={onDismiss}>
              {t('onboarding.dismiss')}
            </button>
          </footer>
        </div>
      </section>
    </div>
  );
}
