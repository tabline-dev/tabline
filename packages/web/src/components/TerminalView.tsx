import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { currentToken } from '../api/token.ts';
import type { TerminalAppearance } from '../terminal-appearance.ts';
import { createExitGuard, exitHeldBackNote } from '../terminal-exit-guard.ts';
import { createInputPacer, isAscii } from '../terminal-input.ts';
import { controlledInput, type KeyRowKey, keyRowInput } from '../terminal-key-row.ts';
import { suspendingKeyOf } from '../terminal-keys.ts';
import { clampSize, sameSize, type TerminalSize } from '../terminal-size.ts';
import type { TerminalSource } from '../terminal-state.ts';
import { initialWheelState, pointerCellOf, wheelReports } from '../terminal-wheel.ts';
import { scrollSpeedMultipliers } from '../workbench/appearance.ts';
import { scrollSpeedSetting } from '../workbench/settings.ts';
import { useCoarsePointer } from '../workbench/use-screen.ts';
import { TerminalKeyRow } from './TerminalKeyRow.tsx';

export type { TerminalSource } from '../terminal-state.ts';

const sessionEnded = 1000;

function isSingleCharacter(data: string): boolean {
  return Array.from(data).length === 1;
}

function keptAwayNote(key: string): string {
  return `${key} is disabled in the board terminal`;
}
const noteShownMs = 4000;

interface TerminalNote {
  readonly text: string;
  readonly count: number;
}

interface Attachment {
  readonly parameter: 'session' | 'target';
  readonly value: string;
}

function attachmentOf(source: TerminalSource): Attachment {
  return source.sessionId === undefined
    ? { parameter: 'target', value: source.target }
    : { parameter: 'session', value: source.sessionId };
}

function terminalUrl(attachment: Attachment, size: TerminalSize): URL {
  const url = new URL('/term', window.location.href);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.searchParams.set(attachment.parameter, attachment.value);
  url.searchParams.set('cols', String(size.cols));
  url.searchParams.set('rows', String(size.rows));
  const token = currentToken();
  if (token !== '') url.searchParams.set('token', token);
  return url;
}

export interface TerminalViewProps {
  readonly source: TerminalSource;
  readonly onClosed?: () => void;
  readonly focusOnMount?: boolean;
  readonly onFocused?: () => void;
  readonly appearance: TerminalAppearance;
}

function terminalOptionsOf(appearance: TerminalAppearance) {
  return {
    theme: appearance.theme,
    fontFamily: appearance.fontFamily,
    fontSize: appearance.fontSize,
    cursorStyle: appearance.cursorStyle,
    cursorBlink: appearance.cursorBlink,
  };
}

function screenElementOf(terminal: Terminal, host: HTMLElement): Element {
  return terminal.element?.querySelector('.xterm-screen') ?? host;
}

function reportWheelToApp(terminal: Terminal, host: HTMLElement, send: (data: string) => void) {
  let state = initialWheelState;
  return (event: WheelEvent): boolean => {
    if (terminal.modes.mouseTrackingMode === 'none') return true;
    const screen = screenElementOf(terminal, host).getBoundingClientRect();
    const size = { cols: terminal.cols, rows: terminal.rows };
    const result = wheelReports(
      event,
      state,
      { height: size.rows > 0 ? screen.height / size.rows : 0 },
      size.rows,
      scrollSpeedMultipliers[scrollSpeedSetting.read()],
      pointerCellOf({ x: event.clientX, y: event.clientY }, screen, size),
    );
    state = result.state;
    if (result.reports.length > 0) send(result.reports.join(''));
    return false;
  };
}

function backgroundStyleOf(appearance: TerminalAppearance): CSSProperties {
  const background = appearance.theme.background;
  return background === undefined ? {} : ({ '--terminal-background': background } as CSSProperties);
}

export function TerminalView({
  source,
  onClosed,
  focusOnMount = false,
  onFocused,
  appearance,
}: TerminalViewProps) {
  const container = useRef<HTMLElement>(null);
  const initialAppearance = useRef(appearance);
  const changeAppearance = useRef<((next: TerminalAppearance) => void) | null>(null);
  const closedHandler = useRef(onClosed);
  const focusRequest = useRef({ focusOnMount, onFocused });
  const [note, setNote] = useState<TerminalNote | null>(null);
  const touch = useCoarsePointer();
  const controlOn = useRef(false);
  const [controlShown, setControlShown] = useState(false);
  const pressKeyRowKey = useRef<((key: KeyRowKey) => void) | null>(null);
  useEffect(() => {
    closedHandler.current = onClosed;
    focusRequest.current = { focusOnMount, onFocused };
  });
  const { parameter, value } = attachmentOf(source);
  useEffect(() => {
    const host = container.current;
    if (host === null) return;
    let disposed = false;
    const terminal = new Terminal(terminalOptionsOf(initialAppearance.current));
    const fit = new FitAddon();
    terminal.loadAddon(fit);
    const showNote = (text: string) => {
      setNote((last) => ({ text, count: (last?.count ?? 0) + 1 }));
    };
    terminal.attachCustomKeyEventHandler((event) => {
      if (event.defaultPrevented) return false;
      const suspendingKey = suspendingKeyOf(event);
      if (suspendingKey === null) return true;
      if (event.type === 'keydown') showNote(keptAwayNote(suspendingKey));
      return false;
    });
    terminal.open(host);
    let socket: WebSocket | null = null;
    let sentSize: TerminalSize | null = null;
    const sendFrame = (frame: unknown) => {
      if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(frame));
    };
    const pacer = createInputPacer((chunk) => {
      sendFrame({ type: 'input', data: chunk });
    });
    const exitGuard = createExitGuard();
    const typeIn = (data: string) => {
      if (exitGuard.forwards(data)) pacer.push(data);
      else showNote(exitHeldBackNote);
    };
    const releaseControl = () => {
      controlOn.current = false;
      setControlShown(false);
    };
    const typing = terminal.onData((data) => {
      if (!controlOn.current || !isSingleCharacter(data)) {
        typeIn(data);
        return;
      }
      releaseControl();
      const controlled = controlledInput(data);
      if (controlled.kind === 'kept-away') showNote(keptAwayNote(controlled.key));
      else typeIn(controlled.data);
    });
    pressKeyRowKey.current = (key) => {
      typeIn(
        keyRowInput(key, {
          control: controlOn.current,
          applicationCursor: terminal.modes.applicationCursorKeysMode,
        }),
      );
      releaseControl();
    };
    const binaryTyping = terminal.onBinary((data) => {
      if (isAscii(data)) pacer.push(data);
    });
    terminal.attachCustomWheelEventHandler(
      reportWheelToApp(terminal, host, (reports) => {
        pacer.push(reports);
      }),
    );
    const connect = () => {
      fit.fit();
      const requestedSize = clampSize(terminal);
      sentSize = requestedSize;
      const opened = new WebSocket(terminalUrl({ parameter, value }, requestedSize));
      socket = opened;
      opened.addEventListener('open', () => {
        if (!disposed && sentSize !== null && !sameSize(requestedSize, sentSize)) {
          sendFrame({ type: 'resize', ...sentSize });
        }
      });
      opened.addEventListener('message', (event: MessageEvent<unknown>) => {
        if (!disposed && typeof event.data === 'string') terminal.write(event.data);
      });
      opened.addEventListener('close', (event) => {
        if (disposed) return;
        pacer.stop();
        terminal.write(
          event.code === sessionEnded ? '\r\n[session ended]\r\n' : '\r\n[disconnected]\r\n',
        );
        closedHandler.current?.();
      });
    };
    const hasSize = () => host.clientWidth > 0 && host.clientHeight > 0;
    const refit = () => {
      if (!hasSize()) return;
      if (socket === null) {
        connect();
        return;
      }
      fit.fit();
      const size = clampSize(terminal);
      if (sameSize(sentSize, size)) return;
      sentSize = size;
      sendFrame({ type: 'resize', ...size });
    };
    const observer = new ResizeObserver(refit);
    changeAppearance.current = (next) => {
      Object.assign(terminal.options, terminalOptionsOf(next));
      refit();
    };
    observer.observe(host);
    if (hasSize()) connect();
    if (focusRequest.current.focusOnMount) {
      terminal.focus();
      focusRequest.current.onFocused?.();
    }
    return () => {
      disposed = true;
      changeAppearance.current = null;
      pressKeyRowKey.current = null;
      observer.disconnect();
      pacer.stop();
      typing.dispose();
      binaryTyping.dispose();
      socket?.close();
      terminal.dispose();
    };
  }, [parameter, value]);
  useEffect(() => {
    if (note === null) return;
    const timer = setTimeout(() => {
      setNote(null);
    }, noteShownMs);
    return () => {
      clearTimeout(timer);
    };
  }, [note]);
  useEffect(() => {
    if (initialAppearance.current === appearance) return;
    initialAppearance.current = appearance;
    changeAppearance.current?.(appearance);
  }, [appearance]);
  return (
    <>
      <section
        className="terminal"
        ref={container}
        aria-label="Terminal"
        style={backgroundStyleOf(appearance)}
      />
      {touch && (
        <TerminalKeyRow
          control={controlShown}
          onKey={(key) => {
            pressKeyRowKey.current?.(key);
          }}
          onControlToggle={() => {
            controlOn.current = !controlOn.current;
            setControlShown(controlOn.current);
          }}
        />
      )}
      <p role="status" className="terminal-note">
        {note?.text ?? ''}
      </p>
    </>
  );
}
