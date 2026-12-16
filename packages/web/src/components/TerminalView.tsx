import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import { type CSSProperties, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { currentToken } from '../api/token.ts';
import type { TerminalAppearance } from '../terminal-appearance.ts';
import { createExitGuard, exitHeldBackNote } from '../terminal-exit-guard.ts';
import { createFileLinkProvider, type FileMark, visibleFileMarks } from '../terminal-file-links.ts';
import { followImeTyping } from '../terminal-ime.ts';
import { createInputPacer, isAscii } from '../terminal-input.ts';
import {
  controlledInput,
  isControllable,
  type KeyRowKey,
  keyRowInput,
} from '../terminal-key-row.ts';
import { suspendingKeyOf } from '../terminal-keys.ts';
import { keepLinkClicksFromApp } from '../terminal-link-clicks.ts';
import { createMomentum, type FrameClock } from '../terminal-momentum.ts';
import {
  type CellGeometry,
  cellAt,
  createReferenceLinkProvider,
  type PlacedReferenceMark,
  placedReferenceMarksOf,
  type ReferenceMark,
  referenceMarkAt,
  samePlacedMarks,
  visibleReferenceMarks,
} from '../terminal-references.ts';
import { createTerminalScroller, type ScrollPoint } from '../terminal-scroll.ts';
import { clampSize, sameSize, type TerminalSize } from '../terminal-size.ts';
import type { TerminalSource } from '../terminal-state.ts';
import { createTouchSwipe, createTouchTap } from '../terminal-touch.ts';
import { scrollSpeedMultipliers } from '../workbench/appearance.ts';
import { type FileLinks, filePlaceOf } from '../workbench/file-links.ts';
import type { ReferenceLinks, ReferenceSummary } from '../workbench/references.ts';
import { scrollSpeedSetting, terminalKeysSetting } from '../workbench/settings.ts';
import { useStoredSetting } from '../workbench/stored-setting.ts';
import { useArmedControl } from '../workbench/use-armed-control.ts';
import { useCoarsePointer } from '../workbench/use-screen.ts';
import { TerminalKeyRow, TerminalKeysToggle } from './TerminalKeyRow.tsx';

export type { TerminalSource } from '../terminal-state.ts';

const sessionEnded = 1000;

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
  readonly references?: ReferenceLinks;
  readonly files?: FileLinks;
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

function cellGeometryOf(terminal: Terminal): CellGeometry | null {
  const screenElement = terminal.element?.querySelector('.xterm-screen');
  if (terminal.element === undefined || screenElement === null || screenElement === undefined) {
    return null;
  }
  const screenBox = screenElement.getBoundingClientRect();
  const terminalBox = terminal.element.getBoundingClientRect();
  if (terminal.cols === 0 || terminal.rows === 0 || screenBox.width === 0) return null;
  return {
    screenLeft: screenBox.left,
    screenTop: screenBox.top,
    offsetLeft: screenBox.left - terminalBox.left,
    offsetTop: screenBox.top - terminalBox.top,
    cellWidth: screenBox.width / terminal.cols,
    cellHeight: screenBox.height / terminal.rows,
  };
}

interface HoveredReference {
  readonly summary: ReferenceSummary;
  readonly left: number;
  readonly top: number;
  readonly below: boolean;
  readonly row: number;
  readonly column: number;
}

const rowsKeptAboveTooltip = 5;

function hoveredReferenceOf(
  summary: ReferenceSummary,
  cells: CellGeometry,
  column: number,
  row: number,
): HoveredReference {
  const below = row < rowsKeptAboveTooltip;
  return {
    summary,
    left: cells.offsetLeft + column * cells.cellWidth,
    top: cells.offsetTop + (below ? row + 1 : row) * cells.cellHeight,
    below,
    row,
    column,
  };
}

function ReferenceTooltip({ hovered }: { readonly hovered: HoveredReference }) {
  const { summary } = hovered;
  return (
    <div
      role="tooltip"
      className="terminal-reference-tooltip xterm-hover"
      data-side={hovered.below ? 'below' : 'above'}
      style={{ left: hovered.left, top: hovered.top }}
    >
      <span className="terminal-reference-tooltip-heading">
        {summary.heading}
        {summary.state !== undefined && (
          <span className="terminal-reference-tooltip-state" data-state={summary.state}>
            {summary.state}
          </span>
        )}
      </span>
      <span className="terminal-reference-tooltip-text">{summary.text}</span>
    </div>
  );
}

function ReferenceMarks({ marks }: { readonly marks: readonly PlacedReferenceMark[] }) {
  return (
    <div className="terminal-reference-marks" aria-hidden="true">
      {marks.map((mark) => (
        <span
          key={mark.key}
          className="terminal-reference-mark"
          style={{ left: mark.left, top: mark.top, width: mark.width, height: mark.height }}
        />
      ))}
    </div>
  );
}

const animationFrames: FrameClock = {
  request: (callback) => requestAnimationFrame(callback),
  cancel: (id) => {
    cancelAnimationFrame(id);
  },
};

function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function scrollOnSwipe(
  host: HTMLElement,
  onSwipe: (deltaY: number, point: ScrollPoint) => void,
  onTap: (point: ScrollPoint) => boolean,
): () => void {
  const swipe = createTouchSwipe();
  const tap = createTouchTap();
  let caughtFlick = false;
  let lastPoint: ScrollPoint = { x: 0, y: 0 };
  const momentum = createMomentum(animationFrames, (distance) => {
    onSwipe(distance, lastPoint);
  });
  const start = (event: TouchEvent) => {
    const touch = event.touches[0];
    if (event.touches.length === 1 && touch !== undefined) {
      caughtFlick = momentum.running();
      swipe.start(touch.clientY, performance.now());
      tap.start(touch.clientX, touch.clientY, performance.now());
    } else {
      swipe.cancel();
      tap.cancel();
    }
    momentum.stop();
  };
  const move = (event: TouchEvent) => {
    const touch = event.touches[0];
    if (event.touches.length !== 1 || touch === undefined) return;
    tap.move(touch.clientX, touch.clientY);
    const deltaY = swipe.move(touch.clientY, performance.now());
    if (deltaY === null) return;
    event.preventDefault();
    event.stopPropagation();
    lastPoint = { x: touch.clientX, y: touch.clientY };
    onSwipe(deltaY, lastPoint);
  };
  const end = (event: TouchEvent) => {
    const now = performance.now();
    const ending = tap.end(now);
    const lifted = event.changedTouches[0];
    const tappedLink =
      ending === 'tap' &&
      !caughtFlick &&
      lifted !== undefined &&
      onTap({ x: lifted.clientX, y: lifted.clientY });
    if (ending === 'gesture' || (ending === 'tap' && caughtFlick) || tappedLink) {
      event.preventDefault();
    }
    const releaseVelocity = swipe.end(now);
    if (releaseVelocity !== null && !prefersReducedMotion()) momentum.fling(releaseVelocity, now);
  };
  const cancel = () => {
    swipe.cancel();
    tap.cancel();
  };
  const keepLongPressFromXterm = (event: Event) => {
    if (!tap.touching()) return;
    event.preventDefault();
    event.stopPropagation();
  };
  const options = { capture: true, passive: false };
  host.addEventListener('touchstart', start, options);
  host.addEventListener('touchmove', move, options);
  host.addEventListener('touchend', end, options);
  host.addEventListener('touchcancel', cancel, options);
  host.addEventListener('contextmenu', keepLongPressFromXterm, true);
  return () => {
    momentum.stop();
    host.removeEventListener('touchstart', start, options);
    host.removeEventListener('touchmove', move, options);
    host.removeEventListener('touchend', end, options);
    host.removeEventListener('touchcancel', cancel, options);
    host.removeEventListener('contextmenu', keepLongPressFromXterm, true);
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
  references,
  files,
}: TerminalViewProps) {
  const container = useRef<HTMLElement>(null);
  const currentReferences = useRef(references ?? null);
  const currentFiles = useRef(files ?? null);
  const initialAppearance = useRef(appearance);
  const changeAppearance = useRef<((next: TerminalAppearance) => void) | null>(null);
  const closedHandler = useRef(onClosed);
  const focusRequest = useRef({ focusOnMount, onFocused });
  const [note, setNote] = useState<TerminalNote | null>(null);
  const [markLayer, setMarkLayer] = useState<HTMLElement | null>(null);
  const [placedMarks, setPlacedMarks] = useState<readonly PlacedReferenceMark[]>([]);
  const [hovered, setHovered] = useState<HoveredReference | null>(null);
  const placeMarksSoon = useRef<() => void>(() => undefined);
  const touch = useCoarsePointer();
  const keysShown = useStoredSetting(terminalKeysSetting);
  const keyRowId = useId();
  const control = useArmedControl();
  const { isArmed: controlArmed, release: releaseControl } = control;
  const pressKeyRowKey = useRef<((key: KeyRowKey) => void) | null>(null);
  useEffect(() => {
    closedHandler.current = onClosed;
    focusRequest.current = { focusOnMount, onFocused };
    currentReferences.current = references ?? null;
    currentFiles.current = files ?? null;
    placeMarksSoon.current();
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
    setMarkLayer(terminal.element ?? null);
    let shownMarks: readonly ReferenceMark[] = [];
    let shownFileMarks: readonly FileMark[] = [];
    let marksPending = false;
    const placeMarks = () => {
      marksPending = false;
      if (disposed) return;
      const links = currentReferences.current;
      const fileLinks = currentFiles.current;
      const buffer = terminal.buffer.active;
      shownMarks =
        links === null
          ? []
          : visibleReferenceMarks(
              (index) => buffer.getLine(index),
              buffer.viewportY,
              terminal.rows,
              links.exists,
            );
      shownFileMarks =
        fileLinks === null
          ? []
          : visibleFileMarks(
              (index) => buffer.getLine(index),
              buffer.viewportY,
              terminal.rows,
              fileLinks.find,
            );
      const allMarks = [...shownMarks, ...shownFileMarks];
      setHovered((current) =>
        current !== null &&
        !allMarks.some((mark) => mark.row === current.row && mark.firstColumn === current.column)
          ? null
          : current,
      );
      const cells = cellGeometryOf(terminal);
      const placed = cells === null ? [] : placedReferenceMarksOf(allMarks, cells);
      setPlacedMarks((shown) => (samePlacedMarks(shown, placed) ? shown : placed));
    };
    placeMarksSoon.current = () => {
      if (marksPending) return;
      marksPending = true;
      requestAnimationFrame(placeMarks);
    };
    const rendering = terminal.onRender(() => {
      placeMarksSoon.current();
    });
    const scrolling = terminal.onScroll(() => {
      setHovered(null);
      placeMarksSoon.current();
    });
    const isLinkAt = (point: ScrollPoint) => {
      const cells = cellGeometryOf(terminal);
      if (cells === null) return false;
      const { column, row } = cellAt(cells, point.x, point.y);
      return referenceMarkAt([...shownMarks, ...shownFileMarks], column, row) !== undefined;
    };
    const followTapped = (point: ScrollPoint) => {
      const cells = cellGeometryOf(terminal);
      if (cells === null) return false;
      const { column, row } = cellAt(cells, point.x, point.y);
      const tapped = referenceMarkAt(shownMarks, column, row);
      if (tapped !== undefined) {
        currentReferences.current?.follow(tapped.reference);
        return true;
      }
      const tappedFile = referenceMarkAt(shownFileMarks, column, row);
      if (tappedFile === undefined) return false;
      currentFiles.current?.open(tappedFile.file);
      return true;
    };
    const referenceLinks = terminal.registerLinkProvider(
      createReferenceLinkProvider(
        (y) => terminal.buffer.active.getLine(y - 1),
        () => currentReferences.current,
        {
          enter: (reference, range) => {
            const summary = currentReferences.current?.describe?.(reference) ?? null;
            const cells = cellGeometryOf(terminal);
            if (summary === null || cells === null) return;
            const row = range.start.y - 1 - terminal.buffer.active.viewportY;
            setHovered(hoveredReferenceOf(summary, cells, range.start.x - 1, row));
          },
          leave: () => {
            setHovered(null);
          },
        },
      ),
    );
    const fileLinkProvider = terminal.registerLinkProvider(
      createFileLinkProvider(
        (index) => terminal.buffer.active.getLine(index),
        () => currentFiles.current,
        {
          enter: ({ file, row, firstColumn }) => {
            const cells = cellGeometryOf(terminal);
            if (cells === null) return;
            const summary = { heading: file.name, text: filePlaceOf(file) };
            const shownRow = row - terminal.buffer.active.viewportY;
            setHovered(hoveredReferenceOf(summary, cells, firstColumn, shownRow));
          },
          leave: () => {
            setHovered(null);
          },
        },
      ),
    );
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
    const typing = terminal.onData((data) => {
      if (!controlArmed() || !isControllable(data)) {
        typeIn(data);
        return;
      }
      releaseControl();
      const controlled = controlledInput(data);
      if (controlled.keptAway !== null) showNote(keptAwayNote(controlled.keptAway));
      if (controlled.data !== '') typeIn(controlled.data);
    });
    pressKeyRowKey.current = (key) => {
      typeIn(
        keyRowInput(key, {
          control: controlArmed(),
          applicationCursor: terminal.modes.applicationCursorKeysMode,
        }),
      );
      releaseControl();
    };
    const stopImeTyping =
      terminal.textarea === undefined
        ? () => undefined
        : followImeTyping(host, terminal.textarea, (data) => {
            terminal.input(data, true);
          });
    const binaryTyping = terminal.onBinary((data) => {
      if (isAscii(data)) pacer.push(data);
    });
    const scroller = createTerminalScroller(
      terminal,
      () => screenElementOf(terminal, host).getBoundingClientRect(),
      (data) => {
        pacer.push(data);
      },
      () => scrollSpeedMultipliers[scrollSpeedSetting.read()],
    );
    terminal.attachCustomWheelEventHandler(scroller.wheel);
    const stopSwipeScrolling = scrollOnSwipe(host, scroller.swipe, followTapped);
    const stopKeepingLinkClicks = keepLinkClicksFromApp(host, {
      appTracksMouse: () => terminal.modes.mouseTrackingMode !== 'none',
      isLink: isLinkAt,
      follow: (point) => {
        setHovered(null);
        terminal.focus();
        followTapped(point);
      },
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
      stopSwipeScrolling();
      stopKeepingLinkClicks();
      stopImeTyping();
      pacer.stop();
      typing.dispose();
      binaryTyping.dispose();
      rendering.dispose();
      scrolling.dispose();
      placeMarksSoon.current = () => undefined;
      referenceLinks.dispose();
      fileLinkProvider.dispose();
      socket?.close();
      terminal.dispose();
    };
  }, [parameter, value, controlArmed, releaseControl]);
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
  const keysToggle = (
    <TerminalKeysToggle
      shown={keysShown}
      controlLatched={control.armed && !keysShown}
      controls={keyRowId}
      onToggle={() => {
        terminalKeysSetting.write(!keysShown);
      }}
    />
  );
  return (
    <>
      <div className="terminal-stage">
        <section
          className="terminal"
          ref={container}
          aria-label="Terminal"
          style={backgroundStyleOf(appearance)}
        />
        {markLayer !== null &&
          createPortal(
            <>
              <ReferenceMarks marks={placedMarks} />
              {hovered !== null && <ReferenceTooltip hovered={hovered} />}
            </>,
            markLayer,
          )}
        {touch && keysToggle}
      </div>
      {touch && keysShown && (
        <TerminalKeyRow
          id={keyRowId}
          control={control.armed}
          onKey={(key) => {
            pressKeyRowKey.current?.(key);
          }}
          onControlToggle={control.toggle}
        />
      )}
      <p role="status" className="terminal-note">
        {note?.text ?? ''}
      </p>
    </>
  );
}
