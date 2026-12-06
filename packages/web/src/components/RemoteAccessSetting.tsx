import type { RemoteView, TunnelState } from '@tracker/core/types';
import { setRemoteEnabled } from '../api/client.ts';
import { useAction } from '../api/use-action.ts';
import { remoteHashOf } from '../workbench/view.ts';
import { Row } from './Page.tsx';
import { RemoteDevices } from './RemoteDevices.tsx';
import { Switch } from './Switch.tsx';

export const tunnelLabels: Readonly<Record<TunnelState, string>> = {
  off: 'Off',
  connecting: 'Connecting…',
  connected: 'Connected',
  reconnecting: 'Reconnecting…',
};

export interface RemoteAccessSettingProps {
  readonly status: RemoteView;
  readonly onStatus: (status: RemoteView) => void;
  readonly onDeviceCount: (count: number) => void;
}

export function RemoteAccessSetting({ status, onStatus, onDeviceCount }: RemoteAccessSettingProps) {
  const { error, perform } = useAction();
  if (status.viewer === 'remote') {
    return (
      <p className="muted">Remote access and its devices are managed on the board's own machine.</p>
    );
  }
  if (!status.configured) {
    return (
      <>
        <p className="muted">
          Not set up. Deploy a relay to <a href={remoteHashOf('server')}>Your own server</a>, or run{' '}
          <code>trk remote connect https://your-relay</code> on this machine.
        </p>
        {status.lastError !== null && <p className="muted">{status.lastError}</p>}
      </>
    );
  }
  return (
    <>
      <Row label="Relay">
        <span className="settings-project-path">{status.relayUrl}</span>
      </Row>
      <Row label="Tunnel" hint={status.lastError}>
        <span>{tunnelLabels[status.tunnel]}</span>
      </Row>
      <Row label="Remote access" hint="Keep a tunnel to the relay open while the board runs">
        <Switch
          label="Remote access"
          labelShown={false}
          checked={status.enabled}
          onChange={(enabled) => {
            perform(async () => {
              onStatus(await setRemoteEnabled(enabled));
            });
          }}
        />
      </Row>
      {error !== null && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <RemoteDevices onCount={onDeviceCount} />
    </>
  );
}
