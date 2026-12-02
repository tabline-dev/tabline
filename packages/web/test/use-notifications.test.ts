import { act, renderHook } from '@testing-library/react';
import type { CardSummary } from '@tracker/core/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useNotifications } from '../src/workbench/use-notifications.ts';
import type { ViewName } from '../src/workbench/view.ts';
import { summaryOf } from './card-summaries.ts';

interface Shown {
  readonly title: string;
  readonly options: NotificationOptions | undefined;
  onclick: (() => void) | null;
}

let shown: Shown[] = [];
let permission: NotificationPermission = 'default';
const requestPermission = vi.fn<() => Promise<NotificationPermission>>();

function stubNotification(): void {
  class StubNotification {
    static get permission(): NotificationPermission {
      return permission;
    }
    static requestPermission = requestPermission;
    title: string;
    options: NotificationOptions | undefined;
    onclick: (() => void) | null = null;
    constructor(title: string, options?: NotificationOptions) {
      this.title = title;
      this.options = options;
      shown.push(this);
    }
  }
  vi.stubGlobal('Notification', StubNotification);
}

const working = summaryOf(1, { title: 'Build', sessionState: 'working' });
const waiting = summaryOf(1, {
  title: 'Build',
  sessionState: 'waiting_for_you',
  lastMessage: 'May I run the tests?',
});

interface Props {
  cards: readonly CardSummary[] | null;
  view: ViewName;
  activeCardId: number | null;
}

function renderNotifications(initial: Props, onOpenCard = vi.fn()) {
  return renderHook(
    (props: Props) =>
      useNotifications(props.cards, {
        view: props.view,
        activeCardId: props.activeCardId,
        onOpenCard,
      }),
    { initialProps: initial },
  );
}

const sessionsView: Props = { cards: [working], view: 'sessions', activeCardId: null };

async function enable(result: { current: { toggle: () => void } }): Promise<void> {
  await act(() => {
    result.current.toggle();
    return Promise.resolve();
  });
}

function setVisibility(state: DocumentVisibilityState): void {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
}

describe('useNotifications', () => {
  beforeEach(() => {
    localStorage.clear();
    shown = [];
    permission = 'default';
    requestPermission.mockReset();
    requestPermission.mockImplementation(() => {
      permission = 'granted';
      return Promise.resolve('granted');
    });
    stubNotification();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('is off by default and asks for nothing', () => {
    const { result } = renderNotifications(sessionsView);
    expect(result.current.enabled).toBe(false);
    expect(result.current.unavailableReason).toBeNull();
    expect(requestPermission).not.toHaveBeenCalled();
  });

  it('turns on and remembers it once permission is granted', async () => {
    const { result } = renderNotifications(sessionsView);
    await enable(result);
    expect(requestPermission).toHaveBeenCalledOnce();
    expect(result.current.enabled).toBe(true);
    expect(localStorage.getItem('tracker.notify')).toBe('on');
  });

  it('stays off when permission is not granted', async () => {
    requestPermission.mockImplementation(() => {
      permission = 'denied';
      return Promise.resolve('denied');
    });
    const { result } = renderNotifications(sessionsView);
    await enable(result);
    expect(result.current.enabled).toBe(false);
    expect(localStorage.getItem('tracker.notify')).toBeNull();
    expect(result.current.unavailableReason).toMatch(/blocked/);
  });

  it('turns off without asking again', async () => {
    const { result } = renderNotifications(sessionsView);
    await enable(result);
    await enable(result);
    expect(result.current.enabled).toBe(false);
    expect(requestPermission).toHaveBeenCalledOnce();
    expect(localStorage.getItem('tracker.notify')).toBe('off');
  });

  it('is unavailable with a reason when the browser has no notifications', () => {
    vi.stubGlobal('Notification', undefined);
    const { result } = renderNotifications(sessionsView);
    expect(result.current.unavailableReason).toMatch(/not support/);
    expect(result.current.enabled).toBe(false);
  });

  it('is unavailable with a reason when permission is denied, even if it was stored on', () => {
    localStorage.setItem('tracker.notify', 'on');
    permission = 'denied';
    const { result } = renderNotifications(sessionsView);
    expect(result.current.unavailableReason).toMatch(/blocked/);
    expect(result.current.enabled).toBe(false);
  });

  it('notifies once when a card starts waiting for you', async () => {
    const { result, rerender } = renderNotifications(sessionsView);
    await enable(result);
    rerender({ ...sessionsView, cards: [waiting] });
    rerender({ ...sessionsView, cards: [{ ...waiting }] });
    expect(shown).toHaveLength(1);
    expect(shown[0]?.title).toBe('Build needs you');
    expect(shown[0]?.options).toEqual({ body: 'May I run the tests?', tag: 'card-1' });
  });

  it('falls back to the project name when the session said nothing', async () => {
    const silent = summaryOf(1, {
      title: 'Build',
      projectName: 'alpha',
      sessionState: 'waiting_for_you',
    });
    const { result, rerender } = renderNotifications(sessionsView);
    await enable(result);
    rerender({ ...sessionsView, cards: [silent] });
    expect(shown[0]?.options?.body).toBe('alpha');
  });

  it('does not notify while notifications are off', () => {
    const { rerender } = renderNotifications(sessionsView);
    rerender({ ...sessionsView, cards: [waiting] });
    expect(shown).toHaveLength(0);
  });

  it('does not announce a card that was already waiting when they were turned on', async () => {
    const { result, rerender } = renderNotifications(sessionsView);
    rerender({ ...sessionsView, cards: [waiting] });
    await enable(result);
    rerender({ ...sessionsView, cards: [{ ...waiting }] });
    expect(shown).toHaveLength(0);
  });

  it('does not notify for the first snapshot', () => {
    localStorage.setItem('tracker.notify', 'on');
    permission = 'granted';
    renderNotifications({ ...sessionsView, cards: [waiting] });
    expect(shown).toHaveLength(0);
  });

  it('stays quiet for the active card while the Sessions view is visible', async () => {
    setVisibility('visible');
    const { result, rerender } = renderNotifications({ ...sessionsView, activeCardId: 1 });
    await enable(result);
    rerender({ cards: [waiting], view: 'sessions', activeCardId: 1 });
    expect(shown).toHaveLength(0);
  });

  it('notifies for the active card when the page is hidden', async () => {
    setVisibility('hidden');
    const { result, rerender } = renderNotifications({ ...sessionsView, activeCardId: 1 });
    await enable(result);
    rerender({ cards: [waiting], view: 'sessions', activeCardId: 1 });
    expect(shown).toHaveLength(1);
  });

  it('notifies for the active card when another view is showing', async () => {
    setVisibility('visible');
    const { result, rerender } = renderNotifications({ ...sessionsView, activeCardId: 1 });
    await enable(result);
    rerender({ cards: [waiting], view: 'dashboard', activeCardId: 1 });
    expect(shown).toHaveLength(1);
  });

  it('notifies for a card that is not the active tab', async () => {
    setVisibility('visible');
    const { result, rerender } = renderNotifications({ ...sessionsView, activeCardId: 2 });
    await enable(result);
    rerender({ cards: [waiting], view: 'sessions', activeCardId: 2 });
    expect(shown).toHaveLength(1);
  });

  it('focuses the window and opens the card when the notification is clicked', async () => {
    const focus = vi.spyOn(window, 'focus').mockImplementation(() => undefined);
    const onOpenCard = vi.fn();
    const { result, rerender } = renderNotifications(sessionsView, onOpenCard);
    await enable(result);
    rerender({ ...sessionsView, cards: [waiting] });
    shown[0]?.onclick?.();
    expect(focus).toHaveBeenCalledOnce();
    expect(onOpenCard).toHaveBeenCalledWith(1);
  });
});
