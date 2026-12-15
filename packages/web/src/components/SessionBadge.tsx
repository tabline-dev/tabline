import { agentsAwaitedBy, type Session } from '@tracker/core/types';
import { clockTime } from '../time.ts';
import { agentsText } from './SessionIndicator.tsx';

export interface Badge {
  readonly label: string;
  readonly tone: 'working' | 'asking' | 'ready' | 'idle' | 'paused' | 'none';
}

export function badgeOf(session: Session | null): Badge {
  const agents = session === null ? 0 : agentsAwaitedBy(session);
  if (agents > 0) return { label: `Working, ${agentsText(agents)}`, tone: 'working' };
  switch (session?.state) {
    case 'working':
      return { label: 'Working', tone: 'working' };
    case 'asking':
      return { label: 'Asking you', tone: 'asking' };
    case 'done':
      return { label: 'Ready', tone: 'ready' };
    case 'idle':
      return { label: 'Idle', tone: 'idle' };
    case 'paused':
      return { label: 'Paused', tone: 'paused' };
    case 'ended':
      return { label: 'Ended', tone: 'none' };
    case undefined:
      return { label: 'No session', tone: 'none' };
  }
}

export function signalNoteOf(session: Session | null): string | null {
  if (session === null || session.state === 'ended' || session.tmuxTarget !== null) return null;
  return `last signal ${clockTime(session.lastActivityAt)}`;
}

export function SessionBadge({ session }: { readonly session: Session | null }) {
  const badge = badgeOf(session);
  const signalNote = signalNoteOf(session);
  return (
    <span className="session">
      <span className={`badge badge-${badge.tone}`}>{badge.label}</span>
      {signalNote !== null && <span className="signal">{signalNote}</span>}
    </span>
  );
}
