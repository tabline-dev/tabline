import type { CardSummary } from '@tracker/core/types';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { newlyWaiting } from './attention.ts';
import { notifySetting } from './settings.ts';
import { useStoredSetting } from './stored-setting.ts';
import type { ViewName } from './view.ts';

export interface NotificationContext {
  readonly view: ViewName;
  readonly activeCardId: number | null;
  readonly onOpenCard: (cardId: number) => void;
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

function showWaitingNotification(summary: CardSummary, openCard: (cardId: number) => void): void {
  try {
    announceWaiting(summary, openCard);
  } catch {
    return;
  }
}

function announceWaiting(summary: CardSummary, openCard: (cardId: number) => void): void {
  const notification = new Notification(`${summary.card.title} needs you`, {
    body: summary.latestSession?.lastMessage ?? summary.projectName,
    tag: `card-${String(summary.card.id)}`,
  });
  notification.onclick = () => {
    window.focus();
    openCard(summary.card.id);
  };
}

export function useNotifications(
  cards: readonly CardSummary[] | null,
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
  const previousCards = useRef<readonly CardSummary[] | null>(null);
  useEffect(() => {
    if (cards === null || cards === previousCards.current) return;
    const arrived = newlyWaiting(previousCards.current, cards);
    previousCards.current = cards;
    const { context: current, enabled: isEnabled } = latest.current;
    if (!isEnabled) return;
    for (const summary of arrived) {
      if (!isWatchingCard(current, summary.card.id)) {
        showWaitingNotification(summary, (cardId) => {
          latest.current.context.onOpenCard(cardId);
        });
      }
    }
  }, [cards]);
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
