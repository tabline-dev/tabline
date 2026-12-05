import { describe, expect, it } from 'vitest';
import { createTouchSwipe, swipeThresholdPixels } from '../src/terminal-touch.ts';

describe('createTouchSwipe', () => {
  it('treats a touch that moves less than the threshold as a tap', () => {
    const swipe = createTouchSwipe();
    swipe.start(300);
    expect(swipe.move(300 - swipeThresholdPixels + 1)).toBeNull();
    expect(swipe.end()).toBe(false);
  });

  it('reports the finger moving up as scrolling down, from where the swipe started', () => {
    const swipe = createTouchSwipe();
    swipe.start(300);
    expect(swipe.move(280)).toBe(20);
    expect(swipe.move(250)).toBe(30);
    expect(swipe.move(270)).toBe(-20);
    expect(swipe.end()).toBe(true);
  });

  it('starts over after a swipe ends', () => {
    const swipe = createTouchSwipe();
    swipe.start(300);
    swipe.move(200);
    swipe.end();
    swipe.start(100);
    expect(swipe.move(105)).toBeNull();
    expect(swipe.end()).toBe(false);
  });

  it('ignores moves after a cancelled touch', () => {
    const swipe = createTouchSwipe();
    swipe.start(300);
    swipe.cancel();
    expect(swipe.move(100)).toBeNull();
    expect(swipe.end()).toBe(false);
  });
});
