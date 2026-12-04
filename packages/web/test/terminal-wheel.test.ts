import { describe, expect, it } from 'vitest';
import {
  initialWheelState,
  pointerCellOf,
  type WheelInput,
  type WheelState,
  wheelReports,
} from '../src/terminal-wheel.ts';

const pixelMode = 0;
const lineMode = 1;
const pageMode = 2;
const rows = 30;
const pointer = { col: 7, row: 3 };
const up = '\x1b[<64;7;3M';
const down = '\x1b[<65;7;3M';

function wheel(deltaY: number, deltaMode = pixelMode, keys: Partial<WheelInput> = {}): WheelInput {
  return { deltaY, deltaMode, shiftKey: false, altKey: false, ctrlKey: false, ...keys };
}

function scroll(events: readonly WheelInput[], speed = 1, start: WheelState = initialWheelState) {
  let state = start;
  const reports: string[] = [];
  for (const event of events) {
    const result = wheelReports(event, state, rows, speed, pointer);
    reports.push(...result.reports);
    state = result.state;
  }
  return { reports, state };
}

describe('wheelReports', () => {
  it('sends one report per 60 pixels, at the pointer cell', () => {
    expect(scroll([wheel(180)]).reports).toEqual([down, down, down]);
    expect(scroll([wheel(-120)]).reports).toEqual([up, up]);
  });

  it('turns a short browser touchpad swipe into about as many reports as GNOME Terminal sends', () => {
    const swipe = [165, 270.9, 283.1, 270.9, 550.3, 555.9, 543.8, 690.5, 303.8].map((deltaY) =>
      wheel(deltaY),
    );
    const { reports } = scroll(swipe);
    expect(reports.length).toBeGreaterThanOrEqual(24);
    expect(reports.length).toBeLessThanOrEqual(60);
  });

  it('caps the reports of one event and drops the rest of a momentum burst', () => {
    const result = scroll([wheel(1600)]);
    expect(result.reports).toHaveLength(8);
    expect(result.state.remainder).toBe(0);
  });

  it('does not lose slow touchpad movement', () => {
    const swipe = Array.from({ length: 10 }, () => wheel(-24));
    expect(scroll(swipe).reports).toHaveLength(4);
  });

  it('carries the fraction of a report over to the next events', () => {
    const first = scroll([wheel(45)]);
    expect(first.reports).toEqual([]);
    expect(first.state.remainder).toBeCloseTo(0.75);
    expect(scroll([wheel(45)], 1, first.state).reports).toEqual([down]);
  });

  it('drops the carried fraction when the direction changes', () => {
    const { reports } = scroll([wheel(45), wheel(-45), wheel(-45)]);
    expect(reports).toEqual([up]);
  });

  it('counts lines in line mode', () => {
    expect(scroll([wheel(3, lineMode)]).reports).toEqual([down, down, down]);
  });

  it('counts a page as the number of rows in page mode, within the per-event cap', () => {
    expect(scroll([wheel(-1, pageMode)]).reports).toHaveLength(Math.min(rows, 8));
  });

  it('multiplies the reports by the scroll speed', () => {
    expect(scroll([wheel(120)], 2).reports).toHaveLength(4);
    expect(scroll([wheel(120)], 0.5).reports).toHaveLength(1);
  });

  it('adds Shift, Alt and Ctrl to the button code as xterm does', () => {
    const report = (keys: Partial<WheelInput>) => scroll([wheel(-60, pixelMode, keys)]).reports[0];
    expect(report({ shiftKey: true })).toBe('\x1b[<68;7;3M');
    expect(report({ altKey: true })).toBe('\x1b[<72;7;3M');
    expect(report({ ctrlKey: true })).toBe('\x1b[<80;7;3M');
    expect(scroll([wheel(60, pixelMode, { ctrlKey: true, altKey: true })]).reports[0]).toBe(
      '\x1b[<89;7;3M',
    );
  });

  it('ignores an event without vertical movement', () => {
    const start: WheelState = { remainder: 0.5, direction: 'down' };
    const result = wheelReports(wheel(0), start, rows, 1, pointer);
    expect(result.reports).toEqual([]);
    expect(result.state).toBe(start);
  });
});

describe('pointerCellOf', () => {
  const screen = { left: 100, top: 50, width: 800, height: 600 };
  const size = { cols: 80, rows: 30 };

  it('finds the one-based cell under the pointer', () => {
    expect(pointerCellOf({ x: 100, y: 50 }, screen, size)).toEqual({ col: 1, row: 1 });
    expect(pointerCellOf({ x: 125, y: 95 }, screen, size)).toEqual({ col: 3, row: 3 });
    expect(pointerCellOf({ x: 899, y: 649 }, screen, size)).toEqual({ col: 80, row: 30 });
  });

  it('keeps a pointer outside the screen on its nearest cell', () => {
    expect(pointerCellOf({ x: 0, y: 0 }, screen, size)).toEqual({ col: 1, row: 1 });
    expect(pointerCellOf({ x: 2000, y: 2000 }, screen, size)).toEqual({ col: 80, row: 30 });
  });

  it('falls back to the first cell when the screen has no size', () => {
    expect(pointerCellOf({ x: 10, y: 10 }, { left: 0, top: 0, width: 0, height: 0 }, size)).toEqual(
      { col: 1, row: 1 },
    );
  });
});
