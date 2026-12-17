import type { ServerCheck } from '@tracker/core/types';
import { useCallback, useEffect, useState } from 'react';
import { checkRelayServer } from '../api/client.ts';
import { useAction } from '../api/use-action.ts';
import { DialogError, DialogWait, ServerDialog } from './ServerDialog.tsx';
import { StatusIndicator } from './StatusIndicator.tsx';

export function CheckServerDialog({ onClose }: { readonly onClose: () => void }) {
  const [checks, setChecks] = useState<readonly ServerCheck[] | null>(null);
  const { error, pending, perform } = useAction();
  const check = useCallback(() => {
    perform(async () => {
      setChecks(await checkRelayServer());
    });
  }, [perform]);
  useEffect(check, [check]);
  return (
    <ServerDialog title="Check the server" onClose={onClose}>
      {pending && <DialogWait>Checking the server…</DialogWait>}
      {!pending && checks !== null && <CheckList checks={checks} />}
      <DialogError error={error} />
      <div className="device-dialog-actions">
        <button type="button" disabled={pending} onClick={check}>
          Check again
        </button>
        <button type="button" onClick={onClose}>
          Close
        </button>
      </div>
    </ServerDialog>
  );
}

function CheckList({ checks }: { readonly checks: readonly ServerCheck[] }) {
  return (
    <ul aria-label="Checks" className="server-checks">
      {checks.map((check) => (
        <li key={check.name} data-ok={check.ok}>
          <span className="server-check-mark">
            <StatusIndicator
              tone={check.ok ? 'on' : 'problem'}
              label={check.ok ? 'Pass' : 'Fail'}
            />
          </span>
          <span className="server-check-name">{check.name}</span>
          <span className="muted">{check.reason}</span>
        </li>
      ))}
    </ul>
  );
}
