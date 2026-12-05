export const momentumTimeConstantMs = 325;
export const momentumStartVelocity = 0.1;
export const momentumStopVelocity = 0.02;
export const longestFrameMs = 64;

export interface MomentumStep {
  readonly distance: number;
  readonly velocity: number;
}

export function momentumStep(velocity: number, elapsedMs: number): MomentumStep {
  const decay = Math.exp(-elapsedMs / momentumTimeConstantMs);
  return {
    distance: velocity * momentumTimeConstantMs * (1 - decay),
    velocity: velocity * decay,
  };
}

export interface FrameClock {
  readonly request: (callback: (time: number) => void) => number;
  readonly cancel: (id: number) => void;
}

export interface Momentum {
  readonly fling: (velocity: number, time: number) => void;
  readonly stop: () => void;
  readonly running: () => boolean;
}

export function createMomentum(clock: FrameClock, onScroll: (distance: number) => void): Momentum {
  let frame: number | null = null;
  let velocity = 0;
  let lastTime = 0;
  const stop = () => {
    if (frame !== null) clock.cancel(frame);
    frame = null;
  };
  const advance = (time: number) => {
    frame = null;
    const elapsed = Math.min(Math.max(time - lastTime, 0), longestFrameMs);
    lastTime = Math.max(lastTime, time);
    if (elapsed > 0) {
      const step = momentumStep(velocity, elapsed);
      velocity = step.velocity;
      onScroll(step.distance);
    }
    if (Math.abs(velocity) >= momentumStopVelocity) frame = clock.request(advance);
  };
  return {
    fling: (releaseVelocity, time) => {
      stop();
      if (Math.abs(releaseVelocity) < momentumStartVelocity) return;
      velocity = releaseVelocity;
      lastTime = time;
      frame = clock.request(advance);
    },
    stop,
    running: () => frame !== null,
  };
}
