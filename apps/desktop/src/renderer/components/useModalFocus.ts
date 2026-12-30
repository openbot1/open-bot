import { useEffect, useRef } from 'react';

// Later-mounted modal dialogs are layered above earlier dialogs. Only the
// topmost dialog may consume keyboard events or restore focus on teardown.
const activeModalStack: HTMLElement[] = [];

export interface ModalFocusOptions {
  fallbackTestId: string;
  onEscape: () => void;
  /** Optional control to receive focus as soon as this dialog mounts. */
  initialFocusTestId?: string;
  /** Opener captured before an asynchronous action (for example, native file import). */
  opener?: HTMLElement | null;
  /** Reopen a disclosure containing the opener before restoring focus. */
  reopenOpenerDisclosure?: boolean;
}

/** Contain keyboard focus in a modal and restore it to a still-usable target. */
export function useModalFocus<T extends HTMLElement = HTMLDivElement>({
  fallbackTestId,
  onEscape,
  initialFocusTestId,
  opener,
  reopenOpenerDisclosure = false,
}: ModalFocusOptions) {
  const dialogRef = useRef<T | null>(null);
  const openerRef = useRef<HTMLElement | null>(
    opener ?? (
      typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null
    ),
  );
  const forceFallbackRef = useRef(false);
  const onEscapeRef = useRef(onEscape);
  onEscapeRef.current = onEscape;

  const focusFallbackOnClose = (): void => {
    forceFallbackRef.current = true;
  };

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;

    // A StrictMode effect replay must not leave duplicate stack entries.
    const previousIndex = activeModalStack.indexOf(dialog);
    if (previousIndex !== -1) activeModalStack.splice(previousIndex, 1);
    activeModalStack.push(dialog);
    const isTopmost = (): boolean => {
      if (activeModalStack[activeModalStack.length - 1] !== dialog) return false;
      // A nested dialog may use a different focus hook (for example the
      // shared ConfirmModal). Its active element identifies the real owner.
      const active = document.activeElement;
      const focusedDialog = active instanceof HTMLElement
        ? active.closest<HTMLElement>('[role="dialog"], [role="alertdialog"]')
        : null;
      return !focusedDialog || focusedDialog === dialog;
    };

    const canReceiveFocus = (element: HTMLElement | null): element is HTMLElement => {
      if (!element || !element.isConnected) return false;
      if (
        element === document.body ||
        element === document.documentElement ||
        element.matches(':disabled, [hidden], [aria-disabled="true"]')
      ) return false;
      if (element.getClientRects().length === 0) return false;
      if (getComputedStyle(element).visibility !== 'visible') return false;
      if (element.closest('[inert], [aria-hidden="true"], [aria-disabled="true"]')) return false;
      return true;
    };

    const getFocusable = (): HTMLElement[] => {
      const selector = [
        'a[href]', 'area[href]', 'button:not([disabled])',
        'input:not([disabled]):not([type="hidden"])', 'select:not([disabled])',
        'textarea:not([disabled])', '[contenteditable="true"]',
        '[tabindex]:not([tabindex="-1"])',
      ].join(', ');
      return Array.from(dialog.querySelectorAll<HTMLElement>(selector))
        .filter((element) => element.tabIndex >= 0 && canReceiveFocus(element));
    };

    const initialFocus = initialFocusTestId
      ? Array.from(dialog.querySelectorAll<HTMLElement>('[data-testid]'))
        .find((element) => element.dataset.testid === initialFocusTestId) ?? null
      : null;
    if (canReceiveFocus(initialFocus)) initialFocus.focus();
    else dialog.focus();

    const onKeyDown = (event: KeyboardEvent): void => {
      // Document bubbling runs after target/React handlers, so an owner can
      // prevent Tab before this hook decides whether to trap it.
      if (!isTopmost() || event.defaultPrevented) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        onEscapeRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = getFocusable();
      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === dialog || !dialog.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || active === dialog || !dialog.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      const wasTopmost = isTopmost();
      const stackIndex = activeModalStack.lastIndexOf(dialog);
      if (stackIndex !== -1) activeModalStack.splice(stackIndex, 1);
      // Removing a background dialog must not steal focus from an active child.
      if (!wasTopmost) return;

      const opener = openerRef.current;
      if (reopenOpenerDisclosure) {
        const disclosure = opener?.closest<HTMLDetailsElement>('details.workspace-agent-actions');
        if (disclosure && !disclosure.open) disclosure.open = true;
      }
      if (!forceFallbackRef.current && canReceiveFocus(opener)) {
        opener.focus();
        if (document.activeElement === opener) return;
      }
      // A nested confirmation may outlive the control that opened it.
      // Prefer its still-mounted parent dialog so focus never escapes the modal layer.
      const parentDialog = dialog.parentElement?.closest<HTMLElement>(
        '[role="dialog"], [role="alertdialog"]',
      ) ?? null;
      if (canReceiveFocus(parentDialog)) {
        parentDialog.focus();
        if (document.activeElement === parentDialog) return;
      }
      const fallback = Array.from(document.querySelectorAll<HTMLElement>('[data-testid]'))
        .find((element) => element.dataset.testid === fallbackTestId) ?? null;
      if (canReceiveFocus(fallback)) fallback.focus();
    };
  }, [fallbackTestId, initialFocusTestId, reopenOpenerDisclosure]);

  return { dialogRef, focusFallbackOnClose };
}
