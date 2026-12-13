/**
 * Resolve a renderer-requested link for the operating-system browser.
 *
 * Electron popups must never load untrusted web content inside an app window:
 * the system browser is the only supported destination for external links.
 */
export function resolveExternalHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 8192) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (!url.hostname || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}
export interface ExternalWindowOpenDetails {
  url: unknown;
}

export type ExternalUrlOpener = (url: string) => void | Promise<unknown>;

/**
 * Always deny Electron child windows. Valid external HTTP(S) URLs are handed
 * to the injected system-browser opener; invalid schemes are inert.
 */
export function handleExternalWindowOpen(
  details: ExternalWindowOpenDetails,
  openExternal: ExternalUrlOpener,
  onOpenFailure: () => void,
): { action: 'deny' } {
  const externalUrl = resolveExternalHttpUrl(details.url);
  if (externalUrl) {
    const reportFailure = () => {
      try {
        onOpenFailure();
      } catch {
        // Reporting must never change the popup denial decision.
      }
    };
    try {
      void Promise.resolve(openExternal(externalUrl)).catch(reportFailure);
    } catch {
      reportFailure();
    }
  }
  return { action: 'deny' };
}


/**
 * Keep navigation in the current app document. The packaged app may retain
 * its own file URL (including a hash change); development may stay on the
 * explicitly configured Vite origin. All other top-level destinations leave
 * the application window or are denied.
 */
export function isAllowedMainFrameNavigation(
  currentRaw: string,
  targetRaw: string,
  isDevelopment: boolean,
): boolean {
  if (typeof currentRaw !== 'string' || typeof targetRaw !== 'string') return false;
  try {
    const current = new URL(currentRaw);
    const target = new URL(targetRaw);
    if (current.protocol === 'file:' && target.protocol === 'file:') {
      return current.pathname === target.pathname && current.search === target.search;
    }
    return isDevelopment &&
      current.protocol === 'http:' &&
      current.hostname === 'localhost' &&
      current.port === '5173' &&
      target.origin === current.origin;
  } catch {
    return false;
  }
}

/**
 * Prevent every untrusted top-level navigation. Valid credential-free HTTP(S)
 * URLs are handed to the OS browser; unsupported schemes stay inside the deny
 * path. This complements the child-window policy without allowing an app
 * BrowserWindow to become a general-purpose web browser.
 */
export function handleExternalMainFrameNavigation(
  details: ExternalWindowOpenDetails,
  preventNavigation: () => void,
  openExternal: ExternalUrlOpener,
  onOpenFailure: () => void,
): void {
  preventNavigation();
  const externalUrl = resolveExternalHttpUrl(details.url);
  if (!externalUrl) return;

  const reportFailure = () => {
    try {
      onOpenFailure();
    } catch {
      // Reporting must never change the navigation denial decision.
    }
  };
  try {
    void Promise.resolve(openExternal(externalUrl)).catch(reportFailure);
  } catch {
    reportFailure();
  }
}
