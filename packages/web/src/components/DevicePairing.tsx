import type { Device, PairingLink } from '@tracker/core/types';
import { useCallback, useEffect, useState } from 'react';
import { PairingQr } from './PairingQr.tsx';

export const pairingLifetimeMs = 5 * 60_000;

export function countdownOf(remainingMs: number): string {
  const seconds = Math.max(0, Math.ceil(remainingMs / 1000));
  return `${String(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, '0')}`;
}

export function useNow(tickMs: number): { readonly now: number; readonly refresh: () => void } {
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

export function pairedWith(
  pairing: PairingLink,
  devices: readonly Device[] | null,
  deviceId: number | null = null,
): boolean {
  const issuedAt = issuedAtOf(pairing);
  return (
    devices?.some((device) =>
      deviceId === null
        ? Date.parse(device.createdAt) >= issuedAt
        : device.id === deviceId && Date.parse(device.pairedAt) >= issuedAt,
    ) ?? false
  );
}

function issuedAtOf(pairing: PairingLink): number {
  return Date.parse(pairing.expiresAt) - pairingLifetimeMs;
}

export function PairingPanel({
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
