import type { ProxyCheck } from '@tracker/core/types';
import { useState } from 'react';
import { checkProxy, type ProxyCheckRequest } from '../api/client.ts';
import { useAction } from '../api/use-action.ts';

export interface ProxyCheckButtonProps {
  readonly requestOf: () => ProxyCheckRequest;
  readonly disabled?: boolean;
}

export function ProxyCheckButton({ requestOf, disabled = false }: ProxyCheckButtonProps) {
  const [check, setCheck] = useState<ProxyCheck | null>(null);
  const { error, pending, perform } = useAction();
  const shown = pending ? 'Checking…' : (check?.message ?? null);
  return (
    <span className="proxy-check">
      <button
        type="button"
        disabled={disabled || pending}
        onClick={() => {
          setCheck(null);
          perform(async () => {
            setCheck(await checkProxy(requestOf()));
          });
        }}
      >
        Check
      </button>
      {error === null ? (
        <span
          role="status"
          className={`proxy-check-result${check === null || check.outcome === 'reachable' ? '' : ' proxy-check-failed'}`}
        >
          {shown}
        </span>
      ) : (
        <span role="alert" className="error">
          {error}
        </span>
      )}
    </span>
  );
}
