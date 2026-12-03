import type { Session } from '@tracker/core/types';
import { lazy, Suspense, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { startSession } from '../api/client.ts';
import { useAction } from '../api/use-action.ts';
import { terminalActionOf } from '../terminal-action.ts';
import { terminalAppearanceOf } from '../terminal-appearance.ts';
import { initialTerminalState, terminalReducer } from '../terminal-state.ts';
import { terminalLookSetting, textSizeSetting } from '../workbench/settings.ts';
import { useStoredSetting } from '../workbench/stored-setting.ts';
import { useSystemTerminalTheme } from '../workbench/use-system-terminal-theme.ts';
import { SessionControls } from './SessionControls.tsx';

const TerminalView = lazy(() =>
  import('./TerminalView.tsx').then((module) => ({ default: module.TerminalView })),
);

export interface TerminalPaneProps {
  readonly cardId: number;
  readonly sessions: readonly Session[];
  readonly takeFocus: boolean;
}

export function TerminalPane({ cardId, sessions, takeFocus }: TerminalPaneProps) {
  const launch = useAction();
  const textSize = useStoredSetting(textSizeSetting);
  const terminalLook = useStoredSetting(terminalLookSetting);
  const systemTerminalTheme = useSystemTerminalTheme();
  const knownSystemTheme =
    systemTerminalTheme.status === 'ready' ? systemTerminalTheme.theme : null;
  const appearance = useMemo(
    () => terminalAppearanceOf(terminalLook, knownSystemTheme, textSize),
    [terminalLook, knownSystemTheme, textSize],
  );
  const appearanceKnown = terminalLook !== 'system' || systemTerminalTheme.status !== 'loading';
  const [terminal, dispatchTerminal] = useReducer(terminalReducer, initialTerminalState);
  const [closedAttempt, setClosedAttempt] = useState<number | null>(null);
  const [focusOnAttach, setFocusOnAttach] = useState(takeFocus);
  const attachedSessionId = useRef<string | null>(null);
  const launchedHere = useRef(false);
  const action = useMemo(() => terminalActionOf(sessions), [sessions]);
  useEffect(() => {
    dispatchTerminal({ type: 'action-changed', action });
    if (action.kind !== 'open') return;
    if (launchedHere.current) {
      launchedHere.current = false;
      attachedSessionId.current = action.sessionId;
      return;
    }
    if (attachedSessionId.current === action.sessionId) return;
    attachedSessionId.current = action.sessionId;
    dispatchTerminal({
      type: 'attach',
      source: { sessionId: action.sessionId },
      launched: false,
    });
  }, [action]);
  const showControls = action.kind !== 'open' || closedAttempt === terminal.attempt;
  const controls = (
    <>
      {launch.error !== null && (
        <p role="alert" className="error">
          {launch.error}
        </p>
      )}
      <SessionControls
        action={action}
        disabled={launch.pending || terminal.launching}
        onOpen={(sessionId) => {
          setFocusOnAttach(true);
          dispatchTerminal({ type: 'attach', source: { sessionId }, launched: false });
        }}
        onStart={(resume) => {
          launch.perform(async () => {
            const { target } = await startSession(cardId, resume);
            launchedHere.current = true;
            setFocusOnAttach(true);
            dispatchTerminal({ type: 'attach', source: { target }, launched: true });
          });
        }}
      />
    </>
  );
  if (terminal.source === null) {
    return <div className="terminal-pane terminal-pane-centered">{controls}</div>;
  }
  const loadingTerminal = (
    <p role="status" className="muted">
      Loading terminal…
    </p>
  );
  if (!appearanceKnown) {
    return <div className="terminal-pane">{loadingTerminal}</div>;
  }
  return (
    <div className="terminal-pane">
      {showControls && <div className="terminal-pane-controls">{controls}</div>}
      <Suspense fallback={loadingTerminal}>
        <TerminalView
          key={`${String(terminal.attempt)}:${terminal.source.sessionId ?? terminal.source.target}`}
          source={terminal.source}
          appearance={appearance}
          focusOnMount={terminal.focusPending && focusOnAttach}
          onFocused={() => {
            dispatchTerminal({ type: 'focused' });
          }}
          onClosed={() => {
            setClosedAttempt(terminal.attempt);
            dispatchTerminal({ type: 'closed' });
          }}
        />
      </Suspense>
    </div>
  );
}
