export const swipeThresholdPixels = 10;
export const velocityWindowMs = 100;
export const restBeforeLiftMs = 60;
export const maxFlingVelocity = 6;

export interface TouchSwipe {
  readonly start: (y: number, time: number) => void;
  readonly move: (y: number, time: number) => number | null;
  readonly end: (time: number) => number | null;
  readonly cancel: () => void;
}

interface TouchSample {
  readonly y: number;
  readonly time: number;
}

function releaseVelocityOf(samples: readonly TouchSample[], liftTime: number): number {
  const last = samples.at(-1);
  if (last === undefined || liftTime - last.time > restBeforeLiftMs) return 0;
  const oldest = samples.find((sample) => last.time - sample.time <= velocityWindowMs) ?? last;
  const elapsed = last.time - oldest.time;
  if (elapsed <= 0) return 0;
  const velocity = (oldest.y - last.y) / elapsed;
  return Math.max(-maxFlingVelocity, Math.min(maxFlingVelocity, velocity));
}

export function createTouchSwipe(): TouchSwipe {
  let startY: number | null = null;
  let lastY = 0;
  let swiping = false;
  let samples: TouchSample[] = [];
  const reset = () => {
    startY = null;
    swiping = false;
    samples = [];
  };
  return {
    start: (y, time) => {
      startY = y;
      lastY = y;
      swiping = false;
      samples = [{ y, time }];
    },
    move: (y, time) => {
      if (startY === null) return null;
      samples.push({ y, time });
      if (!swiping && Math.abs(y - startY) < swipeThresholdPixels) return null;
      swiping = true;
      const delta = lastY - y;
      lastY = y;
      return delta;
    },
    end: (time) => {
      const velocity = swiping ? releaseVelocityOf(samples, time) : null;
      reset();
      return velocity;
    },
    cancel: reset,
  };
}

export const tapLongestMs = 450;

export type TouchEnding = 'tap' | 'gesture' | 'untracked';

export interface TouchTap {
  readonly start: (x: number, y: number, time: number) => void;
  readonly move: (x: number, y: number) => void;
  readonly end: (time: number) => TouchEnding;
  readonly cancel: () => void;
  readonly touching: () => boolean;
}

interface TouchStart {
  readonly x: number;
  readonly y: number;
  readonly time: number;
}

export function createTouchTap(): TouchTap {
  let started: TouchStart | null = null;
  let moved = false;
  return {
    start: (x, y, time) => {
      started = { x, y, time };
      moved = false;
    },
    move: (x, y) => {
      if (started === null) return;
      if (Math.hypot(x - started.x, y - started.y) >= swipeThresholdPixels) moved = true;
    },
    end: (time) => {
      if (started === null) return 'untracked';
      const held = time - started.time;
      started = null;
      return moved || held >= tapLongestMs ? 'gesture' : 'tap';
    },
    cancel: () => {
      started = null;
    },
    touching: () => started !== null,
  };
}
