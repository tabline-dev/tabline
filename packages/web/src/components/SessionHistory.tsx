import type { Session } from '@tracker/core/types';
import { dateTime } from '../time.ts';
import { SessionBadge } from './SessionBadge.tsx';
import { SessionIcon } from './SessionIcon.tsx';

function SessionList({ sessions }: { readonly sessions: readonly Session[] }) {
  if (sessions.length === 0) return <p className="muted">No session has worked on this card.</p>;
  const newestFirst = [...sessions].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  return (
    <ul className="sessions">
      {newestFirst.map((session) => (
        <li key={session.id}>
          <SessionBadge session={session} /> <SessionIcon icon={session.icon} />
          <span className="session-id">{session.id.slice(0, 8)}</span>
          <div className="session-meta">
            {`started ${dateTime(session.startedAt)} · last activity ${dateTime(session.lastActivityAt)}`}
            {session.tmuxTarget !== null && ` · tmux ${session.tmuxTarget}`}
          </div>
          {session.lastMessage !== null && session.lastMessage !== '' && (
            <div className="session-meta">{session.lastMessage}</div>
          )}
        </li>
      ))}
    </ul>
  );
}

export function SessionHistory({ sessions }: { readonly sessions: readonly Session[] }) {
  return (
    <details className="session-history">
      <summary>{`Sessions (${String(sessions.length)})`}</summary>
      <SessionList sessions={sessions} />
    </details>
  );
}
