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
