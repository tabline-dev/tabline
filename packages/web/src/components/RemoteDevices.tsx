import type { Device } from '@tracker/core/types';
import { useCallback, useEffect, useState } from 'react';
import { listDevices, revokeDevice } from '../api/client.ts';
import { messageOf, useAction } from '../api/use-action.ts';
import { dateTime, timeSince } from '../time.ts';
import { permissionSummaryOf } from '../workbench/device-access.ts';
import { useUserHome } from '../workbench/use-user-home.ts';
import { useNow } from './DevicePairing.tsx';
import { type DeviceDialogMode, DevicePermissionsDialog } from './DevicePermissionsDialog.tsx';
import { RemoteBlock, remoteBlockIcons } from './RemoteTab.tsx';

export const devicesPollMs = 3000;

function useDevices() {
  const [devices, setDevices] = useState<readonly Device[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    const load = () => {
      listDevices().then(
        (loaded) => {
          if (!active) return;
          setDevices(loaded);
          setLoadError(null);
        },
        (error: unknown) => {
          if (active) setLoadError(messageOf(error));
        },
      );
    };
    load();
    const timer = setInterval(load, devicesPollMs);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);
  const forget = useCallback((deviceId: number) => {
    setDevices((current) => current?.filter((device) => device.id !== deviceId) ?? null);
  }, []);
  const replace = useCallback((changed: Device) => {
    setDevices(
      (current) => current?.map((device) => (device.id === changed.id ? changed : device)) ?? null,
    );
  }, []);
  return { devices, loadError, forget, replace };
}

function DeviceRow({
  device,
  now,
  userHome,
  onRevoke,
  onEditPermissions,
  pending,
}: {
  readonly device: Device;
  readonly now: number;
  readonly userHome: string | null;
  readonly onRevoke: () => void;
  readonly onEditPermissions: () => void;
  readonly pending: boolean;
}) {
  return (
    <li className="settings-device">
      <span className="settings-device-name">{device.name}</span>
      <span className="muted">{`Paired ${dateTime(device.createdAt)}`}</span>
      <span className="muted">
        {device.lastSeenAt === null
          ? 'Not seen yet'
          : `Last seen ${timeSince(device.lastSeenAt, now)}`}
      </span>
      <span className="muted settings-device-access">
        {permissionSummaryOf(device.permissions, userHome)}
      </span>
      <span className="settings-device-actions">
        <button
          type="button"
          aria-label={`Permissions of ${device.name}`}
          disabled={pending}
          onClick={onEditPermissions}
        >
          Permissions
        </button>
        <button
          type="button"
          aria-label={`Remove ${device.name}`}
          disabled={pending}
          onClick={onRevoke}
        >
          Remove
        </button>
      </span>
    </li>
  );
}

export function RemoteDevices({ onCount }: { readonly onCount: (count: number) => void }) {
  const { devices, loadError, forget, replace } = useDevices();
  const userHome = useUserHome();
  const count = devices?.length ?? null;
  useEffect(() => {
    if (count !== null) onCount(count);
  }, [count, onCount]);
  const [dialog, setDialog] = useState<DeviceDialogMode | null>(null);
  const { error, pending, perform } = useAction();
  const { now } = useNow(60_000);
  return (
    <RemoteBlock
      title="Paired devices"
      description="Phones and browsers that can open this board."
      icon={remoteBlockIcons.devices}
      actions={
        <button
          type="button"
          className="button-primary"
          onClick={() => {
            setDialog({ kind: 'new' });
          }}
        >
          Add a device
        </button>
      }
    >
      {devices === null ? (
        <p className="muted">{loadError ?? 'Loading…'}</p>
      ) : devices.length === 0 ? (
        <p className="muted">No device is paired. Add one to open this board on it.</p>
      ) : (
        <ul className="settings-device-list">
          {devices.map((device) => (
            <DeviceRow
              key={device.id}
              device={device}
              now={now}
              userHome={userHome}
              pending={pending}
              onEditPermissions={() => {
                setDialog({ kind: 'edit', device });
              }}
              onRevoke={() => {
                perform(async () => {
                  await revokeDevice(device.id);
                  forget(device.id);
                });
              }}
            />
          ))}
        </ul>
      )}
      {error !== null && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {dialog !== null && (
        <DevicePermissionsDialog
          mode={dialog}
          devices={devices}
          userHome={userHome}
          onSaved={(saved) => {
            replace(saved);
            setDialog(null);
          }}
          onClose={() => {
            setDialog(null);
          }}
        />
      )}
    </RemoteBlock>
  );
}
