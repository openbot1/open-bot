import React, { useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { t } from './i18n';
import './styles.css';

// Renderer errors are forwarded to the main process, which applies the
// crash-report opt-in gate, redaction and local-save policy. Never show the
// raw exception message or stack in the renderer fallback.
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
    // Never throw while reporting a renderer error.
  }
}

function installRendererCrashHook(): void {
  window.addEventListener('error', (event) => {
    reportRendererError(
      typeof event.message === 'string' ? event.message : 'Unknown renderer error',
      event.error instanceof Error ? event.error.stack : undefined,
    );
  });
  window.addEventListener('unhandledrejection', (event) => {
    const reason = (event as PromiseRejectionEvent).reason;
    reportRendererError(
      reason instanceof Error ? reason.message : typeof reason === 'string' ? reason : 'Unhandled rejection',
      reason instanceof Error ? reason.stack : undefined,
    );
  });
}
installRendererCrashHook();

// Keep the static HTML fallback visible until React has committed its first
// tree. createRoot().render() is asynchronous; eager removal would flash blank.
function RemoveBootFallbackAfterCommit(): null {
  useLayoutEffect(() => {
    document.getElementById('boot-fallback')?.remove();
  }, []);
  return null;
}

interface RendererErrorBoundaryState {
  hasError: boolean;
}

class RendererErrorBoundary extends React.Component<React.PropsWithChildren, RendererErrorBoundaryState> {
  state: RendererErrorBoundaryState = { hasError: false };
  private fallbackRef = React.createRef<HTMLElement>();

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
    if (this.state.hasError) {
      this.fallbackRef.current?.focus();
    }
  }

  componentDidUpdate(
    _previousProps: Readonly<React.PropsWithChildren>,
    previousState: Readonly<RendererErrorBoundaryState>,
  ): void {
    if (!previousState.hasError && this.state.hasError) {
      this.fallbackRef.current?.focus();
    }
  }

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <main
          ref={this.fallbackRef}
          className="renderer-error-screen"
          tabIndex={-1}
        >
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

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error(t('app.rootMissing'));
createRoot(rootEl).render(
  <React.StrictMode>
    <RemoveBootFallbackAfterCommit />
    <RendererErrorBoundary>
      <App />
    </RendererErrorBoundary>
  </React.StrictMode>,
);
