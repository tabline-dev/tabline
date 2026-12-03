import type { Session } from '@tracker/core/types';
import { unpauseSession } from '../api/client.ts';
import { useAction } from '../api/use-action.ts';
import { clockTime } from '../time.ts';

export function pausedTextOf(session: Session): string {
  if (session.pauseReason === 'manual') return 'Paused by you';
  if (session.pausedUntil === null) return 'Paused (usage)';
  return `Paused until ${clockTime(session.pausedUntil)} (usage)`;
}

export function PausedSessionNotice({ session }: { readonly session: Session }) {
  const resume = useAction();
  return (
    <section
      className="terminal-pane-controls session-controls warning"
      aria-label="Paused session"
    >
      <p className="paused-notice">
        <span className="indicator indicator-paused" aria-hidden="true" />
        {pausedTextOf(session)}
      </p>
      {resume.error !== null && <p role="alert">{resume.error}</p>}
      <button
        type="button"
        className="button-primary"
        disabled={resume.pending}
        onClick={() => {
          resume.perform(() => unpauseSession(session.id));
        }}
      >
        Resume now
      </button>
    </section>
  );
}
