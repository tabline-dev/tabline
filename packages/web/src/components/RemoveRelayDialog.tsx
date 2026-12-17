import type { RelayJob } from '@tracker/core/types';
import { useState } from 'react';
import { removeRelay } from '../api/client.ts';
import { useAction } from '../api/use-action.ts';
import { DialogError, ServerDialog } from './ServerDialog.tsx';

export function RemoveRelayDialog({
  host,
  onClose,
  onStarted,
}: {
  readonly host: string;
  readonly onClose: () => void;
  readonly onStarted: (job: RelayJob) => void;
}) {
  const [purge, setPurge] = useState(false);
  const { error, pending, perform } = useAction();
  return (
    <ServerDialog title={`Remove the relay from ${host}?`} onClose={onClose}>
      <p>
        Remote access through it stops. Its settings and state stay on the server unless you also
        remove the certificate.
      </p>
      <label className="settings-check">
        <input
          type="checkbox"
          checked={purge}
          onChange={(event) => {
            setPurge(event.target.checked);
          }}
        />
        Also remove the certificate
      </label>
      <DialogError error={error} />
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
              onStarted(await removeRelay(purge));
              onClose();
            });
          }}
        >
          Remove
        </button>
      </div>
    </ServerDialog>
  );
}
