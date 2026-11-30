import type { Live } from '../api/use-live.ts';

export function LiveStatus({ live }: { readonly live: Live<unknown> }) {
  if (live.status === 'failed') {
    return (
      <p role="alert" className="error">
        {live.message}
      </p>
    );
  }
  return live.status === 'loading' ? (
    <p role="status" className="muted">
      Loading…
    </p>
  ) : null;
}
