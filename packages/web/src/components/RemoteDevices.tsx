import type { ListedDevice } from '@tracker/core/types';
import { type ReactNode, useCallback, useEffect, useId, useState } from 'react';
import { listDevices, renameDevice, revokeDevice } from '../api/client.ts';
import { messageOf, useAction } from '../api/use-action.ts';
import { dateTime, timeSince } from '../time.ts';
import { permissionSummaryOf } from '../workbench/device-access.ts';
import { type DeviceKind, deviceKindOf } from '../workbench/device-panel.ts';
import { type DeviceState, deviceStateOf, deviceStatusOf } from '../workbench/device-state.ts';
import { useUserHome } from '../workbench/use-user-home.ts';
import { DeviceLinkDialog } from './DeviceLinkDialog.tsx';
import { useNow } from './DevicePairing.tsx';
import { type DeviceDialogMode, DevicePermissionsDialog } from './DevicePermissionsDialog.tsx';
import { EditableText } from './EditableText.tsx';
import { LineIcon } from './LineIcon.tsx';
import { SidePanelHeader } from './SidePanel.tsx';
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

interface DeviceFact {
  readonly label: string;
  readonly value: string;
}

function deviceFactsOf(
  device: ListedDevice,
  state: DeviceState,
  now: number,
  userHome: string | null,
): readonly DeviceFact[] {
  return [
    { label: 'Access', value: permissionSummaryOf(device.permissions, userHome) },
    standingFactOf(device, now),
    ...(state === 'link-pending' && device.linkExpiresAt !== null
      ? [
          {
            label: 'Link expires',
            value: `in ${String(minutesLeft(device.linkExpiresAt, now))} min`,
          },
        ]
      : []),
    { label: 'Paired', value: dateTime(device.pairedAt) },
  ];
}

function standingFactOf(device: ListedDevice, now: number): DeviceFact {
  if (device.signedOutAt !== null) {
    return { label: 'Signed out', value: timeSince(device.signedOutAt, now) };
  }
  return {
    label: 'Last seen',
    value: device.lastSeenAt === null ? 'Not seen yet' : timeSince(device.lastSeenAt, now),
  };
}

const deviceKindIcons: Readonly<Record<DeviceKind, ReactNode>> = {
  phone: (
    <>
      <rect x="7" y="3" width="10" height="18" rx="2" />
      <path d="M11 17.5h2" />
    </>
  ),
  tablet: (
    <>
      <rect x="4.5" y="3" width="15" height="18" rx="2" />
      <path d="M11 17.5h2" />
    </>
  ),
  computer: (
    <>
      <rect x="4.5" y="5" width="15" height="10.5" rx="1.5" />
      <path d="M2.5 19h19" />
    </>
  ),
  unknown: (
    <>
      <rect x="2.5" y="4.5" width="13" height="10" rx="1.5" />
      <path d="M6 18.5h6" />
      <rect x="15.5" y="9" width="6" height="11" rx="1.5" />
    </>
  ),
};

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
      <header className="settings-device-head">
        <LineIcon className="settings-device-icon" size={20}>
          {deviceKindIcons[deviceKindOf(device.name)]}
        </LineIcon>
        <EditableText
          className="settings-device-name"
          value={device.name}
          label={`name of ${device.name}`}
          onSave={onRename}
        />
        <span className="settings-device-actions">
          <button
            type="button"
            className="side-panel-tool"
            aria-label={`Permissions of ${device.name}`}
            title="Permissions"
            disabled={pending}
            onClick={onEditPermissions}
          >
            <PermissionsIcon />
          </button>
          <button
            type="button"
            className="side-panel-tool"
            aria-label={`New link for ${device.name}`}
            title="New link"
            disabled={pending}
            onClick={onNewLink}
          >
            <NewLinkIcon />
          </button>
          <button
            type="button"
            className="side-panel-tool"
            aria-label={`Remove ${device.name}`}
            title="Remove"
            disabled={pending}
            onClick={onRevoke}
          >
            <RemoveIcon />
          </button>
        </span>
      </header>
      <StatusIndicator tone={status.tone} label={status.label} />
      <dl className="settings-device-facts">
        {deviceFactsOf(device, state, now, userHome).map((fact) => (
          <div key={fact.label}>
            <dt>{fact.label}</dt>
            <dd>{fact.value}</dd>
          </div>
        ))}
      </dl>
    </li>
  );
}

function PermissionsIcon() {
  return (
    <LineIcon className="device-action-icon" size={16}>
      <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
      <circle cx="15" cy="7" r="2" />
      <circle cx="9" cy="17" r="2" />
    </LineIcon>
  );
}

function NewLinkIcon() {
  return (
    <LineIcon className="device-action-icon" size={16}>
      <path d="M10 14a4 4 0 0 0 5.7 0l3.6-3.6a4 4 0 0 0-5.7-5.7l-1.1 1.1" />
      <path d="M14 10a4 4 0 0 0-5.7 0l-3.6 3.6a4 4 0 0 0 5.7 5.7l1.1-1.1" />
    </LineIcon>
  );
}

function RemoveIcon() {
  return (
    <LineIcon className="device-action-icon" size={16}>
      <path d="M4.5 7h15M9.5 7V4.5h5V7" />
      <path d="m6.5 7 .8 12.5h9.4L17.5 7M10.5 11v5M13.5 11v5" />
    </LineIcon>
  );
}

export function RemoteDevices({
  addable,
  resizer,
  onCount,
}: {
  readonly addable: boolean;
  readonly resizer: ReactNode;
  readonly onCount: (count: number) => void;
}) {
  const { devices, loadError, forget, replace } = useDevices();
  const userHome = useUserHome();
  const titleId = useId();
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
    <section className="device-panel side-panel" aria-labelledby={titleId}>
      {resizer}
      <SidePanelHeader title="Devices" titleId={titleId} level={2}>
        {addable && (
          <button
            type="button"
            className="side-panel-tool"
            aria-label="Add a device"
            title="Add a device"
            onClick={() => {
              setDialog({ kind: 'new' });
            }}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
          </button>
        )}
      </SidePanelHeader>
      <div className="device-panel-body">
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
      </div>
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
    </section>
  );
}
