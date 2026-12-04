import type { RemoteView, TunnelState } from '@tracker/core/types';
import { useCallback, useEffect, useState } from 'react';
import { getRemoteStatus, setRemoteEnabled } from '../api/client.ts';
import { messageOf, useAction } from '../api/use-action.ts';
import { RelayServerReadOnly, RelayServerSetting } from './RelayServerSetting.tsx';
import { RemoteDevices } from './RemoteDevices.tsx';
import { Switch } from './Switch.tsx';

export const remotePollMs = 3000;

const tunnelLabels: Readonly<Record<TunnelState, string>> = {
  off: 'Off',
  connecting: 'Connecting…',
  connected: 'Connected',
  reconnecting: 'Reconnecting…',
};

function useRemoteStatus() {
  const [status, setStatus] = useState<RemoteView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [generation, setGeneration] = useState(0);
  useEffect(() => {
    let active = true;
    const load = () => {
      getRemoteStatus().then(
        (loaded) => {
          if (!active) return;
          setStatus(loaded);
          setLoadError(null);
        },
        (error: unknown) => {
          if (active) setLoadError(messageOf(error));
        },
      );
    };
    load();
    const timer = setInterval(load, remotePollMs);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [generation]);
  const reload = useCallback(() => {
    setGeneration((current) => current + 1);
  }, []);
  return { status, setStatus, loadError, reload };
}

export function RemoteAccessSetting() {
  const { status, setStatus, loadError, reload } = useRemoteStatus();
  const { error, perform } = useAction();
  if (status === null) return <p className="muted">{loadError ?? 'Loading…'}</p>;
  if (status.viewer === 'remote') {
    return (
      <>
        <p className="muted">
          Remote access and its devices are managed on the board's own machine.
        </p>
        <RelayServerReadOnly />
      </>
    );
  }
  const ownServer = <RelayServerSetting tunnel={tunnelLabels[status.tunnel]} onChange={reload} />;
  if (!status.configured) {
    return (
      <>
        <p className="muted">
          Not set up. Deploy a relay to your own server below, or run{' '}
          <code>trk remote connect https://your-relay</code> on this machine.
        </p>
        {status.lastError !== null && <p className="muted">{status.lastError}</p>}
        {ownServer}
      </>
    );
  }
  return (
    <>
      <div className="settings-row">
        <span className="settings-label">Relay</span>
        <span className="settings-project-path">{status.relayUrl}</span>
      </div>
      <div className="settings-row">
        <span className="settings-label">Tunnel</span>
        <span>{tunnelLabels[status.tunnel]}</span>
        {status.lastError !== null && <span className="muted">{status.lastError}</span>}
      </div>
      <div className="settings-row">
        <Switch
          label="Remote access"
          description="Keep a tunnel to the relay open while the board runs"
          checked={status.enabled}
          onChange={(enabled) => {
            perform(async () => {
              setStatus(await setRemoteEnabled(enabled));
            });
          }}
        />
      </div>
      {error !== null && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <RemoteDevices />
      {ownServer}
    </>
  );
}
