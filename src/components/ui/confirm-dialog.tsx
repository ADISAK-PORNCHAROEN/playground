import { useEffect, useId, useRef } from "react";

type ConfirmDialogProps = {
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel: string;
  onCancel: () => void;
  onConfirm: () => void;
} & (
  | { alternativeLabel: string; onAlternative: () => void }
  | { alternativeLabel?: never; onAlternative?: never }
);

export function ConfirmDialog({ title, description, confirmLabel, cancelLabel, onCancel, onConfirm, alternativeLabel, onAlternative }: ConfirmDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => { if (element?.open) element.close(); };
  }, []);

  return (
    <dialog ref={dialog} className="confirm-dialog" aria-labelledby={titleId} aria-describedby={descriptionId} onCancel={(event) => { event.preventDefault(); onCancel(); }}>
      <h2 id={titleId}>{title}</h2>
      <p id={descriptionId}>{description}</p>
      <div className="confirm-dialog-actions">
        <button type="button" onClick={onCancel} autoFocus>{cancelLabel}</button>
        {alternativeLabel && onAlternative && <button type="button" onClick={onAlternative}>{alternativeLabel}</button>}
        <button type="button" className="confirm-dialog-primary" onClick={onConfirm}>{confirmLabel}</button>
      </div>
    </dialog>
  );
}
