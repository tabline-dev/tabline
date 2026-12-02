import type { TerminalAction } from '../terminal-action.ts';

export const resumeHereWarning =
  'This session is still running in another terminal. Close it there first, or both will fight over it.';

export const resumeHereWarningId = 'resume-here-warning';

export interface SessionControlsProps {
  readonly action: TerminalAction;
  readonly onOpen: (sessionId: string) => void;
  readonly onStart: (resume: string | null) => void;
  readonly disabled?: boolean;
}

export function SessionControls({
  action,
  onOpen,
  onStart,
  disabled = false,
}: SessionControlsProps) {
  switch (action.kind) {
    case 'open':
      return (
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            onOpen(action.sessionId);
          }}
        >
          Open terminal
        </button>
      );
    case 'resume':
      return (
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            onStart(action.sessionId);
          }}
        >
          Resume
        </button>
      );
    case 'resume-here':
      return (
        <div className="session-controls">
          <button
            type="button"
            disabled={disabled}
            aria-describedby={resumeHereWarningId}
            onClick={() => {
              onStart(action.sessionId);
            }}
          >
            Resume here
          </button>
          <p id={resumeHereWarningId} className="warning">
            {resumeHereWarning}
          </p>
        </div>
      );
    case 'start':
      return (
        <button
          type="button"
          className="button-primary"
          disabled={disabled}
          onClick={() => {
            onStart(null);
          }}
        >
          Start session
        </button>
      );
  }
}
