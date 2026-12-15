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

/** Mail links are supported by the Markdown renderer and leave the app via
 * the OS mail handler. Keep this scheme narrow: no authority/host, credentials,
 * control characters, or an entirely empty mailto target. */
export function resolveExternalMailtoUrl(raw: unknown): string | null {
  if (
    typeof raw !== 'string' ||
    raw.length === 0 ||
    raw.length > 8192 ||
    /[\x00-\x1f\x7f]/.test(raw)
  ) return null;
  try {
    // Reject encoded CR/LF and other control bytes too; a mail handler may
    // decode recipient/header fields after the URL leaves the application.
    const decoded = decodeURIComponent(raw);
    // Reject control bytes even when wrapped in repeated percent-encoding.
    // The OS mail handler may perform another URI-decoding pass after IPC.
    if (
      /[\x00-\x1f\x7f]/.test(decoded) ||
      /%(?:25)*(?:0[0-9a-f]|1[0-9a-f]|7f)/i.test(raw)
    ) return null;
    const url = new URL(raw);
    if (url.protocol !== 'mailto:') return null;
    if (url.hostname || url.username || url.password || url.port) return null;
    if (!url.pathname && !url.search) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** Only schemes supported by the renderer's safe Markdown-link contract. */
export function resolveExternalLink(raw: unknown): string | null {
  return resolveExternalHttpUrl(raw) ?? resolveExternalMailtoUrl(raw);
}
export interface ExternalWindowOpenDetails {
  url: unknown;
}

export type ExternalUrlOpener = (url: string) => void | Promise<unknown>;

/**
 * Always deny Electron child windows. Valid HTTP(S) and mailto URLs are handed
 * to the injected system-browser opener; invalid schemes are inert.
 */
export function handleExternalWindowOpen(
  details: ExternalWindowOpenDetails,
  openExternal: ExternalUrlOpener,
  onOpenFailure: () => void,
): { action: 'deny' } {
  const externalUrl = resolveExternalLink(details.url);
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
 * Permit only the app's own main-frame document to remain in the Electron
 * window. Query/hash changes are allowed; protocol, origin and pathname
 * must still match the exact trusted entry URL.
 */
export function isTrustedMainWindowNavigation(raw: unknown, trustedEntryUrl: string): boolean {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 8192) return false;
  try {
    const candidate = new URL(raw);
    const trusted = new URL(trustedEntryUrl);
    if (candidate.protocol !== trusted.protocol) return false;
    if (candidate.username || candidate.password || trusted.username || trusted.password) return false;
    if (trusted.protocol === 'file:') {
      // Compare the host as well as the path so a UNC file://host/... URL
      // cannot masquerade as the local packaged renderer entrypoint.
      return candidate.hostname === trusted.hostname &&
        candidate.pathname === trusted.pathname;
    }
    return candidate.origin === trusted.origin && candidate.pathname === trusted.pathname;
  } catch {
    return false;
  }
}
