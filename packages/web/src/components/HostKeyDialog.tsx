import type { HostKeyOffer } from '@tracker/core/types';
import { useEffect, useRef, useState } from 'react';
import { confirmHostKey, fetchHostKey } from '../api/client.ts';
import { useAction } from '../api/use-action.ts';
import { DialogError, DialogWait, ServerDialog } from './ServerDialog.tsx';

const hostKeyFiles: Readonly<Record<string, string>> = {
  'ssh-ed25519': 'ssh_host_ed25519_key.pub',
  'ssh-rsa': 'ssh_host_rsa_key.pub',
};

function hostKeyFileOf(type: string): string {
  return (
    hostKeyFiles[type] ??
    (type.startsWith('ecdsa-') ? 'ssh_host_ecdsa_key.pub' : 'ssh_host_*_key.pub')
  );
}

export function HostKeyDialog({
  host,
  onClose,
  onTrusted,
}: {
  readonly host: string;
  readonly onClose: () => void;
  readonly onTrusted: () => Promise<unknown>;
}) {
  const [offer, setOffer] = useState<HostKeyOffer | null>(null);
  const { error, pending, perform } = useAction();
  const dismiss = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    perform(async () => {
      setOffer(await fetchHostKey());
    });
  }, [perform]);
  useEffect(() => {
    if (offer !== null) dismiss.current?.focus();
  }, [offer]);
  const unchanged = offer !== null && offer.previous?.fingerprint === offer.fingerprint;
  const trust = (fingerprint: string) => {
    perform(async () => {
      await confirmHostKey(fingerprint);
      await onTrusted();
      onClose();
    });
  };
  return (
    <ServerDialog
      title={unchanged ? 'The host key has not changed' : 'Confirm the host key'}
      onClose={onClose}
    >
      {offer === null && pending && <DialogWait>{`Reading the host key of ${host}…`}</DialogWait>}
      {offer !== null && (
        <>
          <p>
            {unchanged
              ? `${host} still has the ${offer.type} key you trust:`
              : `${host} presented this ${offer.type} host key:`}
          </p>
          <p className="server-fingerprint">{offer.fingerprint}</p>
          {!unchanged && <KeyAdvice offer={offer} />}
        </>
      )}
      <DialogError error={error} />
      <div className="device-dialog-actions">
        <button ref={dismiss} type="button" onClick={onClose}>
          {offer === null || unchanged ? 'Close' : 'Cancel'}
        </button>
        {offer !== null && !unchanged && (
          <button
            type="button"
            className="button-primary"
            disabled={pending}
            onClick={() => {
              trust(offer.fingerprint);
            }}
          >
            Trust this key
          </button>
        )}
      </div>
    </ServerDialog>
  );
}

function KeyAdvice({ offer }: { readonly offer: HostKeyOffer }) {
  return (
    <>
      {offer.previous !== null && (
        <p role="alert" className="error">
          {`This is not the key you confirmed before (${offer.previous.fingerprint}). Someone may be intercepting the connection, or the server was reinstalled. Trust the new key only if you know why it changed.`}
        </p>
      )}
      <p className="muted">
        Compare it with the server's own fingerprint, for example the output of{' '}
        <code>{`ssh-keygen -lf /etc/ssh/${hostKeyFileOf(offer.type)}`}</code> on its console, before
        you trust it.
      </p>
    </>
  );
}
