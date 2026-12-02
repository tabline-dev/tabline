import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import { useEffect, useRef } from 'react';
import { currentToken } from '../api/token.ts';
import { createInputPacer, isAscii } from '../terminal-input.ts';
import { clampSize, sameSize, type TerminalSize } from '../terminal-size.ts';
import type { TerminalSource } from '../terminal-state.ts';

export type { TerminalSource } from '../terminal-state.ts';

const sessionEnded = 1000;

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
  readonly fontSize?: number;
}

const defaultFontSize = 13;

export function TerminalView({
  source,
  onClosed,
  focusOnMount = false,
  onFocused,
  fontSize = defaultFontSize,
}: TerminalViewProps) {
  const container = useRef<HTMLElement>(null);
  const initialFontSize = useRef(fontSize);
  const changeFontSize = useRef<((size: number) => void) | null>(null);
  const closedHandler = useRef(onClosed);
  const focusRequest = useRef({ focusOnMount, onFocused });
  useEffect(() => {
    closedHandler.current = onClosed;
    focusRequest.current = { focusOnMount, onFocused };
  });
  const { parameter, value } = attachmentOf(source);
  useEffect(() => {
    const host = container.current;
    if (host === null) return;
    let disposed = false;
    const terminal = new Terminal({ cursorBlink: true, fontSize: initialFontSize.current });
    const fit = new FitAddon();
    terminal.loadAddon(fit);
    terminal.attachCustomKeyEventHandler((event) => !event.defaultPrevented);
    terminal.open(host);
    let socket: WebSocket | null = null;
    let sentSize: TerminalSize | null = null;
    const sendFrame = (frame: unknown) => {
      if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(frame));
    };
    const pacer = createInputPacer((chunk) => {
      sendFrame({ type: 'input', data: chunk });
    });
    const typing = terminal.onData((data) => {
      pacer.push(data);
    });
    const binaryTyping = terminal.onBinary((data) => {
      if (isAscii(data)) pacer.push(data);
    });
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
    changeFontSize.current = (size) => {
      if (terminal.options.fontSize === size) return;
      terminal.options.fontSize = size;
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
      changeFontSize.current = null;
      observer.disconnect();
      pacer.stop();
      typing.dispose();
      binaryTyping.dispose();
      socket?.close();
      terminal.dispose();
    };
  }, [parameter, value]);
  useEffect(() => {
    initialFontSize.current = fontSize;
    changeFontSize.current?.(fontSize);
  }, [fontSize]);
  return <section className="terminal" ref={container} aria-label="Terminal" />;
}
