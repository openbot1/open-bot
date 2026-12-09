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
  const messageId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const onCancelRef = useRef(onCancel);

  useEffect(() => {
    onCancelRef.current = onCancel;
  }, [onCancel]);

  useEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    cancelRef.current?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // Capture phase + stopPropagation: Esc closes only this modal,
        // never a layer underneath (e.g. the template modal behind it).
        e.stopPropagation();
        e.preventDefault();
        onCancelRef.current();
        return;
      }
      if (e.key !== 'Tab') return;

      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (focusable.length === 0) {
        e.preventDefault();
        dialog.focus();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || !dialog.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !dialog.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      if (previouslyFocused?.isConnected) previouslyFocused.focus();
    };
  }, []);

  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div
        ref={dialogRef}
        className="modal"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={messageId}
        data-testid="confirm-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id={titleId}>{title}</h2>
        <p id={messageId} style={{ whiteSpace: 'pre-wrap' }}>{message}</p>
        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
          <button
            ref={cancelRef}
            className="btn secondary"
            data-testid="confirm-modal-cancel"
            onClick={onCancel}
          >
            {t('botForm.cancel')}
          </button>
          <button
            className={danger ? 'btn danger' : 'btn'}
            data-testid="confirm-modal-confirm"
            onClick={onConfirm}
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
