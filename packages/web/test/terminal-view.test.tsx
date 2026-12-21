import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TerminalAppearance } from '../src/terminal-appearance.ts';
import { tapLongestMs } from '../src/terminal-touch.ts';
import {
  createGboard,
  screenLineOf,
  typedWord,
  userSentence,
  userSentenceOnGboard,
} from './gboard.ts';
import { emulateReducedMotion, emulateTouchScreen } from './screen-width.ts';

interface TerminalOptions {
  fontSize?: number;
  fontFamily?: string;
  theme?: object;
  cursorStyle?: string;
  cursorBlink?: boolean;
}

const trackerLook: TerminalAppearance = {
  theme: {},
  fontFamily: 'courier-new, courier, monospace',
  fontSize: 13,
  cursorStyle: 'block',
  cursorBlink: true,
};

const systemLook: TerminalAppearance = {
  theme: { foreground: '#ffffff', background: '#300a24', red: '#c01c28' },
  fontFamily: '"Ubuntu Sans Mono", monospace',
  fontSize: 17,
  cursorStyle: 'bar',
  cursorBlink: false,
};

const withFontSize = (fontSize: number): TerminalAppearance => ({ ...trackerLook, fontSize });

const {
  fitCalls,
  fitResult,
  terminalSize,
  keyHandler,
  dataHandler,
  createdOptions,
  wheelHandler,
  mouseTracking,
  cursorKeys,
  scrolledLines,
  linkProviders,
  bufferLines,
  terminalEvents,
  viewport,
} = vi.hoisted(() => ({
  terminalEvents: { render: [] as (() => void)[], scroll: [] as (() => void)[] },
  viewport: { y: 0 },
  scrolledLines: [] as number[],
  linkProviders: [] as {
    provideLinks: (y: number, callback: (links: unknown[] | undefined) => void) => void;
  }[],
  bufferLines: new Map<number, string>(),
  mouseTracking: { mode: 'none' },
  cursorKeys: { application: false },
  createdOptions: [] as TerminalOptions[],
  keyHandler: { current: null as ((event: KeyboardEvent) => boolean) | null },
  dataHandler: { current: null as ((data: string) => void) | null },
  wheelHandler: { current: null as ((event: WheelEvent) => boolean) | null },
  fitCalls: { count: 0 },
  fitResult: { cols: 132, rows: 43 },
  terminalSize: { cols: 80, rows: 24 },
}));

vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    options: TerminalOptions;
    constructor(options: TerminalOptions = {}) {
      this.options = { ...options };
      createdOptions.push(this.options);
    }
    get cols() {
      return terminalSize.cols;
    }
    get rows() {
      return terminalSize.rows;
    }
    textarea: HTMLTextAreaElement | undefined;
    element: HTMLElement | undefined;
    loadAddon() {}
    open(host: HTMLElement) {
      this.textarea = document.createElement('textarea');
      host.append(this.textarea);
      this.element = document.createElement('div');
      this.element.className = 'xterm';
      const screenElement = document.createElement('div');
      screenElement.className = 'xterm-screen';
      screenElement.getBoundingClientRect = () =>
        DOMRect.fromRect({
          x: 0,
          y: 0,
          width: terminalSize.cols * 10,
          height: terminalSize.rows * 20,
        });
      this.element.append(screenElement);
      host.append(this.element);
    }
    onRender(handler: () => void) {
      terminalEvents.render.push(handler);
      return { dispose() {} };
    }
    onScroll(handler: () => void) {
      terminalEvents.scroll.push(handler);
      return { dispose() {} };
    }
    input(data: string) {
      dataHandler.current?.(data);
    }
    focus() {}
    scrollLines(amount: number) {
      scrolledLines.push(amount);
    }
    write() {}
    dispose() {}
    onData(handler: (data: string) => void) {
      dataHandler.current = handler;
      return { dispose() {} };
    }
    onBinary() {
      return { dispose() {} };
    }
    attachCustomKeyEventHandler(handler: (event: KeyboardEvent) => boolean) {
      keyHandler.current = handler;
    }
    attachCustomWheelEventHandler(handler: (event: WheelEvent) => boolean) {
      wheelHandler.current = handler;
    }
    registerLinkProvider(provider: (typeof linkProviders)[number]) {
      linkProviders.push(provider);
      return {
        dispose() {
          linkProviders.splice(linkProviders.indexOf(provider), 1);
        },
      };
    }
    get buffer() {
      return {
        active: {
          type: 'normal',
          get viewportY() {
            return viewport.y;
          },
          getLine(y: number) {
            const text = bufferLines.get(y);
            return text === undefined
              ? undefined
              : {
                  length: text.length,
                  getCell: (x: number) => ({ getChars: () => text[x] ?? '', getWidth: () => 1 }),
                };
          },
        },
      };
    }
    get modes() {
      return {
        mouseTrackingMode: mouseTracking.mode,
        applicationCursorKeysMode: cursorKeys.application,
      };
    }
  },
}));
vi.mock('@xterm/xterm/css/xterm.css', () => ({}));
vi.mock('@xterm/addon-fit', () => ({
  FitAddon: class {
    fit() {
      fitCalls.count += 1;
      terminalSize.cols = fitResult.cols;
      terminalSize.rows = fitResult.rows;
    }
  },
}));

class FakeSocket extends EventTarget {
  static readonly OPEN = 1;
  static instances: FakeSocket[] = [];
  readonly url: string;
  readyState = FakeSocket.OPEN;
  readonly sent: string[] = [];

  constructor(url: URL | string) {
    super();
    this.url = String(url);
    FakeSocket.instances.push(this);
  }

  send(frame: string): void {
    this.sent.push(frame);
  }

  close(): void {}
}

let resizeCallback: () => void = () => undefined;

class FakeResizeObserver {
  constructor(callback: () => void) {
    resizeCallback = callback;
  }
  observe() {}
  disconnect() {}
}

function setHostSize(host: Element, width: number, height: number): void {
  Object.defineProperty(host, 'clientWidth', { configurable: true, value: width });
  Object.defineProperty(host, 'clientHeight', { configurable: true, value: height });
}

const { TerminalView } = await import('../src/components/TerminalView.tsx');

function sizeOf(socket: FakeSocket | undefined): { cols: string | null; rows: string | null } {
  const url = new URL(socket?.url ?? 'ws://unset');
  return { cols: url.searchParams.get('cols'), rows: url.searchParams.get('rows') };
}

describe('TerminalView sizing', () => {
  beforeEach(() => {
    fitCalls.count = 0;
    fitResult.cols = 132;
    fitResult.rows = 43;
    terminalSize.cols = 80;
    terminalSize.rows = 24;
    FakeSocket.instances = [];
    vi.stubGlobal('WebSocket', FakeSocket);
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('opens no socket while the host has no size', () => {
    render(<TerminalView source={{ target: 'tabline-1' }} appearance={trackerLook} />);
    act(() => {
      resizeCallback();
    });
    expect(fitCalls.count).toBe(0);
    expect(FakeSocket.instances).toHaveLength(0);
  });

  it('connects once at the real size when the host first gets one', () => {
    const { container } = render(
      <TerminalView source={{ target: 'tabline-1' }} appearance={trackerLook} />,
    );
    const host = container.querySelector('section');
    if (host === null) throw new Error('no terminal host');
    setHostSize(host, 800, 600);
    act(() => {
      resizeCallback();
    });
    expect(fitCalls.count).toBe(1);
    expect(FakeSocket.instances).toHaveLength(1);
    expect(sizeOf(FakeSocket.instances[0])).toEqual({ cols: '132', rows: '43' });
    expect(FakeSocket.instances[0]?.sent).toEqual([]);
  });

  it('sends a resize frame when a connected host changes size later', () => {
    const { container } = render(
      <TerminalView source={{ target: 'tabline-1' }} appearance={trackerLook} />,
    );
    const host = container.querySelector('section');
    if (host === null) throw new Error('no terminal host');
    setHostSize(host, 800, 600);
    act(() => {
      resizeCallback();
    });
    fitResult.cols = 100;
    fitResult.rows = 30;
    act(() => {
      resizeCallback();
    });
    expect(FakeSocket.instances).toHaveLength(1);
    expect(FakeSocket.instances[0]?.sent.map((frame): unknown => JSON.parse(frame))).toEqual([
      { type: 'resize', cols: 100, rows: 30 },
    ]);
  });

  it('fits at mount when the host already has a size', () => {
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get: () => 500,
    });
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
      configurable: true,
      get: () => 400,
    });
    try {
      render(<TerminalView source={{ target: 'tabline-1' }} appearance={trackerLook} />);
      expect(fitCalls.count).toBe(1);
      expect(sizeOf(FakeSocket.instances[0])).toEqual({ cols: '132', rows: '43' });
    } finally {
      Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth');
      Reflect.deleteProperty(HTMLElement.prototype, 'clientHeight');
    }
  });
});

describe('TerminalView keys', () => {
  beforeEach(() => {
    keyHandler.current = null;
    vi.stubGlobal('WebSocket', FakeSocket);
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const terminalTakes = (init: KeyboardEventInit, takenByPage = false): boolean | undefined => {
    const event = new KeyboardEvent('keydown', { ...init, cancelable: true });
    if (takenByPage) event.preventDefault();
    return keyHandler.current?.(event);
  };

  it('keeps a key the page already took as a shortcut away from the terminal', () => {
    render(<TerminalView source={{ target: 'tabline-1' }} appearance={trackerLook} />);
    expect(terminalTakes({ key: 'w', code: 'KeyW', altKey: true }, true)).toBe(false);
    expect(terminalTakes({ key: '2', code: 'Digit2', altKey: true }, true)).toBe(false);
  });

  it('passes every key the page did not take to the terminal', () => {
    render(<TerminalView source={{ target: 'tabline-1' }} appearance={trackerLook} />);
    expect(terminalTakes({ key: 'a', code: 'KeyA' })).toBe(true);
    expect(terminalTakes({ key: 'c', code: 'KeyC', ctrlKey: true })).toBe(true);
    expect(terminalTakes({ key: 'k', code: 'KeyK', ctrlKey: true })).toBe(true);
    expect(terminalTakes({ key: '5', code: 'Digit5', altKey: true })).toBe(true);
    expect(terminalTakes({ key: 'Dead', code: 'KeyN', altKey: true })).toBe(true);
  });

  it('keeps Ctrl+Z and Ctrl+Backslash from the session so its process is never suspended or killed', () => {
    render(<TerminalView source={{ target: 'tabline-1' }} appearance={trackerLook} />);
    expect(terminalTakes({ key: 'z', code: 'KeyZ', ctrlKey: true })).toBe(false);
    expect(terminalTakes({ key: 'Z', code: 'KeyZ', ctrlKey: true, shiftKey: true })).toBe(false);
    expect(terminalTakes({ key: '\\', code: 'Backslash', ctrlKey: true })).toBe(false);
    expect(terminalTakes({ key: 'z', code: 'KeyZ', metaKey: true })).toBe(false);
    expect(terminalTakes({ key: '\\', code: 'Backslash', metaKey: true })).toBe(false);
  });

  it('keeps Ctrl+4 away too, since the terminal sends it as Ctrl+Backslash', () => {
    render(<TerminalView source={{ target: 'tabline-1' }} appearance={trackerLook} />);
    expect(terminalTakes({ key: '4', code: 'Digit4', ctrlKey: true })).toBe(false);
    expect(terminalTakes({ key: '4', code: 'Digit4' })).toBe(true);
  });

  it('passes a backslash typed with AltGr, which browsers report as Ctrl+Alt', () => {
    render(<TerminalView source={{ target: 'tabline-1' }} appearance={trackerLook} />);
    const altGraph = { ctrlKey: true, altKey: true, modifierAltGraph: true };
    expect(terminalTakes({ key: '\\', code: 'Minus', ...altGraph })).toBe(true);
    expect(terminalTakes({ key: '\\', code: 'IntlBackslash', ...altGraph })).toBe(true);
  });

  it('keeps Ctrl+Alt+Z and Ctrl+Alt+Backslash away when they are not AltGr', () => {
    render(<TerminalView source={{ target: 'tabline-1' }} appearance={trackerLook} />);
    expect(terminalTakes({ key: 'z', code: 'KeyZ', ctrlKey: true, altKey: true })).toBe(false);
    expect(terminalTakes({ key: '\\', code: 'Backslash', ctrlKey: true, altKey: true })).toBe(
      false,
    );
  });

  it('keeps a suspending key away on every keyboard layout by its physical key', () => {
    render(<TerminalView source={{ target: 'tabline-1' }} appearance={trackerLook} />);
    expect(terminalTakes({ key: 'я', code: 'KeyZ', ctrlKey: true })).toBe(false);
  });

  it('still passes Ctrl+C, Ctrl+D and a plain z to the session', () => {
    render(<TerminalView source={{ target: 'tabline-1' }} appearance={trackerLook} />);
    expect(terminalTakes({ key: 'c', code: 'KeyC', ctrlKey: true })).toBe(true);
    expect(terminalTakes({ key: 'd', code: 'KeyD', ctrlKey: true })).toBe(true);
    expect(terminalTakes({ key: 'z', code: 'KeyZ' })).toBe(true);
    expect(terminalTakes({ key: '\\', code: 'Backslash' })).toBe(true);
  });

  it('says the key is disabled in the board terminal when it keeps one away', () => {
    vi.useFakeTimers();
    try {
      render(<TerminalView source={{ target: 'tabline-1' }} appearance={trackerLook} />);
      const note = screen.getByRole('status');
      expect(note.textContent).toBe('');
      act(() => {
        terminalTakes({ key: 'z', code: 'KeyZ', ctrlKey: true });
      });
      expect(note.textContent).toBe('Ctrl+Z is disabled in the board terminal');
      act(() => {
        terminalTakes({ key: '\\', code: 'Backslash', ctrlKey: true });
      });
      expect(note.textContent).toBe('Ctrl+\\ is disabled in the board terminal');
      act(() => {
        vi.advanceTimersByTime(4000);
      });
      expect(note.textContent).toBe('');
    } finally {
      vi.useRealTimers();
    }
  });

  it('says nothing when the key that comes back up is a kept-away one', () => {
    render(<TerminalView source={{ target: 'tabline-1' }} appearance={trackerLook} />);
    const event = new KeyboardEvent('keyup', { key: 'z', code: 'KeyZ', ctrlKey: true });
    act(() => {
      expect(keyHandler.current?.(event)).toBe(false);
    });
    expect(screen.getByRole('status').textContent).toBe('');
  });
});

describe('TerminalView typing /exit', () => {
  beforeEach(() => {
    dataHandler.current = null;
    FakeSocket.instances = [];
    vi.stubGlobal('WebSocket', FakeSocket);
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function connectedTerminal() {
    const { container } = render(
      <TerminalView source={{ target: 'tabline-1' }} appearance={trackerLook} />,
    );
    const host = container.querySelector('section');
    if (host === null) throw new Error('no terminal host');
    setHostSize(host, 800, 600);
    act(() => {
      resizeCallback();
    });
    const type = (...keys: readonly string[]) => {
      act(() => {
        for (const key of keys) dataHandler.current?.(key);
        vi.advanceTimersByTime(100);
      });
    };
    const sentInput = () =>
      (FakeSocket.instances[0]?.sent ?? [])
        .map((frame) => JSON.parse(frame) as { type: string; data?: string })
        .filter((frame) => frame.type === 'input')
        .map((frame) => frame.data)
        .join('');
    return { type, sentInput };
  }

  it('holds back the Enter that would submit /exit and says how to end the session', () => {
    const { type, sentInput } = connectedTerminal();
    type('/', 'e', 'x', 'i', 't', '\r');
    expect(sentInput()).toBe('/exit');
    expect(screen.getByRole('status').textContent).toBe(
      'Closing the session from the board is off; use End session in the session settings',
    );
    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('sends the Enter of any other line and says nothing', () => {
    const { type, sentInput } = connectedTerminal();
    type('/', 'h', 'e', 'l', 'p', '\r');
    expect(sentInput()).toBe('/help\r');
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('sends a pasted /exit with its Enter as it is', () => {
    const { type, sentInput } = connectedTerminal();
    type('/exit\r');
    expect(sentInput()).toBe('/exit\r');
  });
});

describe('TerminalView font', () => {
  beforeEach(() => {
    createdOptions.length = 0;
    fitCalls.count = 0;
    fitResult.cols = 132;
    fitResult.rows = 43;
    FakeSocket.instances = [];
    vi.stubGlobal('WebSocket', FakeSocket);
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('opens the terminal with the given colours, font and cursor', () => {
    render(<TerminalView source={{ target: 'tabline-1' }} appearance={systemLook} />);
    expect(createdOptions).toEqual([
      {
        theme: systemLook.theme,
        fontFamily: systemLook.fontFamily,
        fontSize: 17,
        cursorStyle: 'bar',
        cursorBlink: false,
      },
    ]);
  });

  it('hands the terminal background to the page around the cells', () => {
    const { container, rerender } = render(
      <TerminalView source={{ target: 'tabline-1' }} appearance={systemLook} />,
    );
    const host = container.querySelector<HTMLElement>('section');
    expect(host?.style.getPropertyValue('--terminal-background')).toBe('#300a24');
    rerender(<TerminalView source={{ target: 'tabline-1' }} appearance={trackerLook} />);
    expect(host?.style.getPropertyValue('--terminal-background')).toBe('');
  });

  it('switches colours, font and cursor in place, refits and keeps the connection', () => {
    const { container, rerender } = render(
      <TerminalView source={{ target: 'tabline-1' }} appearance={trackerLook} />,
    );
    const host = container.querySelector('section');
    if (host === null) throw new Error('no terminal host');
    setHostSize(host, 800, 600);
    act(() => {
      resizeCallback();
    });
    fitResult.cols = 100;
    fitResult.rows = 30;
    rerender(<TerminalView source={{ target: 'tabline-1' }} appearance={systemLook} />);
    expect(createdOptions).toHaveLength(1);
    expect(createdOptions[0]).toEqual({
      theme: systemLook.theme,
      fontFamily: systemLook.fontFamily,
      fontSize: 17,
      cursorStyle: 'bar',
      cursorBlink: false,
    });
    expect(FakeSocket.instances).toHaveLength(1);
    expect(FakeSocket.instances[0]?.sent.map((frame): unknown => JSON.parse(frame))).toEqual([
      { type: 'resize', cols: 100, rows: 30 },
    ]);
  });

  it('changes the font size in place, refits and tells the server the new size', () => {
    const { container, rerender } = render(
      <TerminalView source={{ target: 'tabline-1' }} appearance={withFontSize(13)} />,
    );
    const host = container.querySelector('section');
    if (host === null) throw new Error('no terminal host');
    setHostSize(host, 800, 600);
    act(() => {
      resizeCallback();
    });
    fitResult.cols = 110;
    fitResult.rows = 36;
    rerender(<TerminalView source={{ target: 'tabline-1' }} appearance={withFontSize(15)} />);
    expect(createdOptions).toHaveLength(1);
    expect(createdOptions[0]?.fontSize).toBe(15);
    expect(FakeSocket.instances).toHaveLength(1);
    expect(FakeSocket.instances[0]?.sent.map((frame): unknown => JSON.parse(frame))).toEqual([
      { type: 'resize', cols: 110, rows: 36 },
    ]);
  });

  it('sends no resize while a hidden terminal changes its font size', () => {
    const { rerender } = render(
      <TerminalView source={{ target: 'tabline-1' }} appearance={withFontSize(13)} />,
    );
    rerender(<TerminalView source={{ target: 'tabline-1' }} appearance={withFontSize(15)} />);
    expect(createdOptions[0]?.fontSize).toBe(15);
    expect(fitCalls.count).toBe(0);
    expect(FakeSocket.instances).toHaveLength(0);
  });
});

describe('TerminalView wheel', () => {
  beforeEach(() => {
    localStorage.clear();
    wheelHandler.current = null;
    mouseTracking.mode = 'none';
    fitResult.cols = 80;
    fitResult.rows = 24;
    FakeSocket.instances = [];
    vi.stubGlobal('WebSocket', FakeSocket);
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const connectedTerminal = () => {
    const { container } = render(
      <TerminalView source={{ target: 'tabline-1' }} appearance={trackerLook} />,
    );
    const host = container.querySelector('section');
    if (host === null) throw new Error('no terminal host');
    setHostSize(host, 800, 480);
    host.getBoundingClientRect = () => new DOMRect(0, 0, 800, 480);
    act(() => {
      resizeCallback();
    });
  };

  const scrollDown = (deltaY: number) =>
    wheelHandler.current?.(new WheelEvent('wheel', { deltaY, clientX: 15, clientY: 25 }));

  const sentInput = () =>
    FakeSocket.instances[0]?.sent
      .map((frame) => JSON.parse(frame) as { type: string; data?: string })
      .filter((frame) => frame.type === 'input')
      .map((frame) => frame.data);

  it('sends a wheel report per 60 pixels at the pointer cell while the app tracks the mouse', () => {
    connectedTerminal();
    mouseTracking.mode = 'vt200';
    expect(scrollDown(120)).toBe(false);
    expect(sentInput()).toEqual(['\x1b[<65;2;2M\x1b[<65;2;2M']);
  });

  it('carries part of a report over to the next wheel event', () => {
    connectedTerminal();
    mouseTracking.mode = 'any';
    scrollDown(36);
    scrollDown(36);
    expect(sentInput()).toEqual(['\x1b[<65;2;2M']);
  });

  it('scrolls at the chosen speed', () => {
    localStorage.setItem('tracker.scrollSpeed', 'fast');
    connectedTerminal();
    mouseTracking.mode = 'vt200';
    scrollDown(60);
    expect(sentInput()).toEqual(['\x1b[<65;2;2M\x1b[<65;2;2M']);
  });

  it('leaves the wheel to the terminal while the app does not track the mouse', () => {
    connectedTerminal();
    expect(scrollDown(40)).toBe(true);
    expect(sentInput()).toEqual([]);
  });
});

describe('TerminalView touch scrolling', () => {
  beforeEach(() => {
    localStorage.clear();
    scrolledLines.length = 0;
    mouseTracking.mode = 'none';
    fitResult.cols = 80;
    fitResult.rows = 24;
    FakeSocket.instances = [];
    vi.stubGlobal('WebSocket', FakeSocket);
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
    vi.useFakeTimers({
      toFake: [
        'requestAnimationFrame',
        'cancelAnimationFrame',
        'performance',
        'setTimeout',
        'clearTimeout',
      ],
    });
  });

  afterEach(() => {
    emulateReducedMotion(false);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const connectedHost = (): HTMLElement => {
    const { container } = render(
      <TerminalView source={{ target: 'tabline-1' }} appearance={trackerLook} />,
    );
    const host = container.querySelector('section');
    if (host === null) throw new Error('no terminal host');
    setHostSize(host, 800, 480);
    host.getBoundingClientRect = () => new DOMRect(0, 0, 800, 480);
    act(() => {
      resizeCallback();
    });
    return host;
  };

  const point = (clientY: number) => [{ identifier: 0, clientX: 15, clientY }];

  const swipe = (host: HTMLElement, fromY: number, ...throughY: readonly number[]) => {
    fireEvent.touchStart(host, { touches: point(fromY), changedTouches: point(fromY) });
    const moves = throughY.map((clientY) =>
      fireEvent.touchMove(host, { touches: point(clientY), changedTouches: point(clientY) }),
    );
    const last = throughY.at(-1) ?? fromY;
    const end = fireEvent.touchEnd(host, { touches: [], changedTouches: point(last) });
    return { moves, end };
  };

  const flick = (host: HTMLElement, fromY: number, ...throughY: readonly number[]) => {
    fireEvent.touchStart(host, { touches: point(fromY), changedTouches: point(fromY) });
    for (const clientY of throughY) {
      vi.advanceTimersByTime(16);
      fireEvent.touchMove(host, { touches: point(clientY), changedTouches: point(clientY) });
    }
    const last = throughY.at(-1) ?? fromY;
    fireEvent.touchEnd(host, { touches: [], changedTouches: point(last) });
  };

  const linesScrolled = () => scrolledLines.reduce((sum, lines) => sum + lines, 0);

  const sentInput = () =>
    FakeSocket.instances[0]?.sent
      .map((frame) => JSON.parse(frame) as { type: string; data?: string })
      .filter((frame) => frame.type === 'input')
      .map((frame) => frame.data);

  it('sends a wheel report per row of swipe at the touched cell while the app tracks the mouse', () => {
    const host = connectedHost();
    mouseTracking.mode = 'vt200';
    swipe(host, 300, 290, 260);
    expect(sentInput()).toEqual(['\x1b[<65;2;14M\x1b[<65;2;14M']);
  });

  it('sends wheel-up reports when the finger moves down', () => {
    const host = connectedHost();
    mouseTracking.mode = 'any';
    swipe(host, 100, 110, 140);
    expect(sentInput()).toEqual(['\x1b[<64;2;8M\x1b[<64;2;8M']);
  });

  it('scrolls the scrollback a line per row of swipe while the app does not track the mouse', () => {
    const host = connectedHost();
    swipe(host, 400, 390, 370, 340);
    expect(linesScrolled()).toBe(3);
    expect(sentInput()).toEqual([]);
  });

  it('keeps scrolling after a flick, slowing down until it stops', () => {
    const host = connectedHost();
    flick(host, 400, 380, 340, 300);
    const underTheFinger = linesScrolled();
    vi.advanceTimersByTime(16);
    const afterOneFrame = linesScrolled();
    vi.advanceTimersByTime(3000);
    const afterAll = linesScrolled();
    vi.advanceTimersByTime(3000);
    expect(underTheFinger).toBe(5);
    expect(afterOneFrame).toBeGreaterThan(underTheFinger);
    expect(afterAll).toBeGreaterThan(afterOneFrame + 10);
    expect(linesScrolled()).toBe(afterAll);
  });

  it('keeps sending wheel reports after a flick while the app tracks the mouse', () => {
    const host = connectedHost();
    mouseTracking.mode = 'vt200';
    flick(host, 400, 380, 340, 300);
    const underTheFinger = sentInput()?.join('').length ?? 0;
    vi.advanceTimersByTime(1000);
    expect(sentInput()?.join('').length ?? 0).toBeGreaterThan(underTheFinger);
  });

  it('stops the momentum at once when the finger touches again', () => {
    const host = connectedHost();
    flick(host, 400, 380, 340, 300);
    vi.advanceTimersByTime(32);
    fireEvent.touchStart(host, { touches: point(300), changedTouches: point(300) });
    const caught = linesScrolled();
    vi.advanceTimersByTime(1000);
    expect(linesScrolled()).toBe(caught);
  });

  it('stops after the finger lifts when the user prefers reduced motion', () => {
    emulateReducedMotion(true);
    const host = connectedHost();
    flick(host, 400, 380, 340, 300);
    vi.advanceTimersByTime(1000);
    expect(linesScrolled()).toBe(5);
  });

  it('does not keep scrolling when the finger rested before lifting', () => {
    const host = connectedHost();
    fireEvent.touchStart(host, { touches: point(400), changedTouches: point(400) });
    vi.advanceTimersByTime(16);
    fireEvent.touchMove(host, { touches: point(300), changedTouches: point(300) });
    vi.advanceTimersByTime(300);
    fireEvent.touchEnd(host, { touches: [], changedTouches: point(300) });
    vi.advanceTimersByTime(1000);
    expect(linesScrolled()).toBe(5);
  });

  it('stops the momentum when the terminal goes away', () => {
    const host = connectedHost();
    flick(host, 400, 380, 340, 300);
    cleanup();
    const atUnmount = linesScrolled();
    vi.advanceTimersByTime(1000);
    expect(linesScrolled()).toBe(atUnmount);
  });

  it('lets the end of a swipe reach xterm so its own touch tracking closes', () => {
    const host = connectedHost();
    const endsSeen: Event[] = [];
    const seeEnd = (event: Event) => {
      endsSeen.push(event);
    };
    document.addEventListener('touchend', seeEnd);
    swipe(host, 300, 200);
    document.removeEventListener('touchend', seeEnd);
    expect(endsSeen).toHaveLength(1);
  });

  it('leaves a two-finger touch alone so the browser can pinch', () => {
    const host = connectedHost();
    mouseTracking.mode = 'vt200';
    const twoFingers = (clientY: number) => [
      { identifier: 0, clientX: 15, clientY },
      { identifier: 1, clientX: 200, clientY: clientY + 100 },
    ];
    fireEvent.touchStart(host, { touches: point(300), changedTouches: point(300) });
    fireEvent.touchStart(host, { touches: twoFingers(300), changedTouches: twoFingers(300) });
    const move = fireEvent.touchMove(host, {
      touches: twoFingers(150),
      changedTouches: twoFingers(150),
    });
    const end = fireEvent.touchEnd(host, { touches: [], changedTouches: twoFingers(150) });
    expect(move).toBe(true);
    expect(end).toBe(true);
    expect(sentInput()).toEqual([]);
  });

  it('keeps a swipe from scrolling the page or opening the keyboard', () => {
    const host = connectedHost();
    const { moves, end } = swipe(host, 300, 200);
    expect(moves).toEqual([false]);
    expect(end).toBe(false);
  });

  it('keeps a touch that rested before lifting from opening the keyboard, though it did not move', () => {
    const host = connectedHost();
    fireEvent.touchStart(host, { touches: point(300), changedTouches: point(300) });
    vi.advanceTimersByTime(tapLongestMs + 100);
    const end = fireEvent.touchEnd(host, { touches: [], changedTouches: point(300) });
    expect(end).toBe(false);
  });

  it('keeps a drag along the line from opening the keyboard', () => {
    const host = connectedHost();
    const at = (clientX: number) => [{ identifier: 0, clientX, clientY: 300 }];
    fireEvent.touchStart(host, { touches: at(100), changedTouches: at(100) });
    fireEvent.touchMove(host, { touches: at(160), changedTouches: at(160) });
    const end = fireEvent.touchEnd(host, { touches: [], changedTouches: at(160) });
    expect(end).toBe(false);
  });

  it('keeps the tap that catches a flick from opening the keyboard', () => {
    const host = connectedHost();
    flick(host, 400, 380, 340, 300);
    vi.advanceTimersByTime(32);
    fireEvent.touchStart(host, { touches: point(300), changedTouches: point(300) });
    vi.advanceTimersByTime(50);
    const end = fireEvent.touchEnd(host, { touches: [], changedTouches: point(300) });
    expect(end).toBe(false);
  });

  it('opens the keyboard on a tap once a flick has run out', () => {
    const host = connectedHost();
    flick(host, 400, 380, 340, 300);
    vi.advanceTimersByTime(5000);
    fireEvent.touchStart(host, { touches: point(300), changedTouches: point(300) });
    vi.advanceTimersByTime(50);
    const end = fireEvent.touchEnd(host, { touches: [], changedTouches: point(300) });
    expect(end).toBe(true);
  });

  it('keeps a long press away from xterm, which would focus its textarea and open the keyboard', () => {
    const host = connectedHost();
    const textarea = host.querySelector('textarea');
    if (textarea === null) throw new Error('no terminal textarea');
    const reachedXterm: Event[] = [];
    textarea.addEventListener('contextmenu', (event) => {
      reachedXterm.push(event);
    });
    fireEvent.touchStart(host, { touches: point(300), changedTouches: point(300) });
    vi.advanceTimersByTime(600);
    const menu = fireEvent.contextMenu(textarea);
    fireEvent.touchEnd(host, { touches: [], changedTouches: point(300) });
    expect(menu).toBe(false);
    expect(reachedXterm).toEqual([]);
  });

  it('leaves a right click with a mouse to xterm', () => {
    const host = connectedHost();
    const textarea = host.querySelector('textarea');
    if (textarea === null) throw new Error('no terminal textarea');
    expect(fireEvent.contextMenu(textarea)).toBe(true);
  });

  it('leaves a short tap to the terminal so it focuses and opens the keyboard', () => {
    const host = connectedHost();
    mouseTracking.mode = 'vt200';
    const { moves, end } = swipe(host, 300, 303);
    expect(moves).toEqual([true]);
    expect(end).toBe(true);
    expect(sentInput()).toEqual([]);
    expect(scrolledLines).toEqual([]);
  });
});

describe('TerminalView key row', () => {
  beforeEach(() => {
    localStorage.clear();
    dataHandler.current = null;
    cursorKeys.application = false;
    FakeSocket.instances = [];
    vi.stubGlobal('WebSocket', FakeSocket);
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const keysToggle = () => screen.getByRole('button', { name: /terminal keys$/ });

  function touchTerminal({ keysShown = true } = {}) {
    if (keysShown) localStorage.setItem('tracker.terminalKeys', 'shown');
    emulateTouchScreen(true);
    const { container } = render(
      <TerminalView source={{ target: 'tabline-1' }} appearance={trackerLook} />,
    );
    const host = container.querySelector('section');
    if (host === null) throw new Error('no terminal host');
    setHostSize(host, 390, 600);
    act(() => {
      resizeCallback();
    });
    const type = (...keys: readonly string[]) => {
      act(() => {
        for (const key of keys) dataHandler.current?.(key);
      });
    };
    const sentInput = () => {
      act(() => {
        vi.advanceTimersByTime(100);
      });
      return (FakeSocket.instances[0]?.sent ?? [])
        .map((frame) => JSON.parse(frame) as { type: string; data?: string })
        .filter((frame) => frame.type === 'input')
        .map((frame) => frame.data)
        .join('');
    };
    const key = (name: string) =>
      within(screen.getByRole('group', { name: 'Terminal keys' })).getByRole('button', { name });
    return { type, sentInput, key };
  }

  it('shows no key row and no toggle for it without a touch screen', () => {
    localStorage.setItem('tracker.terminalKeys', 'shown');
    emulateTouchScreen(false);
    render(<TerminalView source={{ target: 'tabline-1' }} appearance={trackerLook} />);
    expect(screen.queryByRole('group', { name: 'Terminal keys' })).toBeNull();
    expect(screen.queryByRole('button', { name: /terminal keys$/ })).toBeNull();
  });

  it('keeps the key row hidden behind a toggle until it is asked for', () => {
    touchTerminal({ keysShown: false });
    expect(screen.queryByRole('group', { name: 'Terminal keys' })).toBeNull();
    expect(keysToggle().getAttribute('aria-label')).toBe('Show terminal keys');
    expect(keysToggle().getAttribute('aria-expanded')).toBe('false');
  });

  it('shows the key row on a tap of the toggle and hides it on the next', () => {
    touchTerminal({ keysShown: false });
    fireEvent.click(keysToggle());
    expect(screen.getByRole('group', { name: 'Terminal keys' })).toBeDefined();
    expect(keysToggle().getAttribute('aria-label')).toBe('Hide terminal keys');
    expect(keysToggle().getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(keysToggle());
    expect(screen.queryByRole('group', { name: 'Terminal keys' })).toBeNull();
  });

  it('keeps the toggle over the terminal', () => {
    const { key } = touchTerminal({ keysShown: false });
    expect(key).toBeDefined();
    expect(document.querySelector('.terminal-stage')?.contains(keysToggle())).toBe(true);
  });

  it('remembers in the browser whether the key row is shown', () => {
    touchTerminal({ keysShown: false });
    fireEvent.click(keysToggle());
    expect(localStorage.getItem('tracker.terminalKeys')).toBe('shown');
    fireEvent.click(keysToggle());
    expect(localStorage.getItem('tracker.terminalKeys')).toBe('hidden');
  });

  it('keeps the focus in the terminal when the toggle is tapped', () => {
    touchTerminal({ keysShown: false });
    const tap = fireEvent.pointerDown(keysToggle());
    expect(tap).toBe(false);
  });

  it('keeps a latched Ctrl for the next key after the key row is hidden, and shows it on the toggle', () => {
    const { type, sentInput, key } = touchTerminal();
    fireEvent.click(key('Ctrl'));
    fireEvent.click(keysToggle());
    expect(keysToggle().classList.contains('terminal-keys-toggle-latched')).toBe(true);
    type('c');
    type('c');
    expect(sentInput()).toBe('\u0003c');
    expect(keysToggle().classList.contains('terminal-keys-toggle-latched')).toBe(false);
  });

  it('sends Escape, Tab and the arrows from the on-screen keys', () => {
    const { sentInput, key } = touchTerminal();
    for (const name of ['Escape', 'Tab', 'Up', 'Down', 'Left', 'Right']) {
      fireEvent.click(key(name));
    }
    expect(sentInput()).toBe('\u001b\t\u001b[A\u001b[B\u001b[D\u001b[C');
  });

  it('sends the arrows in application mode when the app asked for it', () => {
    const { sentInput, key } = touchTerminal();
    cursorKeys.application = true;
    fireEvent.click(key('Up'));
    expect(sentInput()).toBe('\u001bOA');
  });

  it('turns the next typed letter into a control key once, then turns Ctrl off', () => {
    const { type, sentInput, key } = touchTerminal();
    fireEvent.click(key('Ctrl'));
    expect(key('Ctrl').getAttribute('aria-pressed')).toBe('true');
    type('c');
    type('c');
    expect(sentInput()).toBe('\u0003c');
    expect(key('Ctrl').getAttribute('aria-pressed')).toBe('false');
  });

  it('applies Ctrl to the first character of a multi-character input, then turns it off', () => {
    const { type, sentInput, key } = touchTerminal();
    fireEvent.click(key('Ctrl'));
    type('cd');
    type('c');
    expect(sentInput()).toBe('\u0003dc');
    expect(key('Ctrl').getAttribute('aria-pressed')).toBe('false');
  });

  it('leaves Ctrl armed when the terminal reports focus or the cursor position', () => {
    const { type, sentInput, key } = touchTerminal();
    fireEvent.click(key('Ctrl'));
    type('\u001b[I');
    type('\u001b[12;5R');
    expect(key('Ctrl').getAttribute('aria-pressed')).toBe('true');
    type('c');
    expect(sentInput()).toBe('\u001b[I\u001b[12;5R\u0003');
  });

  it('turns Ctrl off by itself after ten seconds unused', () => {
    const { type, sentInput, key } = touchTerminal();
    fireEvent.click(key('Ctrl'));
    act(() => {
      vi.advanceTimersByTime(9_999);
    });
    expect(key('Ctrl').getAttribute('aria-pressed')).toBe('true');
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(key('Ctrl').getAttribute('aria-pressed')).toBe('false');
    type('c');
    expect(sentInput()).toBe('c');
  });

  it('turns Ctrl off when it is pressed a second time', () => {
    const { key } = touchTerminal();
    fireEvent.click(key('Ctrl'));
    fireEvent.click(key('Ctrl'));
    expect(key('Ctrl').getAttribute('aria-pressed')).toBe('false');
  });

  it('adds Ctrl to an on-screen arrow', () => {
    const { sentInput, key } = touchTerminal();
    fireEvent.click(key('Ctrl'));
    fireEvent.click(key('Left'));
    expect(sentInput()).toBe('\u001b[1;5D');
    expect(key('Ctrl').getAttribute('aria-pressed')).toBe('false');
  });

  it('keeps Ctrl+Z away from the session and says so, like the keyboard', () => {
    const { type, sentInput, key } = touchTerminal();
    fireEvent.click(key('Ctrl'));
    type('z');
    expect(sentInput()).toBe('');
    expect(screen.getByRole('status').textContent).toBe('Ctrl+Z is disabled in the board terminal');
  });

  it('holds back an Enter made with Ctrl+M after /exit, like a typed one', () => {
    const { type, sentInput, key } = touchTerminal();
    type('/', 'e', 'x', 'i', 't');
    fireEvent.click(key('Ctrl'));
    type('m');
    expect(sentInput()).toBe('/exit');
    expect(screen.getByRole('status').textContent).toBe(
      'Closing the session from the board is off; use End session in the session settings',
    );
  });

  it('keeps the focus where it was when a key is pressed, so the phone keyboard stays open', () => {
    const { key } = touchTerminal();
    const press = new PointerEvent('pointerdown', { bubbles: true, cancelable: true });
    key('Escape').dispatchEvent(press);
    expect(press.defaultPrevented).toBe(true);
  });
});

describe('TerminalView typing on a phone keyboard', () => {
  beforeEach(() => {
    dataHandler.current = null;
    FakeSocket.instances = [];
    vi.stubGlobal('WebSocket', FakeSocket);
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function connectedTerminal(touch: boolean) {
    emulateTouchScreen(touch);
    const { container } = render(
      <TerminalView source={{ target: 'tabline-1' }} appearance={trackerLook} />,
    );
    const host = container.querySelector('section');
    const textarea = container.querySelector('textarea');
    if (host === null || textarea === null) throw new Error('no terminal textarea');
    setHostSize(host, 390, 600);
    act(() => {
      resizeCallback();
    });
    const sentInput = async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 50);
      });
      return (FakeSocket.instances[0]?.sent ?? [])
        .map((frame) => JSON.parse(frame) as { type: string; data?: string })
        .filter((frame) => frame.type === 'input')
        .map((frame) => frame.data ?? '');
    };
    return { gboard: createGboard(textarea), sentInput };
  }

  it('sends what Gboard composed and corrected, as typing and erasing, to the session', async () => {
    const { gboard, sentInput } = connectedTerminal(true);
    await gboard.type(userSentenceOnGboard);
    expect(screenLineOf(await sentInput())).toBe(userSentence);
  });

  it('turns the first letter Gboard types into a control key while Ctrl is latched', async () => {
    localStorage.setItem('tracker.terminalKeys', 'shown');
    const { gboard, sentInput } = connectedTerminal(true);
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Terminal keys' })).getByRole('button', {
        name: 'Ctrl',
      }),
    );
    await gboard.type(typedWord('cd'));
    expect((await sentInput()).join('')).toBe('\u0003d ');
    localStorage.clear();
  });

  it('leaves a desktop input method to xterm', async () => {
    const { gboard, sentInput } = connectedTerminal(false);
    await gboard.type([
      ['desktopIme', ['compose', 'n']],
      ['desktopIme', ['commit', '你']],
    ]);
    expect(await sentInput()).toEqual([]);
  });

  it('follows Gboard on a device whose main pointer is a mouse, as with a phone on a desktop dock', async () => {
    const { gboard, sentInput } = connectedTerminal(false);
    await gboard.type(typedWord('ls'));
    expect((await sentInput()).join('')).toBe('ls ');
  });
});

describe('TerminalView references', () => {
  beforeEach(() => {
    linkProviders.length = 0;
    terminalEvents.render.length = 0;
    terminalEvents.scroll.length = 0;
    bufferLines.clear();
    FakeSocket.instances = [];
    vi.stubGlobal('WebSocket', FakeSocket);
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const linksOnLine = (y: number) => {
    let provided: unknown[] | undefined;
    linkProviders[0]?.provideLinks(y, (links) => {
      provided = links;
    });
    return provided as
      | { text: string; activate: (event: MouseEvent, text: string) => void }[]
      | undefined;
  };

  it('follows a step or note the session mentions when its link is clicked, sending nothing', () => {
    const follow = vi.fn();
    const exists = ({ number }: { number: number }) => number <= 3;
    render(
      <TerminalView
        source={{ target: 'tabline-1' }}
        appearance={trackerLook}
        references={{ exists, follow }}
      />,
    );
    bufferLines.set(4, 'Finished step 3, see note 9');
    const links = linksOnLine(5);
    expect(links?.map(({ text }) => text)).toEqual(['step 3']);
    links?.[0]?.activate(new MouseEvent('click'), 'step 3');
    expect(follow).toHaveBeenCalledWith({ kind: 'step', number: 3 });
    expect(FakeSocket.instances.flatMap((socket) => socket.sent)).toEqual([]);
  });

  const renderedFrames = () => {
    act(() => {
      for (const handler of terminalEvents.render) handler();
    });
  };

  const marksShown = () =>
    [...document.querySelectorAll<HTMLElement>('.terminal-reference-mark')].map((mark) => ({
      left: mark.style.left,
      top: mark.style.top,
      width: mark.style.width,
    }));

  const stepThree = {
    exists: ({ number }: { number: number }) => number <= 3,
    follow: vi.fn(),
    describe: () => ({ heading: 'Step 3', text: 'Write the tests', state: 'in progress' as const }),
  };

  it('underlines every reference on the screen, not only the one under the pointer', () => {
    vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => {
      frame(0);
      return 1;
    });
    terminalSize.cols = 80;
    terminalSize.rows = 24;
    render(
      <TerminalView
        source={{ target: 'tabline-1' }}
        appearance={trackerLook}
        references={stepThree}
      />,
    );
    bufferLines.set(1, 'Пункт 3 готов');
    bufferLines.set(3, '  steps 1–3 done, note 9');
    renderedFrames();
    expect(marksShown()).toEqual([
      { left: '0px', top: '20px', width: '70px' },
      { left: '20px', top: '60px', width: '70px' },
      { left: '100px', top: '60px', width: '10px' },
    ]);
  });

  it('moves the underlines with the screen when it scrolls', () => {
    vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => {
      frame(0);
      return 1;
    });
    terminalSize.cols = 80;
    terminalSize.rows = 24;
    render(
      <TerminalView
        source={{ target: 'tabline-1' }}
        appearance={trackerLook}
        references={stepThree}
      />,
    );
    bufferLines.set(30, 'Finished step 2');
    renderedFrames();
    expect(marksShown()).toEqual([]);
    viewport.y = 20;
    act(() => {
      for (const handler of terminalEvents.scroll) handler();
    });
    expect(marksShown()).toEqual([{ left: '90px', top: '200px', width: '60px' }]);
    viewport.y = 0;
  });

  it('shows the number, text and state of the step under the pointer', () => {
    render(
      <TerminalView
        source={{ target: 'tabline-1' }}
        appearance={trackerLook}
        references={stepThree}
      />,
    );
    bufferLines.set(4, 'Finished step 3');
    const [link] = linksOnLine(5) as unknown as [
      {
        hover: (event: MouseEvent, text: string) => void;
        leave: (event: MouseEvent, text: string) => void;
      },
    ];
    act(() => {
      link.hover(new MouseEvent('mousemove'), 'step 3');
    });
    const tooltip = screen.getByRole('tooltip');
    expect(tooltip.textContent).toContain('Step 3');
    expect(tooltip.textContent).toContain('in progress');
    expect(tooltip.textContent).toContain('Write the tests');
    act(() => {
      link.leave(new MouseEvent('mouseleave'), 'step 3');
    });
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('drops the tooltip when the hovered reference leaves the screen', () => {
    vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => {
      frame(0);
      return 1;
    });
    render(
      <TerminalView
        source={{ target: 'tabline-1' }}
        appearance={trackerLook}
        references={stepThree}
      />,
    );
    bufferLines.set(4, 'Finished step 3');
    renderedFrames();
    const [link] = linksOnLine(5) as unknown as [
      { hover: (event: MouseEvent, text: string) => void },
    ];
    act(() => {
      link.hover(new MouseEvent('mousemove'), 'step 3');
    });
    expect(screen.getByRole('tooltip')).toBeDefined();
    bufferLines.set(4, 'Nothing here');
    renderedFrames();
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('follows a reference tapped on a touch screen', () => {
    vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => {
      frame(0);
      return 1;
    });
    terminalSize.cols = 80;
    terminalSize.rows = 24;
    const follow = vi.fn();
    render(
      <TerminalView
        source={{ target: 'tabline-1' }}
        appearance={trackerLook}
        references={{ ...stepThree, follow }}
      />,
    );
    bufferLines.set(2, 'Пункт 3 готов');
    renderedFrames();
    const host = screen.getByRole('region', { name: 'Terminal' });
    fireEvent.touchStart(host, { touches: [{ clientX: 300, clientY: 50 }] });
    fireEvent.touchEnd(host, { touches: [], changedTouches: [{ clientX: 300, clientY: 50 }] });
    expect(follow).not.toHaveBeenCalled();
    fireEvent.touchStart(host, { touches: [{ clientX: 35, clientY: 50 }] });
    fireEvent.touchEnd(host, { touches: [], changedTouches: [{ clientX: 35, clientY: 50 }] });
    expect(follow).toHaveBeenCalledWith({ kind: 'step', number: 3 });
  });

  it('underlines a file the session names, shows its folder and opens it on a click or a tap', () => {
    vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => {
      frame(0);
      return 1;
    });
    terminalSize.cols = 80;
    terminalSize.rows = 24;
    const file = {
      id: 7,
      name: 'plan.md',
      dir: 'docs',
      path: '/work/site/docs/plan.md',
      size: 5,
      exists: true,
    };
    const open = vi.fn();
    render(
      <TerminalView
        source={{ target: 'tabline-1' }}
        appearance={trackerLook}
        files={{ find: (mention) => (mention === 'docs/plan.md' ? file : null), open }}
      />,
    );
    bufferLines.set(2, 'See docs/plan.md');
    renderedFrames();
    expect(marksShown()).toEqual([{ left: '40px', top: '40px', width: '120px' }]);
    let provided: unknown;
    for (const provider of linkProviders) {
      provider.provideLinks(3, (links) => {
        provided ??= links;
      });
    }
    const [link] = provided as [{ hover: () => void; activate: () => void }];
    act(() => {
      link.hover();
    });
    expect(screen.getByRole('tooltip').textContent).toBe('plan.mddocs/plan.md');
    act(() => {
      link.activate();
    });
    expect(open).toHaveBeenCalledExactlyOnceWith(file);
    const host = screen.getByRole('region', { name: 'Terminal' });
    fireEvent.touchStart(host, { touches: [{ clientX: 60, clientY: 50 }] });
    fireEvent.touchEnd(host, { touches: [], changedTouches: [{ clientX: 60, clientY: 50 }] });
    expect(open).toHaveBeenCalledTimes(2);
  });

  it('underlines nothing in a terminal that has no card', () => {
    render(<TerminalView source={{ target: 'tabline-1' }} appearance={trackerLook} />);
    bufferLines.set(0, 'Finished step 3');
    expect(linksOnLine(1)).toBeUndefined();
  });

  it('stops offering links once the terminal is gone', () => {
    const { unmount } = render(
      <TerminalView
        source={{ target: 'tabline-1' }}
        appearance={trackerLook}
        references={{ exists: () => true, follow: vi.fn() }}
      />,
    );
    expect(linkProviders).toHaveLength(2);
    unmount();
    expect(linkProviders).toHaveLength(0);
  });
});
