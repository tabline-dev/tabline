export interface ImageView {
  readonly scale: number;
  readonly x: number;
  readonly y: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface FrameSize {
  readonly width: number;
  readonly height: number;
}

export const wholeImage: ImageView = { scale: 1, x: 0, y: 0 };
export const largestImageScale = 10;
export const zoomStep = 1.5;
const doubleClickScale = 2.5;
const wheelSensitivity = 0.002;
const pinchSensitivity = 0.01;
const pixelsPerLine = 16;
const largestWheelMove = 200;

function between(lowest: number, value: number, highest: number): number {
  return Math.max(lowest, Math.min(highest, value));
}

export function movedBy(view: ImageView, by: Point, frame: FrameSize): ImageView {
  const reachX = ((view.scale - 1) * frame.width) / 2;
  const reachY = ((view.scale - 1) * frame.height) / 2;
  return {
    scale: view.scale,
    x: between(-reachX, view.x + by.x, reachX),
    y: between(-reachY, view.y + by.y, reachY),
  };
}

export function zoomedAt(
  view: ImageView,
  factor: number,
  fromCentre: Point,
  frame: FrameSize,
): ImageView {
  const scale = between(1, view.scale * factor, largestImageScale);
  const change = scale / view.scale;
  const moved = {
    scale,
    x: fromCentre.x - (fromCentre.x - view.x) * change,
    y: fromCentre.y - (fromCentre.y - view.y) * change,
  };
  return movedBy(moved, { x: 0, y: 0 }, frame);
}

export function toggledAt(view: ImageView, fromCentre: Point, frame: FrameSize): ImageView {
  return view.scale > 1 ? wholeImage : zoomedAt(view, doubleClickScale, fromCentre, frame);
}

export function wheelFactorOf(event: Pick<WheelEvent, 'deltaY' | 'deltaMode' | 'ctrlKey'>): number {
  const pixels = event.deltaMode === 0 ? event.deltaY : event.deltaY * pixelsPerLine;
  const move = between(-largestWheelMove, pixels, largestWheelMove);
  const pinches = event.ctrlKey && Math.abs(move) < 50;
  return Math.exp(-move * (pinches ? pinchSensitivity : wheelSensitivity));
}

export function middleOf(first: Point, second: Point): Point {
  return { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 };
}

export function distanceBetween(first: Point, second: Point): number {
  return Math.hypot(first.x - second.x, first.y - second.y);
}
