import type { CardSummary, SessionSummary } from '@tracker/core/types';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { newlyWaiting, newlyWaitingSessionsWithoutCard, questionOf } from './attention.ts';
import { iconOfSessions, withIcon } from './session-icon.ts';
import { notifySetting } from './settings.ts';
import { useStoredSetting } from './stored-setting.ts';
import type { ViewName } from './view.ts';

export interface NotificationContext {
  readonly view: ViewName;
  readonly activeCardId: number | null;
  readonly onOpenCard: (cardId: number) => void;
  readonly onOpenSession: (sessionId: string) => void;
}

export interface Notifications {
  readonly enabled: boolean;
  readonly unavailableReason: string | null;
  readonly toggle: () => void;
}

const unsupportedReason = 'This browser does not support desktop notifications';
const blockedReason = 'Notifications are blocked in the browser settings';

function currentPermission(): NotificationPermission | null {
  return typeof Notification === 'undefined' ? null : Notification.permission;
}

function unavailableReasonOf(permission: NotificationPermission | null): string | null {
  if (permission === null) return unsupportedReason;
  return permission === 'denied' ? blockedReason : null;
}

function isWatchingCard(context: NotificationContext, cardId: number): boolean {
  return (
    document.visibilityState === 'visible' &&
    context.view === 'sessions' &&
    context.activeCardId === cardId
  );
}

interface WaitingNotice {
  readonly title: string;
  readonly body: string;
  readonly tag: string;
  readonly open: () => void;
}

function cardNotice(summary: CardSummary, openCard: (cardId: number) => void): WaitingNotice {
  return {
    title: withIcon(
      iconOfSessions(summary.currentSession, summary.latestSession),
      `${summary.card.title} needs you`,
    ),
    body:
      (summary.latestSession === null ? null : questionOf(summary.latestSession)) ??
      summary.projectName,
    tag:
      summary.latestSession === null
        ? `card-${String(summary.card.id)}`
        : `session-${summary.latestSession.id}`,
    open: () => {
      openCard(summary.card.id);
    },
  };
}

function sessionNotice(
  summary: SessionSummary,
  openSession: (sessionId: string) => void,
): WaitingNotice {
  return {
    title: withIcon(summary.session.icon, `${summary.projectName} needs you`),
    body: questionOf(summary.session) ?? summary.projectName,
    tag: `session-${summary.session.id}`,
    open: () => {
      openSession(summary.session.id);
    },
  };
}

function showWaitingNotification(notice: WaitingNotice): void {
  try {
    const notification = new Notification(notice.title, { body: notice.body, tag: notice.tag });
    notification.onclick = () => {
      window.focus();
      notice.open();
    };
  } catch {
    return;
  }
}

function waitingSinceWithoutCard(
  previous: ReadonlySet<string>,
  sessions: readonly SessionSummary[],
): ReadonlySet<string> {
  return new Set(
    sessions
      .filter(
        (summary) =>
          summary.session.state === 'asking' &&
          (summary.session.cardId === null || previous.has(summary.session.id)),
      )
      .map((summary) => summary.session.id),
  );
}

export function useNotifications(
  cards: readonly CardSummary[] | null,
  sessions: readonly SessionSummary[] | null,
  context: NotificationContext,
): Notifications {
  const stored = useStoredSetting(notifySetting);
  const [permission, setPermission] = useState(currentPermission);
  const unavailableReason = unavailableReasonOf(permission);
  const enabled = stored && permission === 'granted';
  const latest = useRef({ context, enabled });
  useLayoutEffect(() => {
    latest.current = { context, enabled };
  });
  const announcedWithoutCard = useRef<ReadonlySet<string>>(new Set());
  const previousCards = useRef<readonly CardSummary[] | null>(null);
  useEffect(() => {
    if (cards === null || cards === previousCards.current) return;
    const arrived = newlyWaiting(previousCards.current, cards).filter(
      (summary) =>
        summary.latestSession === null ||
        !announcedWithoutCard.current.has(summary.latestSession.id),
    );
    previousCards.current = cards;
    const { context: current, enabled: isEnabled } = latest.current;
    if (!isEnabled) return;
    for (const summary of arrived) {
      if (!isWatchingCard(current, summary.card.id)) {
        showWaitingNotification(
          cardNotice(summary, (cardId) => {
            latest.current.context.onOpenCard(cardId);
          }),
        );
      }
    }
  }, [cards]);
  const previousSessions = useRef<readonly SessionSummary[] | null>(null);
  useEffect(() => {
    if (sessions === null || sessions === previousSessions.current) return;
    const arrived = newlyWaitingSessionsWithoutCard(previousSessions.current, sessions);
    previousSessions.current = sessions;
    announcedWithoutCard.current = waitingSinceWithoutCard(announcedWithoutCard.current, sessions);
    if (!latest.current.enabled) return;
    for (const summary of arrived) {
      showWaitingNotification(
        sessionNotice(summary, (sessionId) => {
          latest.current.context.onOpenSession(sessionId);
        }),
      );
    }
  }, [sessions]);
  useEffect(() => {
    const refreshPermission = () => {
      setPermission(currentPermission());
    };
    window.addEventListener('focus', refreshPermission);
    document.addEventListener('visibilitychange', refreshPermission);
    return () => {
      window.removeEventListener('focus', refreshPermission);
      document.removeEventListener('visibilitychange', refreshPermission);
    };
  }, []);
  const requesting = useRef(false);
  const toggle = () => {
    if (enabled) {
      notifySetting.write(false);
      return;
    }
    if (unavailableReason !== null) return;
    if (requesting.current) return;
    requesting.current = true;
    Notification.requestPermission()
      .then((answer) => {
        setPermission(answer);
        if (answer === 'granted') notifySetting.write(true);
      })
      .catch(() => undefined)
      .finally(() => {
        requesting.current = false;
      });
  };
  return { enabled, unavailableReason, toggle };
}
