import type { Terminal } from '@xterm/xterm';
import {
  initialWheelState,
  pointerCellOf,
  type ScreenBox,
  type WheelDirection,
  type WheelInput,
  wheelReports,
  wheelSteps,
} from './terminal-wheel.ts';

export interface ScrollPoint {
  readonly x: number;
  readonly y: number;
}

export interface TerminalScroller {
  readonly wheel: (event: WheelEvent) => boolean;
  readonly swipe: (deltaY: number, point: ScrollPoint) => void;
}

function swipeInput(deltaY: number): WheelInput {
  return { deltaY, deltaMode: 0, shiftKey: false, altKey: false, ctrlKey: false };
}

function cursorKeyOf(direction: WheelDirection, applicationCursor: boolean): string {
  return `\x1b${applicationCursor ? 'O' : '['}${direction === 'up' ? 'A' : 'B'}`;
}

export function createTerminalScroller(
  terminal: Terminal,
  screenBox: () => ScreenBox,
  send: (data: string) => void,
  speed: () => number,
): TerminalScroller {
  let state = initialWheelState;
  const appTracksMouse = () => terminal.modes.mouseTrackingMode !== 'none';
  const reportToApp = (input: WheelInput, point: ScrollPoint) => {
    const size = { cols: terminal.cols, rows: terminal.rows };
    const result = wheelReports(
      input,
      state,
      size.rows,
      speed(),
      pointerCellOf(point, screenBox(), size),
    );
    state = result.state;
    if (result.reports.length > 0) send(result.reports.join(''));
  };
  const scrollWithoutMouse = (input: WheelInput) => {
    const steps = wheelSteps(input, state, terminal.rows, speed());
    if (steps === null) return;
    state = steps.state;
    if (steps.count === 0) return;
    if (terminal.buffer.active.type === 'alternate') {
      const key = cursorKeyOf(steps.direction, terminal.modes.applicationCursorKeysMode);
      send(key.repeat(steps.count));
      return;
    }
    terminal.scrollLines(steps.direction === 'up' ? -steps.count : steps.count);
  };
  return {
    wheel: (event) => {
      if (!appTracksMouse()) return true;
      reportToApp(event, { x: event.clientX, y: event.clientY });
      return false;
    },
    swipe: (deltaY, point) => {
      if (appTracksMouse()) reportToApp(swipeInput(deltaY), point);
      else scrollWithoutMouse(swipeInput(deltaY));
    },
  };
}
