import { useEffect } from 'react';

export const undoToastDuration = 6000;

export interface UndoToastProps {
  readonly message: string;
  readonly onUndo: () => void;
  readonly onDismiss: () => void;
}

export function UndoToast({ message, onUndo, onDismiss }: UndoToastProps) {
  useEffect(() => {
    const timer = setTimeout(onDismiss, undoToastDuration);
    return () => {
      clearTimeout(timer);
    };
  }, [onDismiss]);
  return (
    <div role="status" className="undo-toast">
      <span>{message}</span>
      <span aria-hidden="true"> · </span>
      <button
        type="button"
        onClick={() => {
          onUndo();
          onDismiss();
        }}
      >
        Undo
      </button>
    </div>
  );
}
