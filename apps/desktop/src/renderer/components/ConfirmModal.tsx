import { useId } from 'react';
import { useT } from '../i18n/useT';
import { useModalFocus } from './useModalFocus';

/**
 * Shared in-app confirm modal — the replacement for `window.confirm`
 * throughout the renderer.
 *
 * The shared modal focus lifecycle ensures only the topmost confirmation
 * owns keyboard focus and restores the invoking control when the dialog
 * closes. Visible title and message nodes provide the alertdialog name
 * and description to assistive technology.
 */
export interface ConfirmModalProps {
  title: string;
  message: string;
  confirmLabel: string;
  /** Danger styling for the confirm button (delete/remove). Defaults to true. */
  danger?: boolean;
  /** Focus a stable workspace destination when Confirm removes the invoking control. */
  focusFallbackOnConfirm?: boolean;
  /** Stable view-local target used when the invoking control is removed. */
  fallbackTestId?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function ConfirmModal({
  title,
  message,
  confirmLabel,
  danger = true,
  focusFallbackOnConfirm = false,
  fallbackTestId = 'workspace-new-agent',
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  const t = useT();
  const titleId = useId();
  const messageId = useId();
  const { dialogRef, focusFallbackOnClose } = useModalFocus({
    fallbackTestId,
    initialFocusTestId: 'confirm-modal-cancel',
    onEscape: onCancel,
  });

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
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id={titleId}>{title}</h2>
        <p id={messageId} style={{ whiteSpace: 'pre-wrap' }}>{message}</p>
        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
          <button className="btn secondary" autoFocus data-testid="confirm-modal-cancel" onClick={onCancel}>
            {t('botForm.cancel')}
          </button>
          <button
            className={danger ? 'btn danger' : 'btn'}
            data-testid="confirm-modal-confirm"
            onClick={() => {
              if (focusFallbackOnConfirm) focusFallbackOnClose();
              onConfirm();
            }}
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
   * SettingsView: cancelling the second dialog saves the temporary secrets
   * instead of deleting them.
   */
  onCancel?: () => void;
}
