import { act, renderHook } from '@testing-library/react';
import type { CardSummary, SessionSummary } from '@tracker/core/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useNotifications } from '../src/workbench/use-notifications.ts';
import type { ViewName } from '../src/workbench/view.ts';
import { summaryOf } from './card-summaries.ts';
import { sessionSummaryOf } from './session-summaries.ts';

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
  sessionState: 'asking',
  lastMessage: 'The build is green.',
  askingMessage: 'May I run the tests?',
});

interface Props {
  cards: readonly CardSummary[] | null;
  sessions?: readonly SessionSummary[] | null;
  view: ViewName;
  activeCardId: number | null;
}

function renderNotifications(initial: Props, onOpenCard = vi.fn(), onOpenSession = vi.fn()) {
  return renderHook(
    (props: Props) =>
      useNotifications(props.cards, props.sessions ?? null, {
        view: props.view,
        activeCardId: props.activeCardId,
        onOpenCard,
        onOpenSession,
      }),
    { initialProps: initial },
  );
}

const sessionsView: Props = { cards: [working], view: 'sessions', activeCardId: null };
const looseWorking = sessionSummaryOf('loose', { state: 'working', projectName: 'infra' });
const looseWaiting = sessionSummaryOf('loose', {
  state: 'asking',
  projectName: 'infra',
  lastMessage: 'Cleared the logs.',
  askingMessage: 'May I delete the cache?',
});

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
    expect(shown[0]?.options).toEqual({ body: 'May I run the tests?', tag: 'session-session-1' });
  });

  it('puts the icon of the session before the title of the notification', async () => {
    const { result, rerender } = renderNotifications(sessionsView);
    await enable(result);
    rerender({
      ...sessionsView,
      cards: [summaryOf(1, { title: 'Build', sessionState: 'asking', icon: '🧪' })],
    });
    expect(shown[0]?.title).toBe('🧪 Build needs you');
  });

  it('puts the icon of a session without a card before the title of its notification', async () => {
    const { result, rerender } = renderNotifications({ ...sessionsView, sessions: [looseWorking] });
    await enable(result);
    rerender({
      ...sessionsView,
      sessions: [{ ...looseWaiting, session: { ...looseWaiting.session, icon: '🦄' } }],
    });
    expect(shown[0]?.title).toBe('🦄 infra needs you');
  });

  it('leaves a photo icon out of the title of the notification', async () => {
    const { result, rerender } = renderNotifications(sessionsView);
    await enable(result);
    rerender({
      ...sessionsView,
      cards: [
        summaryOf(1, { title: 'Build', sessionState: 'asking', icon: `image:${'c'.repeat(64)}` }),
      ],
    });
    expect(shown[0]?.title).toBe('Build needs you');
  });

  it('stays quiet when a session finishes its turn without asking anything', async () => {
    const { result, rerender } = renderNotifications({ ...sessionsView, sessions: [looseWorking] });
    await enable(result);
    rerender({
      ...sessionsView,
      cards: [summaryOf(1, { title: 'Build', sessionState: 'done', lastMessage: 'All green' })],
      sessions: [{ ...looseWorking, session: { ...looseWorking.session, state: 'done' } }],
    });
    expect(shown).toEqual([]);
  });

  it('falls back to the project name when the session said nothing', async () => {
    const silent = summaryOf(1, {
      title: 'Build',
      projectName: 'alpha',
      sessionState: 'asking',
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
    rerender({ cards: [waiting], view: 'settings', activeCardId: 1 });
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

  it('opens the card through the latest callback when the notification is clicked', async () => {
    vi.spyOn(window, 'focus').mockImplementation(() => undefined);
    const first = vi.fn();
    const second = vi.fn();
    const { result, rerender } = renderHook(
      (props: Props & { onOpenCard: (cardId: number) => void }) =>
        useNotifications(props.cards, null, {
          view: props.view,
          activeCardId: props.activeCardId,
          onOpenCard: props.onOpenCard,
          onOpenSession: vi.fn(),
        }),
      { initialProps: { ...sessionsView, onOpenCard: first } },
    );
    await enable(result);
    rerender({ ...sessionsView, cards: [waiting], onOpenCard: first });
    rerender({ ...sessionsView, cards: [waiting], onOpenCard: second });
    shown[0]?.onclick?.();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith(1);
  });

  it('notifies once when a session without a card starts waiting, named by its folder', async () => {
    const { result, rerender } = renderNotifications({ ...sessionsView, sessions: [looseWorking] });
    await enable(result);
    rerender({ ...sessionsView, sessions: [looseWaiting] });
    rerender({ ...sessionsView, sessions: [{ ...looseWaiting }] });
    expect(shown).toHaveLength(1);
    expect(shown[0]?.title).toBe('infra needs you');
    expect(shown[0]?.options).toEqual({ body: 'May I delete the cache?', tag: 'session-loose' });
  });

  it('does not notify again when a waiting session without a card gets a card', async () => {
    const carded = summaryOf(7, {
      title: 'May I delete the cache?',
      sessionState: 'asking',
      sessionId: 'loose',
    });
    const { result, rerender } = renderNotifications({
      ...sessionsView,
      cards: [],
      sessions: [looseWorking],
    });
    await enable(result);
    rerender({ ...sessionsView, cards: [], sessions: [looseWaiting] });
    rerender({ ...sessionsView, cards: [carded], sessions: [looseWaiting] });
    rerender({
      ...sessionsView,
      cards: [carded],
      sessions: [{ ...looseWaiting, session: { ...looseWaiting.session, cardId: 7 } }],
    });
    expect(shown).toHaveLength(1);
    expect(shown[0]?.options?.tag).toBe('session-loose');
  });

  it('notifies for a card whose session waits again after working', async () => {
    const carded = (state: 'working' | 'asking') =>
      summaryOf(7, { title: 'Cache', sessionState: state, sessionId: 'loose' });
    const { result, rerender } = renderNotifications({
      ...sessionsView,
      cards: [],
      sessions: [looseWaiting],
    });
    await enable(result);
    rerender({ ...sessionsView, cards: [carded('working')], sessions: [looseWaiting] });
    rerender({
      ...sessionsView,
      cards: [carded('working')],
      sessions: [
        { ...looseWaiting, session: { ...looseWaiting.session, state: 'working', cardId: 7 } },
      ],
    });
    rerender({
      ...sessionsView,
      cards: [carded('asking')],
      sessions: [
        { ...looseWaiting, session: { ...looseWaiting.session, state: 'working', cardId: 7 } },
      ],
    });
    expect(shown.map((notice) => notice.title)).toEqual(['Cache needs you']);
  });

  it('does not notify for the first snapshot of sessions', () => {
    localStorage.setItem('tracker.notify', 'on');
    permission = 'granted';
    renderNotifications({ ...sessionsView, sessions: [looseWaiting] });
    expect(shown).toHaveLength(0);
  });

  it('focuses the window and opens the session list when a session notification is clicked', async () => {
    const focus = vi.spyOn(window, 'focus').mockImplementation(() => undefined);
    const onOpenSession = vi.fn();
    const { result, rerender } = renderNotifications(
      { ...sessionsView, sessions: [looseWorking] },
      vi.fn(),
      onOpenSession,
    );
    await enable(result);
    rerender({ ...sessionsView, sessions: [looseWaiting] });
    shown[0]?.onclick?.();
    expect(focus).toHaveBeenCalledOnce();
    expect(onOpenSession).toHaveBeenCalledWith('loose');
  });

  it('stays off and unblocked when the permission prompt is dismissed', async () => {
    requestPermission.mockResolvedValue('default');
    const { result } = renderNotifications(sessionsView);
    await enable(result);
    expect(result.current.enabled).toBe(false);
    expect(result.current.unavailableReason).toBeNull();
    expect(localStorage.getItem('tracker.notify')).toBeNull();
  });

  it('stays off and can try again when the permission request fails', async () => {
    requestPermission.mockRejectedValueOnce(new Error('no prompt'));
    const { result } = renderNotifications(sessionsView);
    await enable(result);
    expect(result.current.enabled).toBe(false);
    await enable(result);
    expect(result.current.enabled).toBe(true);
  });

  it('asks for permission once while a request is pending', async () => {
    let answer: (value: NotificationPermission) => void = () => undefined;
    requestPermission.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const { result } = renderNotifications(sessionsView);
    act(() => {
      result.current.toggle();
      result.current.toggle();
    });
    expect(requestPermission).toHaveBeenCalledOnce();
    await act(() => {
      permission = 'granted';
      answer('granted');
      return Promise.resolve();
    });
    expect(result.current.enabled).toBe(true);
  });

  it('notifies for each of two cards that start waiting together', async () => {
    const other = summaryOf(2, { title: 'Test', sessionState: 'asking' });
    const { result, rerender } = renderNotifications({
      ...sessionsView,
      cards: [working, summaryOf(2, { title: 'Test', sessionState: 'working' })],
    });
    await enable(result);
    rerender({ ...sessionsView, cards: [waiting, other] });
    expect(shown.map((entry) => entry.title)).toEqual(['Build needs you', 'Test needs you']);
  });

  it('keeps notifying the other cards when one notification cannot be shown', async () => {
    const other = summaryOf(2, { title: 'Test', sessionState: 'asking' });
    const { result, rerender } = renderNotifications({
      ...sessionsView,
      cards: [working, summaryOf(2, { title: 'Test', sessionState: 'working' })],
    });
    await enable(result);
    const Working = Notification;
    let calls = 0;
    vi.stubGlobal(
      'Notification',
      new Proxy(Working, {
        construct(target, args: [string, NotificationOptions?]) {
          calls += 1;
          if (calls === 1) throw new Error('needs a service worker');
          return Reflect.construct(target, args);
        },
      }),
    );
    expect(() => {
      rerender({ ...sessionsView, cards: [waiting, other] });
    }).not.toThrow();
    expect(shown.map((entry) => entry.title)).toEqual(['Test needs you']);
  });

  it('notices a permission change when the window regains focus', () => {
    permission = 'granted';
    const { result } = renderNotifications(sessionsView);
    expect(result.current.unavailableReason).toBeNull();
    permission = 'denied';
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(result.current.unavailableReason).toMatch(/blocked/);
  });
});
