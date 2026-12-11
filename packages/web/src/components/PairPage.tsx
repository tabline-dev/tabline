import { useState } from 'react';
import { claimDevice } from '../api/client.ts';
import { useAction } from '../api/use-action.ts';
import { deviceNameOf } from '../device-name.ts';
import { ProductLogo } from './ProductLogo.tsx';

export interface PairPageProps {
  readonly code: string;
  readonly userAgent: string;
  readonly repairing?: boolean;
  readonly onPaired: (token: string) => void;
}

export function pairingCodeOf(location: Pick<Location, 'pathname' | 'hash'>): string | null {
  if (location.pathname !== '/pair') return null;
  const code = location.hash.replace(/^#/, '');
  return code === '' ? null : code;
}

export function pairingIsRepairOf(location: Pick<Location, 'search'>): boolean {
  return new URLSearchParams(location.search).has('again');
}

export function PairPage({ code, userAgent, repairing = false, onPaired }: PairPageProps) {
  const [name, setName] = useState(() => deviceNameOf(userAgent));
  const { error, pending, perform } = useAction();
  return (
    <main className="pair-page">
      <ProductLogo />
      <form
        className="pair-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (pending) return;
          perform(async () => {
            onPaired(await claimDevice(code, repairing ? '' : name.trim()));
          });
        }}
      >
        <h2>Pair this device</h2>
        {repairing ? (
          <p>This device is already on the board. Pairing replaces its old sign-in.</p>
        ) : (
          <label>
            <span>Device name</span>
            <input
              value={name}
              maxLength={60}
              onChange={(event) => {
                setName(event.target.value);
              }}
            />
          </label>
        )}
        <button
          type="submit"
          className="button-primary"
          disabled={pending || (!repairing && name.trim() === '')}
        >
          Pair
        </button>
        {error !== null && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </form>
    </main>
  );
}
