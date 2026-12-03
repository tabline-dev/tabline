import { continueSession } from '../api/client.ts';
import { useAction } from '../api/use-action.ts';

export const stoppedProcessMessage = 'Claude Code is stopped';

export interface StoppedProcessNoticeProps {
  readonly sessionId: string;
  readonly onContinued: () => void;
}

export function StoppedProcessNotice({ sessionId, onContinued }: StoppedProcessNoticeProps) {
  const resume = useAction();
  return (
    <section
      className="terminal-pane-controls session-controls warning"
      aria-label="Stopped session"
    >
      <p>{stoppedProcessMessage}</p>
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
