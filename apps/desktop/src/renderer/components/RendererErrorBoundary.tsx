import { Component, type ReactNode } from 'react';
import { t } from '../i18n';

interface RendererErrorBoundaryProps {
  children: ReactNode;
}

interface RendererErrorBoundaryState {
  failed: boolean;
}

/**
 * Prevent a render/lifecycle exception in the React tree from leaving the
 * Electron renderer as a blank window. The fallback deliberately omits the
 * exception text because it can contain local paths or user data.
 */
export default class RendererErrorBoundary extends Component<
  RendererErrorBoundaryProps,
  RendererErrorBoundaryState
> {
  state: RendererErrorBoundaryState = { failed: false };

  static getDerivedStateFromError(): RendererErrorBoundaryState {
    return { failed: true };
  }

  componentDidCatch(error: Error): void {
    // Error boundaries do not trigger window's uncaught-error event. Forward
    // the same minimal payload as the global renderer hook; main owns the
    // crash-report opt-in gate, redaction, and local persistence.
    try {
      const api = (
        window as unknown as {
          openBot?: {
            reportRendererError?: (input: { message: string; stack?: string }) => Promise<unknown>;
          };
        }
      ).openBot;
      const report = api?.reportRendererError?.({
        message: error.message || 'Renderer render failed',
        ...(error.stack ? { stack: error.stack } : {}),
      });
      void report?.catch(() => undefined);
    } catch {
      // A reporting failure must never break the recovery UI.
    }
  }

  render(): ReactNode {
    if (this.state.failed) {
      return (
        <main
          role="alert"
          aria-labelledby="renderer-error-title"
          style={{
            minHeight: '100vh',
            display: 'grid',
            placeContent: 'center',
            gap: '12px',
            padding: '32px',
            background: 'var(--bg)',
            color: 'var(--text)',
          }}
        >
          <section style={{ maxWidth: '520px' }}>
            <h1 id="renderer-error-title">{t('renderer.error.title')}</h1>
            <p style={{ color: 'var(--text-dim)', lineHeight: 1.5 }}>
              {t('renderer.error.message')}
            </p>
            <button className="btn" type="button" onClick={() => window.location.reload()}>
              {t('renderer.error.reload')}
            </button>
          </section>
        </main>
      );
    }

    return this.props.children;
  }
}
