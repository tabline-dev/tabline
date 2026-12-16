import type { Session } from '@tracker/core/types';
import {
  lazy,
  Suspense,
  useEffect,
  useEffectEvent,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { type Launched, moveSession, startSession } from '../api/client.ts';
import { useAction } from '../api/use-action.ts';
import { listenToRelaunches } from '../launch-notices.ts';
import { type TerminalAction, terminalActionOf } from '../terminal-action.ts';
import { terminalAppearanceOf } from '../terminal-appearance.ts';
import {
  initialTerminalState,
  type TerminalSource,
  type TerminalState,
  terminalReducer,
} from '../terminal-state.ts';
import {
  cardLaunchOf,
  dismissCardLaunch,
  listenToCardLaunched,
  retryCardLaunch,
  subscribeToCardLaunches,
} from '../workbench/card-launches.ts';
import { claimMoveAttempt } from '../workbench/move-attempts.ts';
import { forgetCardLaunch, pendingLaunchOf } from '../workbench/pending-launches.ts';
import type { ReferenceLinks } from '../workbench/references.ts';
import { terminalLookSetting, textSizeSetting } from '../workbench/settings.ts';
import { useStoredSetting } from '../workbench/stored-setting.ts';
import { usePageVisible } from '../workbench/use-page-visible.ts';
import { useSessionProcess } from '../workbench/use-session-process.ts';
import { useSystemTerminalTheme } from '../workbench/use-system-terminal-theme.ts';
import { CopiesWarning } from './CopiesWarning.tsx';
import { LaunchProgress } from './LaunchProgress.tsx';
import { PausedSessionNotice } from './PausedSessionNotice.tsx';
import { ResumeWithBot } from './ResumeWithBot.tsx';
import { type MoveState, SessionControls } from './SessionControls.tsx';
import { StoppedProcessNotice } from './StoppedProcessNotice.tsx';

export const endedSessionMessage = 'The session ended';

const TerminalWithFiles = lazy(() =>
  import('./TerminalWithFiles.tsx').then((module) => ({ default: module.TerminalWithFiles })),
);

export interface TerminalPaneProps {
  readonly cardId: number;
  readonly sessions: readonly Session[];
  readonly takeFocus: boolean;
  readonly visible: boolean;
  readonly openedByUser: boolean;
  readonly references?: ReferenceLinks;
}

interface FailedMove {
  readonly sessionId: string;
  readonly unidentified: boolean;
}

function reasonOf(error: unknown): string | null {
  if (typeof error !== 'object' || error === null || !('reason' in error)) return null;
  return typeof error.reason === 'string' ? error.reason : null;
}

function sourceOf(launched: Launched): TerminalSource {
  return typeof launched.sessionId === 'string'
    ? { sessionId: launched.sessionId }
    : { target: launched.target };
}

function initialStateFor(cardId: number, action: TerminalAction): TerminalState {
  const pendingTarget = action.kind === 'start' ? pendingLaunchOf(cardId) : null;
  if (pendingTarget === null) return initialTerminalState;
  return terminalReducer(initialTerminalState, {
    type: 'attach',
    source: { target: pendingTarget },
    launched: true,
  });
}

export function TerminalPane({
  cardId,
  sessions,
  takeFocus,
  visible,
  openedByUser,
  references,
}: TerminalPaneProps) {
  const launch = useAction();
  const move = useAction();
  const pageVisible = usePageVisible();
  const [movedSessionId, setMovedSessionId] = useState<string | null>(null);
  const [failedMove, setFailedMove] = useState<FailedMove | null>(null);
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
  const action = useMemo(() => terminalActionOf(sessions), [sessions]);
  const [terminal, dispatchTerminal] = useReducer(terminalReducer, undefined, () =>
    initialStateFor(cardId, action),
  );
  const [closedAttempt, setClosedAttempt] = useState<number | null>(null);
  const [focusOnAttach, setFocusOnAttach] = useState(takeFocus);
  const attachedSessionId = useRef<string | null>(null);
  const launchedHere = useRef(terminal.launching);
  useEffect(() => {
    if (action.kind !== 'start') forgetCardLaunch(cardId);
  }, [action, cardId]);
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
  const moveHere = (sessionId: string) => {
    move.perform(async () => {
      try {
        const launched = await moveSession(sessionId);
        launchedHere.current = true;
        setMovedSessionId(sessionId);
        setFocusOnAttach(true);
        dispatchTerminal({ type: 'attach', source: sourceOf(launched), launched: true });
      } catch (error) {
        setFailedMove({ sessionId, unidentified: reasonOf(error) === 'unidentified-process' });
        throw error;
      }
    });
  };
  const attachRelaunched = useEffectEvent((sessionId: string) => {
    if (!sessions.some((session) => session.id === sessionId)) return;
    launchedHere.current = true;
    attachedSessionId.current = sessionId;
    dispatchTerminal({ type: 'attach', source: { sessionId }, launched: true });
  });
  useEffect(() => listenToRelaunches(attachRelaunched), []);
  const cardLaunch = useSyncExternalStore(subscribeToCardLaunches, () => cardLaunchOf(cardId));
  const attachLaunched = useEffectEvent((launchedCardId: number, target: string) => {
    if (launchedCardId !== cardId || terminal.source !== null) return;
    launchedHere.current = true;
    setFocusOnAttach(true);
    dispatchTerminal({ type: 'attach', source: { target }, launched: true });
  });
  useEffect(() => listenToCardLaunched(attachLaunched), []);
  const moveOnSight = useEffectEvent(moveHere);
  const movesByItself = openedByUser && pageVisible;
  const sessionToMove =
    visible && movesByItself && action.kind === 'resume-here' && action.busy === null
      ? action.sessionId
      : null;
  useEffect(() => {
    if (sessionToMove === null || !claimMoveAttempt(sessionToMove)) return;
    moveOnSight(sessionToMove);
  }, [sessionToMove]);
  const shownSessionId = action.kind === 'open' ? action.sessionId : null;
  const sessionProcess = useSessionProcess(shownSessionId);
  const currentSessionId = action.kind === 'start' ? null : action.sessionId;
  const moveFailedHere = failedMove !== null && failedMove.sessionId === currentSessionId;
  const moveState: MoveState = move.pending
    ? 'moving'
    : moveFailedHere
      ? failedMove.unidentified
        ? 'unidentified'
        : 'failed'
      : 'idle';
  const waitingForMovedSession =
    terminal.launching && movedSessionId !== null && movedSessionId === currentSessionId;
  const launchBusy = launch.pending || terminal.launching;
  const endedSessionId =
    action.kind === 'resume' && terminal.source !== null && !launchBusy
      ? action.sessionId
      : sessionProcess.state === 'ended'
        ? shownSessionId
        : null;
  const showControls =
    endedSessionId !== null ||
    (!waitingForMovedSession && (action.kind !== 'open' || closedAttempt === terminal.attempt));
  const error = move.error ?? launch.error;
  const startHere = (resume: string | null, telegramBot?: boolean) => {
    launch.perform(async () => {
      const launched = await startSession(cardId, resume, [], null, telegramBot);
      launchedHere.current = true;
      setFocusOnAttach(true);
      dispatchTerminal({ type: 'attach', source: sourceOf(launched), launched: true });
    });
  };
  const controls = (
    <>
      {error !== null && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {endedSessionId === null ? (
        <SessionControls
          action={action}
          move={moveState}
          disabled={launch.pending || move.pending || terminal.launching}
          starting={action.kind === 'start' && (launch.pending || terminal.launching)}
          resuming={action.kind !== 'start' && launch.pending}
          onOpen={(sessionId) => {
            setFocusOnAttach(true);
            dispatchTerminal({ type: 'attach', source: { sessionId }, launched: false });
          }}
          onStart={() => {
            startHere(null);
          }}
          onResume={startHere}
          onMove={moveHere}
        />
      ) : (
        <div className="session-controls">
          <p>{endedSessionMessage}</p>
          <ResumeWithBot
            key={endedSessionId}
            sessionId={endedSessionId}
            label="Resume"
            resuming={launch.pending}
            disabled={move.pending}
            onResume={startHere}
          />
        </div>
      )}
    </>
  );
  const currentSession = sessions.find((session) => session.state !== 'ended');
  const pausedNotice =
    currentSession?.state === 'paused' && sessionProcess.state !== 'stopped' ? (
      <PausedSessionNotice key={`paused:${currentSession.id}`} session={currentSession} />
    ) : null;
  if (terminal.source === null && cardLaunch !== null) {
    return (
      <div className="terminal-pane terminal-pane-centered">
        <LaunchProgress
          launch={cardLaunch}
          onRetry={() => {
            retryCardLaunch(cardId);
          }}
          onDismiss={() => {
            dismissCardLaunch(cardId);
          }}
        />
      </div>
    );
  }
  if (terminal.source === null) {
    return (
      <div className="terminal-pane terminal-pane-centered">
        {pausedNotice}
        {controls}
      </div>
    );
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
      {pausedNotice}
      {shownSessionId !== null && sessionProcess.state === 'stopped' && (
        <StoppedProcessNotice
          key={`stopped:${shownSessionId}`}
          sessionId={shownSessionId}
          onContinued={sessionProcess.checkAgain}
        />
      )}
      {shownSessionId !== null && (
        <CopiesWarning key={`copies:${shownSessionId}`} sessionId={shownSessionId} />
      )}
      <Suspense fallback={loadingTerminal}>
        <TerminalWithFiles
          cardId={cardId}
          visible={visible}
          key={`${String(terminal.attempt)}:${terminal.source.sessionId ?? terminal.source.target}`}
          source={terminal.source}
          appearance={appearance}
          {...(references === undefined ? {} : { references })}
          focusOnMount={terminal.focusPending && focusOnAttach}
          onFocused={() => {
            dispatchTerminal({ type: 'focused' });
          }}
          onClosed={() => {
            forgetCardLaunch(cardId);
            setClosedAttempt(terminal.attempt);
            dispatchTerminal({ type: 'closed' });
            sessionProcess.checkAgain();
          }}
        />
      </Suspense>
    </div>
  );
}
