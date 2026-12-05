import { Terminal } from '@xterm/xterm';
import { afterEach, describe, expect, it } from 'vitest';
import { createTerminalScroller } from '../src/terminal-scroll.ts';

const screenBox = () => ({ left: 0, top: 0, width: 800, height: 480 });
const touchedAt = { x: 15, y: 25 };
const terminals: Terminal[] = [];

afterEach(() => {
  for (const terminal of terminals.splice(0)) terminal.dispose();
});

async function terminalAfter(...output: readonly string[]) {
  const terminal = new Terminal({ cols: 80, rows: 24 });
  terminals.push(terminal);
  for (const chunk of output) {
    await new Promise<void>((resolve) => {
      terminal.write(chunk, resolve);
    });
  }
  const sent: string[] = [];
  const scroller = createTerminalScroller(
    terminal,
    screenBox,
    (data) => {
      sent.push(data);
    },
    () => 1,
  );
  return { terminal, scroller, sent };
}

const hundredLines = Array.from({ length: 100 }, (_, index) => `line ${String(index)}\r\n`).join(
  '',
);
const alternateScreen = '\x1b[?1049h';
const applicationCursorKeys = '\x1b[?1h';
const sgrMouseTracking = '\x1b[?1000h\x1b[?1006h';

function wheel(deltaY: number) {
  return new WheelEvent('wheel', { deltaY, clientX: touchedAt.x, clientY: touchedAt.y });
}

describe('createTerminalScroller', () => {
  it('moves through the scrollback by a line per 60 pixels of swipe on the normal screen', async () => {
    const { terminal, scroller, sent } = await terminalAfter(hundredLines);
    const bottom = terminal.buffer.active.viewportY;
    scroller.swipe(-180, touchedAt);
    expect(terminal.buffer.active.viewportY).toBe(bottom - 3);
    scroller.swipe(60, touchedAt);
    expect(terminal.buffer.active.viewportY).toBe(bottom - 2);
    expect(sent).toEqual([]);
  });

  it('sends the cursor keys xterm sends for the wheel on the alternate screen', async () => {
    const { terminal, scroller, sent } = await terminalAfter(hundredLines, alternateScreen);
    expect(terminal.buffer.active.type).toBe('alternate');
    scroller.swipe(-120, touchedAt);
    scroller.swipe(60, touchedAt);
    expect(sent).toEqual(['\x1b[A\x1b[A', '\x1b[B']);
  });

  it('sends application cursor keys on the alternate screen when the app asked for them', async () => {
    const { scroller, sent } = await terminalAfter(alternateScreen, applicationCursorKeys);
    scroller.swipe(-60, touchedAt);
    scroller.swipe(120, touchedAt);
    expect(sent).toEqual(['\x1bOA', '\x1bOB\x1bOB']);
  });

  it('sends wheel reports at the touched cell while the app tracks the mouse', async () => {
    const { scroller, sent } = await terminalAfter(alternateScreen, sgrMouseTracking);
    scroller.swipe(120, touchedAt);
    expect(sent).toEqual(['\x1b[<65;2;2M\x1b[<65;2;2M']);
  });

  it('carries part of a step from the wheel over to a swipe', async () => {
    const { scroller, sent } = await terminalAfter(sgrMouseTracking);
    expect(scroller.wheel(wheel(36))).toBe(false);
    scroller.swipe(36, touchedAt);
    expect(sent).toEqual(['\x1b[<65;2;2M']);
  });

  it('leaves the wheel to xterm while the app does not track the mouse', async () => {
    const { scroller, sent } = await terminalAfter(alternateScreen);
    expect(scroller.wheel(wheel(120))).toBe(true);
    expect(sent).toEqual([]);
  });
});
