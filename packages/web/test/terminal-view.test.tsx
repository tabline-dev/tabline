import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { fitCalls, fitResult, terminalSize, keyHandler } = vi.hoisted(() => ({
  keyHandler: { current: null as ((event: KeyboardEvent) => boolean) | null },
  fitCalls: { count: 0 },
  fitResult: { cols: 132, rows: 43 },
  terminalSize: { cols: 80, rows: 24 },
}));

vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    get cols() {
      return terminalSize.cols;
    }
    get rows() {
      return terminalSize.rows;
    }
    loadAddon() {}
    open() {}
    focus() {}
    write() {}
    dispose() {}
    onData() {
      return { dispose() {} };
    }
    onBinary() {
      return { dispose() {} };
    }
    attachCustomKeyEventHandler(handler: (event: KeyboardEvent) => boolean) {
      keyHandler.current = handler;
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
    render(<TerminalView source={{ target: 'trk-1' }} />);
    act(() => {
      resizeCallback();
    });
    expect(fitCalls.count).toBe(0);
    expect(FakeSocket.instances).toHaveLength(0);
  });

  it('connects once at the real size when the host first gets one', () => {
    const { container } = render(<TerminalView source={{ target: 'trk-1' }} />);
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
    const { container } = render(<TerminalView source={{ target: 'trk-1' }} />);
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
      render(<TerminalView source={{ target: 'trk-1' }} />);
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

  const terminalTakes = (init: KeyboardEventInit): boolean | undefined =>
    keyHandler.current?.(new KeyboardEvent('keydown', init));

  it('leaves the Alt shortcuts to the page', () => {
    render(<TerminalView source={{ target: 'trk-1' }} />);
    expect(terminalTakes({ key: 'w', code: 'KeyW', altKey: true })).toBe(false);
    expect(terminalTakes({ key: '2', code: 'Digit2', altKey: true })).toBe(false);
    expect(terminalTakes({ key: 'n', code: 'KeyN', altKey: true })).toBe(false);
  });

  it('keeps Ctrl+B and Ctrl+K for the terminal', () => {
    render(<TerminalView source={{ target: 'trk-1' }} />);
    expect(terminalTakes({ key: 'b', code: 'KeyB', ctrlKey: true })).toBe(true);
    expect(terminalTakes({ key: 'k', code: 'KeyK', ctrlKey: true })).toBe(true);
  });

  it('passes every other key to the terminal', () => {
    render(<TerminalView source={{ target: 'trk-1' }} />);
    expect(terminalTakes({ key: 'a', code: 'KeyA' })).toBe(true);
    expect(terminalTakes({ key: 'c', code: 'KeyC', ctrlKey: true })).toBe(true);
    expect(terminalTakes({ key: 'Escape', code: 'Escape' })).toBe(true);
    expect(terminalTakes({ key: 'b', code: 'KeyB', altKey: true })).toBe(true);
  });
});
