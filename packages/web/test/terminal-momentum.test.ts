import { describe, expect, it } from 'vitest';
import {
  createMomentum,
  type FrameClock,
  momentumStartVelocity,
  momentumStep,
  momentumStopVelocity,
  momentumTimeConstantMs,
} from '../src/terminal-momentum.ts';

function fakeFrames() {
  let pending = new Map<number, (time: number) => void>();
  let nextId = 1;
  const clock: FrameClock = {
    request: (callback) => {
      const id = nextId;
      nextId += 1;
      pending.set(id, callback);
      return id;
    },
    cancel: (id) => {
      pending.delete(id);
    },
  };
  const runFrame = (time: number) => {
    const due = pending;
    pending = new Map();
    for (const callback of due.values()) callback(time);
  };
  return { clock, runFrame, waiting: () => pending.size };
}

function flingAndRun(velocity: number, frames: number) {
  const { clock, runFrame, waiting } = fakeFrames();
  const scrolled: number[] = [];
  const momentum = createMomentum(clock, (distance) => {
    scrolled.push(distance);
  });
  momentum.fling(velocity, 0);
  for (let frame = 1; frame <= frames && waiting() > 0; frame += 1) runFrame(frame * 16);
  return { scrolled, momentum, waiting };
}

describe('momentumStep', () => {
  it('slows down by friction, losing about two thirds of its speed in one time constant', () => {
    const step = momentumStep(2, momentumTimeConstantMs);
    expect(step.velocity).toBeCloseTo(2 / Math.E);
  });

  it('covers the distance the decaying speed travels in the elapsed time', () => {
    const step = momentumStep(2, momentumTimeConstantMs);
    expect(step.distance).toBeCloseTo(2 * momentumTimeConstantMs * (1 - 1 / Math.E));
  });

  it('keeps the direction of the release', () => {
    const step = momentumStep(-1, 16);
    expect(step.distance).toBeLessThan(0);
    expect(step.velocity).toBeLessThan(0);
  });

  it('adds up to the same distance in small frames as in one long one', () => {
    let velocity = 1.5;
    let travelled = 0;
    for (let frame = 0; frame < 10; frame += 1) {
      const step = momentumStep(velocity, 16);
      travelled += step.distance;
      velocity = step.velocity;
    }
    expect(travelled).toBeCloseTo(momentumStep(1.5, 160).distance);
  });
});

describe('createMomentum', () => {
  it('keeps scrolling after the release, a little less each frame', () => {
    const { scrolled } = flingAndRun(2, 5);
    expect(scrolled).toHaveLength(5);
    expect(scrolled[0]).toBeGreaterThan(scrolled[4] ?? Infinity);
    expect(scrolled.every((distance) => distance > 0)).toBe(true);
  });

  it('stops by itself once the speed falls under the stop speed', () => {
    const { scrolled, waiting, momentum } = flingAndRun(2, 1000);
    expect(waiting()).toBe(0);
    expect(momentum.running()).toBe(false);
    const travelled = scrolled.reduce((sum, distance) => sum + distance, 0);
    expect(travelled).toBeLessThan(2 * momentumTimeConstantMs);
    expect(travelled).toBeGreaterThan(2 * momentumTimeConstantMs - momentumStopVelocity * 1000);
  });

  it('does not start for a slow release', () => {
    const { scrolled, waiting } = flingAndRun(momentumStartVelocity / 2, 10);
    expect(scrolled).toEqual([]);
    expect(waiting()).toBe(0);
  });

  it('stops at once when asked, before the next frame', () => {
    const { clock, runFrame, waiting } = fakeFrames();
    const scrolled: number[] = [];
    const momentum = createMomentum(clock, (distance) => {
      scrolled.push(distance);
    });
    momentum.fling(3, 0);
    runFrame(16);
    momentum.stop();
    runFrame(32);
    expect(scrolled).toHaveLength(1);
    expect(waiting()).toBe(0);
    expect(momentum.running()).toBe(false);
  });

  it('replaces a running fling with a new one', () => {
    const { clock, runFrame, waiting } = fakeFrames();
    const scrolled: number[] = [];
    const momentum = createMomentum(clock, (distance) => {
      scrolled.push(distance);
    });
    momentum.fling(3, 0);
    momentum.fling(-3, 0);
    expect(waiting()).toBe(1);
    runFrame(16);
    expect(scrolled).toHaveLength(1);
    expect(scrolled[0]).toBeLessThan(0);
  });

  it('counts no time from before the release when the first frame was stamped earlier', () => {
    const { clock, runFrame } = fakeFrames();
    const scrolled: number[] = [];
    const momentum = createMomentum(clock, (distance) => {
      scrolled.push(distance);
    });
    momentum.fling(2, 100);
    runFrame(95);
    runFrame(111);
    expect(scrolled).toHaveLength(1);
    expect(scrolled[0]).toBeCloseTo(momentumStep(2, 11).distance);
  });

  it('jumps no further than a few frames after the page was hidden for a while', () => {
    const { clock, runFrame } = fakeFrames();
    const scrolled: number[] = [];
    const momentum = createMomentum(clock, (distance) => {
      scrolled.push(distance);
    });
    momentum.fling(2, 0);
    runFrame(5000);
    expect(scrolled[0]).toBeLessThan(momentumStep(2, 100).distance);
  });
});
