import { act, renderHook } from '@testing-library/react';
import type { SessionState } from '@tracker/core/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSeenReply } from '../src/workbench/use-seen-reply.ts';

const { markReplySeen } = vi.hoisted(() => ({
  markReplySeen: vi.fn<(sessionId: string) => Promise<unknown>>(),
}));

vi.mock('../src/api/client.ts', () => ({ markReplySeen }));

let pageVisibility: DocumentVisibilityState = 'visible';

function showPage(visibility: DocumentVisibilityState): void {
  pageVisibility = visibility;
  document.dispatchEvent(new Event('visibilitychange'));
}

interface Shown {
  sessionId: string | null;
  state: SessionState | null;
}

function render(initial: Shown) {
  return renderHook(
    (props: Shown) => {
      useSeenReply(props.sessionId, props.state);
    },
    { initialProps: initial },
  );
}

beforeEach(() => {
  markReplySeen.mockReset();
  markReplySeen.mockResolvedValue({});
  pageVisibility = 'visible';
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => pageVisibility,
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('marking a reply seen', () => {
  it('marks the reply of the shown session seen once it is done', () => {
    render({ sessionId: 's1', state: 'done' });
    expect(markReplySeen.mock.calls).toEqual([['s1']]);
  });

  it('waits while the shown session works and marks the reply when it ends', () => {
    const view = render({ sessionId: 's1', state: 'working' });
    expect(markReplySeen).not.toHaveBeenCalled();
    view.rerender({ sessionId: 's1', state: 'done' });
    expect(markReplySeen.mock.calls).toEqual([['s1']]);
  });

  it.each<SessionState>(['asking', 'idle', 'paused', 'ended'])(
    'leaves a %s session alone',
    (state) => {
      render({ sessionId: 's1', state });
      expect(markReplySeen).not.toHaveBeenCalled();
    },
  );

  it('does nothing without a shown session', () => {
    render({ sessionId: null, state: null });
    expect(markReplySeen).not.toHaveBeenCalled();
  });

  it('keeps the reply unseen while the board is hidden and marks it when the board shows again', () => {
    pageVisibility = 'hidden';
    render({ sessionId: 's1', state: 'done' });
    expect(markReplySeen).not.toHaveBeenCalled();
    act(() => {
      showPage('visible');
    });
    expect(markReplySeen.mock.calls).toEqual([['s1']]);
  });

  it('stays quiet when marking the reply fails', async () => {
    markReplySeen.mockRejectedValue(new Error('offline'));
    render({ sessionId: 's1', state: 'done' });
    await act(async () => {
      await Promise.resolve();
    });
    expect(markReplySeen).toHaveBeenCalledTimes(1);
  });
});
