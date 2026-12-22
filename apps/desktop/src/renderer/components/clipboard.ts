/**
 * Renderer clipboard helper.
 *
 * Chromium's async clipboard API can reject when an Electron window does not
 * currently hold focus. The selection fallback keeps copy actions useful in
 * multi-window desktop sessions while still reporting failure honestly.
 */
export async function copyTextToClipboard(value: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // Fall through to the selection-based fallback below.
  }

  let textarea: HTMLTextAreaElement | undefined;
  let activeBeforeFallback: HTMLElement | null = null;
  try {
    // execCommand focuses the temporary textarea; restore the user's current
    // focus target after it is removed so keyboard users do not lose position.
    activeBeforeFallback = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    textarea = document.createElement('textarea');
    textarea.value = value;
    textarea.setAttribute('readonly', '');
    textarea.setAttribute('aria-hidden', 'true');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    textarea.style.left = '-10000px';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, textarea.value.length);
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    textarea?.remove();
    if (activeBeforeFallback?.isConnected) {
      activeBeforeFallback.focus({ preventScroll: true });
    }
  }
}
