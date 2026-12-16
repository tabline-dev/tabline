import type { RemoteView } from '@tracker/core/types';
import { useState } from 'react';
import { connectRelay } from '../api/client.ts';
import { useAction } from '../api/use-action.ts';
import { RemoteBlock, remoteBlockIcons } from './RemoteTab.tsx';
import { MovedAddressWarning, TextField } from './ServerFields.tsx';

export function RunningRelayBlock({
  currentRelay,
  disabled,
  onConnected,
}: {
  readonly currentRelay: string | null;
  readonly disabled: boolean;
  readonly onConnected: (status: RemoteView) => void;
}) {
  const [open, setOpen] = useState(false);
  const [address, setAddress] = useState('');
  const [secret, setSecret] = useState('');
  const { error, pending, perform } = useAction();
  const incomplete = address.trim() === '' || secret.trim() === '';
  return (
    <RemoteBlock
      title={currentRelay === null ? 'Already run a relay?' : 'Use another relay'}
      icon={remoteBlockIcons.connection}
      actions={
        !open && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              setOpen(true);
            }}
          >
            Enter its address
          </button>
        )
      }
    >
      {open && (
        <form
          className="server-form remote-relay-form"
          aria-label="Connect to a relay"
          onSubmit={(event) => {
            event.preventDefault();
            perform(async () => {
              const status = await connectRelay(address.trim(), secret.trim());
              setSecret('');
              setOpen(false);
              onConnected(status);
            });
          }}
        >
          <TextField label="Relay address" value={address} onChange={setAddress} />
          <TextField
            label="Enrollment secret"
            type="password"
            value={secret}
            onChange={setSecret}
          />
          <p className="muted">
            The secret is <code>RELAY_ENROLL_SECRET</code> in <code>/etc/tracker-relay/env</code> on
            the relay's server.
          </p>
          <MovedAddressWarning currentRelay={currentRelay} typed={address} />
          {error !== null && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <div className="server-actions">
            <button type="submit" disabled={disabled || pending || incomplete}>
              Connect
            </button>
            <button
              type="button"
              onClick={() => {
                setSecret('');
                setOpen(false);
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </RemoteBlock>
  );
}
