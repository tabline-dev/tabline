import { useEffect, useState } from 'react';
import { keepSessionCopy, listSessionCopies } from '../api/client.ts';
import { useAction } from '../api/use-action.ts';

export interface CopiesWarningProps {
  readonly sessionId: string;
}

interface CopyCount {
  readonly sessionId: string;
  readonly count: number;
}

const copiesPollMs = 15_000;

export function CopiesWarning({ sessionId }: CopiesWarningProps) {
  const keep = useAction();
  const [counted, setCounted] = useState<CopyCount | null>(null);
  useEffect(() => {
    let current = true;
    const count = () => {
      listSessionCopies(sessionId)
        .then(({ copies }) => {
          if (current) setCounted({ sessionId, count: copies.length });
        })
        .catch(() => undefined);
    };
    count();
    const timer = setInterval(count, copiesPollMs);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [sessionId]);
  const count = counted?.sessionId === sessionId ? counted.count : 0;
  if (count < 2 && keep.error === null) return null;
  return (
    <section
      className="terminal-pane-controls session-controls warning"
      aria-label="Copies of this session"
    >
      {count >= 2 && <p>{`This session runs in ${String(count)} places`}</p>}
      {keep.error !== null && <p role="alert">{keep.error}</p>}
      {count >= 2 && (
        <button
          type="button"
          disabled={keep.pending}
          onClick={() => {
            keep.perform(async () => {
              const { refused } = await keepSessionCopy(sessionId);
              const { copies } = await listSessionCopies(sessionId);
              setCounted({ sessionId, count: copies.length });
              const left = refused.map((copy) => String(copy.pid)).join(', ');
              if (left !== '') {
                throw new Error(`Process ${left} did not stop; close it in its terminal`);
              }
            });
          }}
        >
          Keep this one, close the others
        </button>
      )}
    </section>
  );
}
