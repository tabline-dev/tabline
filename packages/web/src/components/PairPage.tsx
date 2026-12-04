import { useState } from 'react';
import { claimDevice } from '../api/client.ts';
import { useAction } from '../api/use-action.ts';
import { deviceNameOf } from '../device-name.ts';

export interface PairPageProps {
  readonly code: string;
  readonly userAgent: string;
  readonly onPaired: (token: string) => void;
}

export function pairingCodeOf(location: Pick<Location, 'pathname' | 'hash'>): string | null {
  if (location.pathname !== '/pair') return null;
  const code = location.hash.replace(/^#/, '');
  return code === '' ? null : code;
}

export function PairPage({ code, userAgent, onPaired }: PairPageProps) {
  const [name, setName] = useState(() => deviceNameOf(userAgent));
  const { error, pending, perform } = useAction();
  return (
    <main className="pair-page">
      <h1 className="logo">tracker</h1>
      <form
        className="pair-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (pending) return;
          perform(async () => {
            onPaired(await claimDevice(code, name.trim()));
          });
        }}
      >
        <h2>Pair this device</h2>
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
        <button type="submit" className="button-primary" disabled={pending || name.trim() === ''}>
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
