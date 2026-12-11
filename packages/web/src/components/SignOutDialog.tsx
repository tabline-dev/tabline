import { useId } from 'react';
import { signOutThisDevice } from '../api/client.ts';
import { forgetDevice } from '../api/token.ts';
import { useAction } from '../api/use-action.ts';
import { useModalPicker } from '../workbench/use-modal-picker.ts';

export function SignOutDialog({ onClose }: { readonly onClose: () => void }) {
  const { dialogProps } = useModalPicker(onClose);
  const titleId = useId();
  const { error, pending, perform } = useAction();
  return (
    <dialog
      {...dialogProps}
      className="picker device-dialog sign-out-dialog"
      aria-labelledby={titleId}
    >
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
            <button type="button" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="button-danger"
              disabled={pending}
              onClick={() => {
                perform(async () => {
                  await signOutThisDevice();
                  forgetDevice();
                });
              }}
            >
              Sign out
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
