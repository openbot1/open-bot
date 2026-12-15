import React, { useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import RendererErrorBoundary from './components/RendererErrorBoundary';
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
