import { useEffect, useId, useRef } from 'react';
import { useT } from '../i18n/useT';

/**
 * Shared in-app confirm modal — the replacement for `window.confirm`
 * everywhere in the renderer. The last two native dialogs (the L5
 * vault flush/discard questions in SettingsView.changeNoStorage)
 * moved here in v0.71; no renderer code calls `window.confirm` any
 * more (enforced by tests/confirm-modal.test.mjs).
 *
 * Follows the delete-bot modal in App.tsx: same backdrop/modal classes,
 * role="alertdialog", backdrop click cancels, Esc cancels. Cancel never
 * runs the action; only the confirm button does.
 */
export interface ConfirmModalProps {
  title: string;
  message: string;
  confirmLabel: string;
  /** Danger styling for the confirm button (delete/remove). Defaults to true. */
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function ConfirmModal({
  title,
  message,
  confirmLabel,
  danger = true,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  const t = useT();
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cancelButtonRef = useRef<HTMLButtonElement | null>(null);
  const onCancelRef = useRef(onCancel);
  const confirmedRef = useRef(false);

  const handleConfirm = (): void => {
    confirmedRef.current = true;
    onConfirm();
  };

  useEffect(() => {
    onCancelRef.current = onCancel;
  }, [onCancel]);

  useEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    const parentDialog = previouslyFocused?.closest<HTMLElement>('[role="dialog"], [role="alertdialog"]') ?? null;
    const dialog = dialogRef.current;

    // Confirmation is a destructive decision surface: default to Cancel.
    cancelButtonRef.current?.focus();
    if (!cancelButtonRef.current) dialog?.focus();

    const getFocusable = (): HTMLElement[] => {
      if (!dialog) return [];
      return Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'a[href]:not([tabindex="-1"]), button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) =>
        element.tabIndex >= 0 &&
        !element.matches(':disabled, [hidden], [aria-disabled="true"]') &&
        element.getClientRects().length > 0 &&
        getComputedStyle(element).visibility === 'visible' &&
        !element.closest('[inert], [aria-hidden="true"], [aria-disabled="true"]'),
      );
    };

    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        if (event.defaultPrevented) return;
        // Capture phase + stopPropagation: Esc closes only this modal,
        // never a layer underneath (e.g. the template modal behind it).
        event.stopPropagation();
        event.preventDefault();
        onCancelRef.current();
        return;
      }
      if (event.key !== 'Tab' || event.defaultPrevented) return;

      // A containing modal (if any) may already own this Tab boundary.
      const focusable = getFocusable();
      if (!dialog || focusable.length === 0) {
        event.preventDefault();
        dialog?.focus();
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

    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      if (confirmedRef.current) {
        if (parentDialog?.isConnected) parentDialog.focus();
        else document.querySelector<HTMLElement>('[data-testid="app-main-focus-target"]')?.focus();
      } else if (
        previouslyFocused?.isConnected &&
        !previouslyFocused.matches(':disabled, [hidden], [aria-disabled="true"]') &&
        previouslyFocused.getClientRects().length > 0 &&
        getComputedStyle(previouslyFocused).visibility === 'visible' &&
        !previouslyFocused.closest('[inert], [aria-hidden="true"], [aria-disabled="true"]')
      ) {
        previouslyFocused.focus();
      } else if (parentDialog?.isConnected) {
        parentDialog.focus();
      } else {
        document.querySelector<HTMLElement>('[data-testid="app-main-focus-target"]')?.focus();
      }
    };
  }, []);

  // ConfirmModal can remain mounted when a view advances to its next
  // confirmation step (for example the two-step vault flow). Each new
  // prompt must reset the post-confirm state and return initial focus to Cancel.
  useEffect(() => {
    confirmedRef.current = false;
    cancelButtonRef.current?.focus();
  }, [title, message, confirmLabel]);

  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div
        ref={dialogRef}
        className="modal"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        data-testid="confirm-modal"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id={titleId}>{title}</h2>
        <p id={descriptionId} style={{ whiteSpace: 'pre-wrap' }}>{message}</p>
        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
          <button ref={cancelButtonRef} type="button" className="btn secondary" data-testid="confirm-modal-cancel" onClick={onCancel}>
            {t('botForm.cancel')}
          </button>
          <button
            type="button"
            className={danger ? 'btn danger' : 'btn'}
            data-testid="confirm-modal-confirm"
            onClick={handleConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Pending confirm state kept by each view that uses ConfirmModal. */
export interface PendingConfirm {
  title: string;
  message: string;
  confirmLabel: string;
  /** Danger styling for the confirm button. Defaults to true (ConfirmModal's default). */
  danger?: boolean;
  onConfirm: () => void;
  /**
   * Optional action when the modal is cancelled (backdrop, Esc, Cancel
   * button). Most confirms need none — cancel only closes the modal.
   * Used when cancel itself means something, e.g. the L5 vault flow in
   * SettingsView: cancelling the second dialog saves the temporary
   * secrets instead of deleting them.
   */
  onCancel?: () => void;
}
