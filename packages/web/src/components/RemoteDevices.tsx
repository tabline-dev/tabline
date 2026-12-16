import type { ListedDevice } from '@tracker/core/types';
import { useCallback, useEffect, useState } from 'react';
import { listDevices, renameDevice, revokeDevice } from '../api/client.ts';
import { messageOf, useAction } from '../api/use-action.ts';
import { dateTime, timeSince } from '../time.ts';
import { permissionSummaryOf } from '../workbench/device-access.ts';
import { type DeviceState, deviceStateOf, deviceStatusOf } from '../workbench/device-state.ts';
import { useUserHome } from '../workbench/use-user-home.ts';
import { DeviceLinkDialog } from './DeviceLinkDialog.tsx';
import { useNow } from './DevicePairing.tsx';
import { type DeviceDialogMode, DevicePermissionsDialog } from './DevicePermissionsDialog.tsx';
import { EditableText } from './EditableText.tsx';
import { RemoteBlock, remoteBlockIcons } from './RemoteTab.tsx';
import { StatusIndicator } from './StatusIndicator.tsx';

export const devicesPollMs = 3000;

function useDevices() {
  const [devices, setDevices] = useState<readonly ListedDevice[] | null>(null);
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
  const replace = useCallback((changed: ListedDevice) => {
    setDevices(
      (current) => current?.map((device) => (device.id === changed.id ? changed : device)) ?? null,
    );
  }, []);
  return { devices, loadError, forget, replace };
}

function minutesLeft(iso: string, now: number): number {
  return Math.max(1, Math.ceil((Date.parse(iso) - now) / 60_000));
}

function deviceFactOf(device: ListedDevice, state: DeviceState, now: number): string {
  const standing = standingFactOf(device, now);
  if (state === 'link-pending' && device.linkExpiresAt !== null) {
    return `${standing} · Link expires in ${String(minutesLeft(device.linkExpiresAt, now))} min`;
  }
  return standing;
}

function standingFactOf(device: ListedDevice, now: number): string {
  if (device.signedOutAt !== null) return `Signed out ${timeSince(device.signedOutAt, now)}`;
  return device.lastSeenAt === null
    ? 'Not seen yet'
    : `Last seen ${timeSince(device.lastSeenAt, now)}`;
}

function DeviceRow({
  device,
  now,
  userHome,
  onRevoke,
  onEditPermissions,
  onNewLink,
  onRename,
  pending,
}: {
  readonly device: ListedDevice;
  readonly now: number;
  readonly userHome: string | null;
  readonly onRevoke: () => void;
  readonly onEditPermissions: () => void;
  readonly onNewLink: () => void;
  readonly onRename: (name: string) => void;
  readonly pending: boolean;
}) {
  const state = deviceStateOf(device, now);
  const status = deviceStatusOf(state);
  return (
    <li className="settings-device">
      <EditableText
        className="settings-device-name"
        value={device.name}
        label={`name of ${device.name}`}
        onSave={onRename}
      />
      <StatusIndicator tone={status.tone} label={status.label} />
      <span className="muted">{`Paired ${dateTime(device.pairedAt)}`}</span>
      <span className="muted">{deviceFactOf(device, state, now)}</span>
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
          aria-label={`New link for ${device.name}`}
          disabled={pending}
          onClick={onNewLink}
        >
          New link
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

export function RemoteDevices({
  addable,
  onCount,
}: {
  readonly addable: boolean;
  readonly onCount: (count: number) => void;
}) {
  const { devices, loadError, forget, replace } = useDevices();
  const userHome = useUserHome();
  const count = devices?.length ?? null;
  useEffect(() => {
    if (count !== null) onCount(count);
  }, [count, onCount]);
  const [dialog, setDialog] = useState<DeviceDialogMode | null>(null);
  const [linkFor, setLinkFor] = useState<ListedDevice | null>(null);
  const { error, pending, perform } = useAction();
  const { now } = useNow(60_000);
  if (!addable && (count ?? 0) === 0) return null;
  return (
    <RemoteBlock
      title="Paired devices"
      icon={remoteBlockIcons.devices}
      actions={
        addable && (
          <button
            type="button"
            className="button-primary"
            onClick={() => {
              setDialog({ kind: 'new' });
            }}
          >
            Add a device
          </button>
        )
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
              onNewLink={() => {
                setLinkFor(device);
              }}
              onRename={(name) => {
                perform(async () => {
                  replace(await renameDevice(device.id, name));
                });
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
      {linkFor !== null && (
        <DeviceLinkDialog
          device={linkFor}
          devices={devices}
          onClose={() => {
            setLinkFor(null);
          }}
        />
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
