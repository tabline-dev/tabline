import type { TerminalAction } from '../terminal-action.ts';
import { type ResumeSession, ResumeWithBot } from './ResumeWithBot.tsx';

export const resumeHereWarning =
  'This session is still running in another terminal. Close it there first, or both will fight over it.';

export const resumeHereWarningId = 'resume-here-warning';

export const movingMessage = 'Moving the session from your terminal…';

export const workingElsewhereMessage = 'Claude is working in another terminal';

export const askingElsewhereMessage = 'Claude is asking you something in another terminal';

const busyElsewhereMessages = {
  working: workingElsewhereMessage,
  asking: askingElsewhereMessage,
} as const;

export const runningElsewhereMessage = 'This session runs in another terminal';

export const startingMessage = 'Starting…';

export type MoveState = 'idle' | 'moving' | 'failed' | 'unidentified';

export interface SessionControlsProps {
  readonly action: TerminalAction;
  readonly move: MoveState;
  readonly onOpen: (sessionId: string) => void;
  readonly onStart: () => void;
  readonly onResume: ResumeSession;
  readonly onMove: (sessionId: string) => void;
  readonly disabled?: boolean;
  readonly starting?: boolean;
  readonly resuming?: boolean;
}

export function SessionControls({
  action,
  move,
  onOpen,
  onStart,
  onResume,
  onMove,
  disabled = false,
  starting = false,
  resuming = false,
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
        <ResumeWithBot
          key={action.sessionId}
          sessionId={action.sessionId}
          label="Resume"
          resuming={resuming}
          disabled={disabled}
          onResume={onResume}
        />
      );
    case 'resume-here':
      if (move === 'moving') {
        return (
          <p role="status" className="muted">
            {movingMessage}
          </p>
        );
      }
      if (move !== 'unidentified') {
        return (
          <div className="session-controls">
            <p>
              {action.busy === null ? runningElsewhereMessage : busyElsewhereMessages[action.busy]}
            </p>
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                onMove(action.sessionId);
              }}
            >
              Move here
            </button>
          </div>
        );
      }
      return (
        <div className="session-controls">
          <ResumeWithBot
            key={action.sessionId}
            sessionId={action.sessionId}
            label="Resume here"
            resuming={resuming}
            disabled={disabled}
            describedBy={resumeHereWarningId}
            onResume={onResume}
          />
          <p id={resumeHereWarningId} className="warning">
            {resumeHereWarning}
          </p>
        </div>
      );
    case 'start':
      if (starting) {
        return (
          <p role="status" className="muted">
            {startingMessage}
          </p>
        );
      }
      return (
        <button
          type="button"
          className="button-primary"
          disabled={disabled}
          onClick={() => {
            onStart();
          }}
        >
          Start session
        </button>
      );
  }
}
