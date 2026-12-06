import type { Device, PairingLink } from '@tracker/core/types';
import { useCallback, useEffect, useState } from 'react';
import { listDevices, revokeDevice, startPairing } from '../api/client.ts';
import { messageOf, useAction } from '../api/use-action.ts';
import { dateTime, timeSince } from '../time.ts';
import { PairingQr } from './PairingQr.tsx';

export const devicesPollMs = 3000;
export const pairingLifetimeMs = 5 * 60_000;

export function countdownOf(remainingMs: number): string {
  const seconds = Math.max(0, Math.ceil(remainingMs / 1000));
  return `${String(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, '0')}`;
}

function useNow(tickMs: number): { readonly now: number; readonly refresh: () => void } {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, tickMs);
    return () => {
      window.clearInterval(timer);
    };
  }, [tickMs]);
  const refresh = useCallback(() => {
    setNow(Date.now());
  }, []);
  return { now, refresh };
}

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
  return { devices, loadError, forget };
}

function pairedWith(pairing: PairingLink, devices: readonly Device[] | null): boolean {
  const issuedAt = issuedAtOf(pairing);
  return devices?.some((device) => Date.parse(device.createdAt) >= issuedAt) ?? false;
}

function issuedAtOf(pairing: PairingLink): number {
  return Date.parse(pairing.expiresAt) - pairingLifetimeMs;
}

function PairingPanel({
  pairing,
  now,
  onRenew,
}: {
  readonly pairing: PairingLink;
  readonly now: number;
  readonly onRenew: () => void;
}) {
  const remainingMs = Date.parse(pairing.expiresAt) - now;
  if (remainingMs <= 0) {
    return (
      <div className="pairing">
        <p className="muted">This code has expired.</p>
        <button type="button" onClick={onRenew}>
          New code
        </button>
      </div>
    );
  }
  return (
    <div className="pairing">
      <PairingQr url={pairing.url} />
      <p>Scan the code with the device, or open this link on it:</p>
      <p className="pairing-link">{pairing.url}</p>
      <p className="muted">{`Expires in ${countdownOf(remainingMs)}`}</p>
    </div>
  );
}

function DeviceRow({
  device,
  now,
  onRevoke,
  pending,
}: {
  readonly device: Device;
  readonly now: number;
  readonly onRevoke: () => void;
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
      <button
        type="button"
        className="settings-device-remove"
        aria-label={`Remove ${device.name}`}
        disabled={pending}
        onClick={onRevoke}
      >
        Remove
      </button>
    </li>
  );
}

export function RemoteDevices({ onCount }: { readonly onCount: (count: number) => void }) {
  const { devices, loadError, forget } = useDevices();
  const count = devices?.length ?? null;
  useEffect(() => {
    if (count !== null) onCount(count);
  }, [count, onCount]);
  const [issued, setIssued] = useState<PairingLink | null>(null);
  const pairing = issued !== null && !pairedWith(issued, devices) ? issued : null;
  const { error, pending, perform } = useAction();
  const { now, refresh } = useNow(pairing === null ? 60_000 : 1000);
  const addDevice = () => {
    perform(async () => {
      setIssued(await startPairing());
      refresh();
    });
  };
  return (
    <section aria-label="Devices" className="remote-devices">
      <div className="remote-sub-head">
        <h4 className="remote-sub-title">Devices</h4>
        {pairing === null && (
          <button type="button" className="button-primary" onClick={addDevice} disabled={pending}>
            Add a device
          </button>
        )}
      </div>
      {pairing !== null && <PairingPanel pairing={pairing} now={now} onRenew={addDevice} />}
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
              pending={pending}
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
    </section>
  );
}
