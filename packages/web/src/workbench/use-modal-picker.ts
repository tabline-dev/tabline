import {
  type KeyboardEvent,
  type MouseEvent,
  type RefObject,
  type SyntheticEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

export interface ModalPickerDialogProps {
  readonly ref: RefObject<HTMLDialogElement | null>;
  readonly onKeyDown: (event: KeyboardEvent<HTMLDialogElement>) => void;
  readonly onCancel: (event: SyntheticEvent<HTMLDialogElement>) => void;
  readonly onClick: (event: MouseEvent<HTMLDialogElement>) => void;
}

export interface ModalPicker {
  readonly attachField: (element: HTMLInputElement | null) => void;
  readonly dialogProps: ModalPickerDialogProps;
}

const openerOfDialog = new WeakMap<HTMLDialogElement, HTMLElement | null>();

function openerOfFocus(): HTMLElement | null {
  const focused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const enclosingDialog = focused?.closest('dialog');
  if (enclosingDialog === null || enclosingDialog === undefined) return focused;
  return openerOfDialog.has(enclosingDialog)
    ? (openerOfDialog.get(enclosingDialog) ?? null)
    : focused;
}

export function useModalPicker(onClose: () => void): ModalPicker {
  const [opener] = useState(openerOfFocus);
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const element = dialog.current;
    if (element === null) return;
    openerOfDialog.set(element, opener);
    if (typeof element.showModal === 'function') element.showModal();
    else element.setAttribute('open', '');
    field.current?.focus();
    return () => {
      openerOfDialog.delete(element);
      if (element.open && typeof element.close === 'function') element.close();
      opener?.focus();
    };
  }, [opener]);

  const attachField = useCallback((element: HTMLInputElement | null) => {
    field.current = element;
    element?.focus();
  }, []);

  return {
    attachField,
    dialogProps: {
      ref: dialog,
      onKeyDown: (event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        onClose();
      },
      onCancel: (event) => {
        event.preventDefault();
        onClose();
      },
      onClick: (event) => {
        if (event.target === event.currentTarget) onClose();
      },
    },
  };
}
