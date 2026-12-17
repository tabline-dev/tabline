import type { RemoteView } from '@tracker/core/types';
import { useState } from 'react';
import { connectRelay } from '../api/client.ts';
import { useAction } from '../api/use-action.ts';
import { DialogError, ServerDialog } from './ServerDialog.tsx';
import { MovedAddressWarning, TextField } from './ServerFields.tsx';

export function ConnectRelayDialog({
  currentRelay,
  onClose,
  onConnected,
}: {
  readonly currentRelay: string | null;
  readonly onClose: () => void;
  readonly onConnected: (status: RemoteView) => void;
}) {
  const [address, setAddress] = useState('');
  const [secret, setSecret] = useState('');
  const { error, pending, perform } = useAction();
  const incomplete = address.trim() === '' || secret.trim() === '';
  return (
    <ServerDialog title="Connect to a running relay" onClose={onClose}>
      <form
        className="server-form"
        aria-label="Connect to a relay"
        onSubmit={(event) => {
          event.preventDefault();
          perform(async () => {
            const status = await connectRelay(address.trim(), secret.trim());
            onConnected(status);
          });
        }}
      >
        <TextField label="Relay address" value={address} onChange={setAddress} />
        <TextField label="Enrollment secret" type="password" value={secret} onChange={setSecret} />
        <p className="muted">
          The secret is <code>RELAY_ENROLL_SECRET</code> in <code>/etc/tracker-relay/env</code> on
          the relay's server.
        </p>
        <MovedAddressWarning currentRelay={currentRelay} typed={address} />
        <DialogError error={error} />
        <div className="device-dialog-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="button-primary" disabled={pending || incomplete}>
            Connect
          </button>
        </div>
      </form>
    </ServerDialog>
  );
}
