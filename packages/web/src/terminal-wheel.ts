export interface WheelInput {
  readonly deltaY: number;
  readonly deltaMode: number;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
}

export type WheelDirection = 'up' | 'down';

export interface WheelState {
  readonly remainder: number;
  readonly direction: WheelDirection | null;
}

export interface CellPosition {
  readonly col: number;
  readonly row: number;
}

export interface WheelReports {
  readonly reports: readonly string[];
  readonly state: WheelState;
}

export const initialWheelState: WheelState = { remainder: 0, direction: null };

const lineDeltaMode = 1;
const pageDeltaMode = 2;
const wheelUpButton = 64;
const wheelDownButton = 65;
const shiftBit = 4;
const altBit = 8;
const ctrlBit = 16;
const roundingSlack = 1e-9;
export const pixelsPerReport = 60;
export const maxReportsPerEvent = 8;

function stepsOf(event: WheelInput, rows: number): number {
  const distance = Math.abs(event.deltaY);
  if (event.deltaMode === lineDeltaMode) return distance;
  if (event.deltaMode === pageDeltaMode) return distance * rows;
  return distance / pixelsPerReport;
}

function buttonCodeOf(event: WheelInput, direction: WheelDirection): number {
  return (
    (direction === 'up' ? wheelUpButton : wheelDownButton) |
    (event.shiftKey ? shiftBit : 0) |
    (event.altKey ? altBit : 0) |
    (event.ctrlKey ? ctrlBit : 0)
  );
}

export interface WheelSteps {
  readonly count: number;
  readonly direction: WheelDirection;
  readonly state: WheelState;
}

export function wheelSteps(
  event: WheelInput,
  state: WheelState,
  rows: number,
  speed: number,
): WheelSteps | null {
  if (event.deltaY === 0) return null;
  const direction: WheelDirection = event.deltaY < 0 ? 'up' : 'down';
  const carried = state.direction === direction ? state.remainder : 0;
  const steps = carried + stepsOf(event, rows) * speed;
  const wholeSteps = Math.floor(steps + roundingSlack);
  const count = Math.min(wholeSteps, maxReportsPerEvent);
  return {
    count,
    direction,
    state: { remainder: count < wholeSteps ? 0 : Math.max(0, steps - wholeSteps), direction },
  };
}

export function wheelReports(
  event: WheelInput,
  state: WheelState,
  rows: number,
  speed: number,
  pointerCell: CellPosition,
): WheelReports {
  const steps = wheelSteps(event, state, rows, speed);
  if (steps === null) return { reports: [], state };
  const report = `\x1b[<${String(buttonCodeOf(event, steps.direction))};${String(pointerCell.col)};${String(pointerCell.row)}M`;
  return {
    reports: Array.from({ length: steps.count }, () => report),
    state: steps.state,
  };
}

export interface ScreenBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

function cellIndexOf(offset: number, length: number, count: number): number {
  if (length <= 0 || count <= 0) return 1;
  const index = Math.floor((offset / length) * count) + 1;
  return Math.min(Math.max(index, 1), count);
}

export function pointerCellOf(
  point: { readonly x: number; readonly y: number },
  screen: ScreenBox,
  size: { readonly cols: number; readonly rows: number },
): CellPosition {
  return {
    col: cellIndexOf(point.x - screen.left, screen.width, size.cols),
    row: cellIndexOf(point.y - screen.top, screen.height, size.rows),
  };
}
