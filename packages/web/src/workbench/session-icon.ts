import type { Session } from '@tracker/core/types';

export const readySessionIcons: readonly string[] = [
  '🚀',
  '🧪',
  '🐛',
  '🛠️',
  '📦',
  '🗂️',
  '📱',
  '💻',
  '🌐',
  '🔒',
  '💳',
  '🤖',
  '📊',
  '📝',
  '🎨',
  '⚙️',
  '🔥',
  '⭐',
  '🧩',
  '🗄️',
  '📡',
  '🧭',
  '🏠',
  '💬',
  '📈',
  '🔔',
  '🧹',
  '🎯',
  '🧠',
  '🛰️',
];

export const readySessionIconColumns = 6;

export function iconOfSessions(current: Session | null, latest: Session | null): string | null {
  return (current ?? latest)?.icon ?? null;
}

export function withIcon(icon: string | null, text: string): string {
  return icon === null ? text : `${icon} ${text}`;
}
