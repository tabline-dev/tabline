import { continueSession } from '../api/client.ts';
import { useAction } from '../api/use-action.ts';

export const pausedSessionMessage = 'The session is paused';

export interface PausedSessionNoticeProps {
  readonly sessionId: string;
  readonly onContinued: () => void;
}

export function PausedSessionNotice({ sessionId, onContinued }: PausedSessionNoticeProps) {
  const resume = useAction();
  return (
    <section
      className="terminal-pane-controls session-controls warning"
      aria-label="Paused session"
    >
      <p>{pausedSessionMessage}</p>
      {resume.error !== null && <p role="alert">{resume.error}</p>}
      <button
        type="button"
        className="button-primary"
        disabled={resume.pending}
        onClick={() => {
          resume.perform(async () => {
            await continueSession(sessionId);
            onContinued();
          });
        }}
      >
        Continue
      </button>
    </section>
  );
}
