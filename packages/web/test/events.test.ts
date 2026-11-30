import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { listProjects, currentToken } = vi.hoisted(() => ({
  listProjects: vi.fn(),
  currentToken: vi.fn(),
}));

vi.mock('../src/api/client.ts', () => ({ listProjects }));
vi.mock('../src/api/token.ts', () => ({ currentToken }));

class FakeSocket extends EventTarget {
  static instances: FakeSocket[] = [];
  readonly url: string;

  constructor(url: URL | string) {
    super();
    this.url = String(url);
    FakeSocket.instances.push(this);
  }

  open(): void {
    this.dispatchEvent(new Event('open'));
  }

  close(): void {
    this.dispatchEvent(new Event('close'));
  }
}

async function subscribe() {
  const { onChange } = await import('../src/api/events.ts');
  const listener = vi.fn();
  const unsubscribe = onChange(listener);
  return { listener, unsubscribe };
}

async function failToConnect(times: number) {
  for (let attempt = 0; attempt < times; attempt += 1) {
    FakeSocket.instances.at(-1)?.close();
    await vi.advanceTimersByTimeAsync(60_000);
  }
}

describe('events', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    FakeSocket.instances = [];
    listProjects.mockReset();
    listProjects.mockResolvedValue([]);
    currentToken.mockReset();
    currentToken.mockReturnValue('secret');
    vi.stubGlobal('WebSocket', FakeSocket);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('reconnects after a second when an open connection drops and tells the listeners', async () => {
    const { listener } = await subscribe();
    FakeSocket.instances[0]?.open();
    FakeSocket.instances[0]?.close();
    await vi.advanceTimersByTimeAsync(999);
    expect(FakeSocket.instances).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(FakeSocket.instances).toHaveLength(2);
    expect(listener).toHaveBeenCalled();
  });

  it('backs off exponentially while connections fail before opening, up to 30 seconds', async () => {
    await subscribe();
    const delays: number[] = [];
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const before = FakeSocket.instances.length;
      FakeSocket.instances.at(-1)?.close();
      let waited = 0;
      while (FakeSocket.instances.length === before) {
        await vi.advanceTimersByTimeAsync(1000);
        waited += 1000;
      }
      delays.push(waited);
    }
    expect(delays).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000]);
  });

  it('probes the API once after repeated failures before opening, so a 401 can show the sign-in notice', async () => {
    await subscribe();
    await failToConnect(2);
    expect(listProjects).not.toHaveBeenCalled();
    await failToConnect(1);
    expect(listProjects).toHaveBeenCalledTimes(1);
    await failToConnect(5);
    expect(listProjects).toHaveBeenCalledTimes(1);
  });

  it('probes again after a probe that failed', async () => {
    listProjects.mockRejectedValueOnce(new Error('offline'));
    await subscribe();
    await failToConnect(3);
    await failToConnect(1);
    expect(listProjects).toHaveBeenCalledTimes(2);
    await failToConnect(3);
    expect(listProjects).toHaveBeenCalledTimes(2);
  });

  it('probes again after a connection opened in between', async () => {
    await subscribe();
    await failToConnect(3);
    FakeSocket.instances.at(-1)?.open();
    await failToConnect(4);
    expect(listProjects).toHaveBeenCalledTimes(2);
  });

  it('probes again when the token changes and keeps failing', async () => {
    await subscribe();
    await failToConnect(3);
    currentToken.mockReturnValue('other');
    await failToConnect(4);
    expect(listProjects).toHaveBeenCalledTimes(2);
  });

  it('does not probe when connections open before they drop', async () => {
    await subscribe();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      FakeSocket.instances.at(-1)?.open();
      FakeSocket.instances.at(-1)?.close();
      await vi.advanceTimersByTimeAsync(1000);
    }
    expect(listProjects).not.toHaveBeenCalled();
  });

  it('stops reconnecting once the token is gone', async () => {
    await subscribe();
    await failToConnect(3);
    currentToken.mockReturnValue('');
    const count = FakeSocket.instances.length;
    FakeSocket.instances.at(-1)?.close();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(FakeSocket.instances).toHaveLength(count);
  });

  it('stops reconnecting once nobody listens', async () => {
    const { unsubscribe } = await subscribe();
    unsubscribe();
    FakeSocket.instances[0]?.close();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(FakeSocket.instances).toHaveLength(1);
  });

  it('keeps one open connection for any number of listeners', async () => {
    await subscribe();
    await subscribe();
    expect(FakeSocket.instances).toHaveLength(1);
  });
});
