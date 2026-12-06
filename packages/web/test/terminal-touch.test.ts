import { describe, expect, it } from 'vitest';
import {
  createTouchSwipe,
  createTouchTap,
  maxFlingVelocity,
  swipeThresholdPixels,
  tapLongestMs,
} from '../src/terminal-touch.ts';

describe('createTouchSwipe', () => {
  it('treats a touch that moves less than the threshold as a tap', () => {
    const swipe = createTouchSwipe();
    swipe.start(300, 0);
    expect(swipe.move(300 - swipeThresholdPixels + 1, 16)).toBeNull();
    expect(swipe.end(32)).toBeNull();
  });

  it('reports the finger moving up as scrolling down, from where the swipe started', () => {
    const swipe = createTouchSwipe();
    swipe.start(300, 0);
    expect(swipe.move(280, 16)).toBe(20);
    expect(swipe.move(250, 32)).toBe(30);
    expect(swipe.move(270, 48)).toBe(-20);
    expect(swipe.end(48)).not.toBeNull();
  });

  it('starts over after a swipe ends', () => {
    const swipe = createTouchSwipe();
    swipe.start(300, 0);
    swipe.move(200, 16);
    swipe.end(32);
    swipe.start(100, 100);
    expect(swipe.move(105, 116)).toBeNull();
    expect(swipe.end(132)).toBeNull();
  });

  it('ignores moves after a cancelled touch', () => {
    const swipe = createTouchSwipe();
    swipe.start(300, 0);
    swipe.cancel();
    expect(swipe.move(100, 16)).toBeNull();
    expect(swipe.end(32)).toBeNull();
  });

  it('releases with the speed of the last moves, in pixels per millisecond of scrolling down', () => {
    const swipe = createTouchSwipe();
    swipe.start(500, 0);
    swipe.move(480, 16);
    swipe.move(440, 32);
    swipe.move(400, 48);
    expect(swipe.end(50)).toBeCloseTo(100 / 48);
  });

  it('releases a swipe down the screen with a negative speed', () => {
    const swipe = createTouchSwipe();
    swipe.start(100, 0);
    swipe.move(140, 20);
    swipe.move(180, 40);
    expect(swipe.end(40)).toBeCloseTo(-2);
  });

  it('measures the release speed over the last tenth of a second only', () => {
    const swipe = createTouchSwipe();
    swipe.start(800, 0);
    swipe.move(700, 50);
    swipe.move(690, 400);
    swipe.move(680, 450);
    expect(swipe.end(450)).toBeCloseTo(10 / 50);
  });

  it('releases without speed when the finger rested before lifting', () => {
    const swipe = createTouchSwipe();
    swipe.start(500, 0);
    swipe.move(400, 30);
    expect(swipe.end(200)).toBe(0);
  });

  it('releases without speed when no time passed between the moves', () => {
    const swipe = createTouchSwipe();
    swipe.start(500, 10);
    swipe.move(400, 10);
    expect(swipe.end(10)).toBe(0);
  });

  it('caps the release speed so a jittery sample cannot fling for ever', () => {
    const swipe = createTouchSwipe();
    swipe.start(800, 0);
    swipe.move(100, 1);
    expect(swipe.end(1)).toBe(maxFlingVelocity);
  });
});

describe('createTouchTap', () => {
  it('calls a short touch that stays put a tap', () => {
    const tap = createTouchTap();
    tap.start(100, 300, 0);
    tap.move(103, 304);
    expect(tap.end(tapLongestMs - 1)).toBe('tap');
  });

  it('calls a touch that moved the threshold in any direction a gesture, even if it came back', () => {
    const tap = createTouchTap();
    tap.start(100, 300, 0);
    tap.move(100 + swipeThresholdPixels, 300);
    tap.move(100, 300);
    expect(tap.end(50)).toBe('gesture');
  });

  it('calls a touch held as long as a tap may last a gesture, without any movement', () => {
    const tap = createTouchTap();
    tap.start(100, 300, 0);
    expect(tap.end(tapLongestMs)).toBe('gesture');
  });

  it('leaves a cancelled touch, such as one that became a pinch, untracked', () => {
    const tap = createTouchTap();
    tap.start(100, 300, 0);
    tap.cancel();
    expect(tap.end(50)).toBe('untracked');
  });

  it('leaves the end of a touch it never saw start untracked', () => {
    expect(createTouchTap().end(50)).toBe('untracked');
  });

  it('reports whether a touch is down', () => {
    const tap = createTouchTap();
    expect(tap.touching()).toBe(false);
    tap.start(100, 300, 0);
    expect(tap.touching()).toBe(true);
    tap.end(50);
    expect(tap.touching()).toBe(false);
  });
});
