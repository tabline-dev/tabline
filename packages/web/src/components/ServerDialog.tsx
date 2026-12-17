import { type ReactNode, useId } from 'react';
import { useModalPicker } from '../workbench/use-modal-picker.ts';
import { SheetGrip } from './SheetGrip.tsx';

export function ServerDialog({
  title,
  onClose,
  children,
}: {
  readonly title: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  const titleId = useId();
  const { dialogProps } = useModalPicker(onClose);
  return (
    <dialog
      {...dialogProps}
      className="picker device-dialog server-dialog"
      aria-labelledby={titleId}
    >
      <SheetGrip onClose={onClose} />
      <div className="picker-body">
        <h2 id={titleId} className="device-dialog-title">
          {title}
        </h2>
        <div className="device-dialog-form">{children}</div>
      </div>
    </dialog>
  );
}

export function DialogWait({ children }: { readonly children: string }) {
  return (
    <p role="status" className="server-dialog-wait">
      <span className="indicator indicator-spinner" aria-hidden="true" />
      {children}
    </p>
  );
}

export function DialogError({ error }: { readonly error: string | null }) {
  return error === null ? null : (
    <p role="alert" className="error">
      {error}
    </p>
  );
}
