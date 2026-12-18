/**
 * Shared handler body for renderer crash-report IPC.
 *
 * The main process registers this through registerMainWindowIpcHandler,
 * which enforces primary-window sender validation. Keeping payload bounds,
 * opt-in collector delegation, and response shaping here lets the Electron
 * integration test exercise the same code used by production main.ts.
 */

export interface RendererCrashReportCollector {
  captureRendererError(input: { message: string; stack?: string }): { id: string } | null;
}

export interface RendererCrashReportIpcResult {
  saved: boolean;
  id?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Validate and bound an untrusted renderer payload before collector use. */
export function handleRendererCrashReport(
  payload: unknown,
  collector: RendererCrashReportCollector,
): RendererCrashReportIpcResult {
  const messageValue = isRecord(payload) ? payload['message'] : undefined;
  const stackValue = isRecord(payload) ? payload['stack'] : undefined;
  const message = typeof messageValue === 'string' ? messageValue.slice(0, 65536) : '';
  const stack = typeof stackValue === 'string' ? stackValue.slice(0, 65536) : undefined;
  if (message.trim() === '') return { saved: false };

  const report = collector.captureRendererError({
    message,
    ...(stack ? { stack } : {}),
  });
  return { saved: report !== null, ...(report ? { id: report.id } : {}) };
}
