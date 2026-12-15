import { Component, type ReactNode } from 'react';
import { t } from '../i18n';

interface RendererErrorBoundaryProps {
  children: ReactNode;
}

interface RendererErrorBoundaryState {
  hasError: boolean;
}

function reportRendererError(message: string, stack?: string): void {
  try {
    const api = (window as unknown as {
      openBot?: {
        reportRendererError?: (input: { message: string; stack?: string }) => Promise<unknown>;
      };
    }).openBot;
    const pending = api?.reportRendererError?.({
      message,
      ...(stack ? { stack } : {}),
    });
    if (pending) void pending.catch(() => undefined);
  } catch {
    // Reporting must never break the recovery UI.
  }
}

/**
 * Keep fatal render/lifecycle errors from leaving the Electron renderer blank.
 * The visible fallback is intentionally generic; raw exception details are
 * sent only through the main-process opt-in/redaction boundary.
 */
export default class RendererErrorBoundary extends Component<
  RendererErrorBoundaryProps,
  RendererErrorBoundaryState
> {
  state: RendererErrorBoundaryState = { hasError: false };
  private fallbackRef = this.createFallbackRef();

  private createFallbackRef() {
    return { current: null as HTMLElement | null };
  }

  static getDerivedStateFromError(): RendererErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error): void {
    reportRendererError(
      error instanceof Error ? error.message : 'Unknown renderer render error',
      error instanceof Error ? error.stack : undefined,
    );
  }

  componentDidMount(): void {
    // The first render can fail before componentDidUpdate ever runs.
    if (this.state.hasError) this.fallbackRef.current?.focus();
  }

  componentDidUpdate(
    _previousProps: Readonly<RendererErrorBoundaryProps>,
    previousState: Readonly<RendererErrorBoundaryState>,
  ): void {
    if (!previousState.hasError && this.state.hasError) {
      this.fallbackRef.current?.focus();
    }
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <main ref={this.fallbackRef} className="renderer-error-screen" tabIndex={-1}>
          <section className="renderer-error-card">
            <div role="alert" aria-labelledby="renderer-error-title">
              <h1 id="renderer-error-title">{t('app.rendererErrorTitle')}</h1>
              <p>{t('app.rendererErrorDescription')}</p>
            </div>
            <button className="btn" type="button" onClick={() => window.location.reload()}>
              {t('app.rendererErrorReload')}
            </button>
          </section>
        </main>
      );
    }
    return this.props.children;
  }
}
