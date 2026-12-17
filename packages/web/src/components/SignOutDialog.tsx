import { useId } from 'react';
import { signOutThisDevice } from '../api/client.ts';
import { forgetDevice } from '../api/token.ts';
import { useAction } from '../api/use-action.ts';
import { useModalPicker } from '../workbench/use-modal-picker.ts';
import { SheetGrip } from './SheetGrip.tsx';

export const signOutWaitMs = 20_000;

async function signOutInTime(): Promise<void> {
  let timer: number | undefined;
  const tooLate = new Promise<never>((_resolve, reject) => {
    timer = window.setTimeout(() => {
      reject(new Error('The board did not answer. Try again.'));
    }, signOutWaitMs);
  });
  try {
    await Promise.race([signOutThisDevice(), tooLate]);
  } finally {
    window.clearTimeout(timer);
  }
}

export function SignOutDialog({ onClose }: { readonly onClose: () => void }) {
  const titleId = useId();
  const { error, pending, perform } = useAction();
  const leave = () => {
    if (!pending) onClose();
  };
  const { dialogProps } = useModalPicker(leave);
  return (
    <dialog
      {...dialogProps}
      className="picker device-dialog sign-out-dialog"
      aria-labelledby={titleId}
      onClose={(event) => {
        if (pending) event.currentTarget.showModal();
      }}
    >
      <SheetGrip onClose={leave} />
      <div className="picker-body">
        <h2 id={titleId} className="device-dialog-title">
          Sign out of this board?
        </h2>
        <div className="device-dialog-form">
          <p>
            This device stops opening the board. To come back, ask the board's owner for a new link.
          </p>
          {error !== null && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <div className="device-dialog-actions">
            <button type="button" disabled={pending} onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="button-danger sign-out-button"
              aria-busy={pending}
              disabled={pending}
              onClick={() => {
                perform(async () => {
                  await signOutInTime();
                  forgetDevice();
                });
              }}
            >
              {pending && <span className="indicator indicator-spinner" aria-hidden="true" />}
              {pending ? 'Signing out…' : 'Sign out'}
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
