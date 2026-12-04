import { useEffect } from 'react';

export const refusalToastDuration = 10000;

export interface RefusalToastProps {
  readonly message: string;
  readonly onDismiss: () => void;
}

export function RefusalToast({ message, onDismiss }: RefusalToastProps) {
  useEffect(() => {
    const timer = setTimeout(onDismiss, refusalToastDuration);
    return () => {
      clearTimeout(timer);
    };
  }, [onDismiss]);
  return (
    <div className="refusal-toast">
      <span role="alert">{message}</span>
      <button
        type="button"
        className="refusal-toast-dismiss"
        aria-label="Dismiss"
        onClick={onDismiss}
      >
        ×
      </button>
    </div>
  );
}
