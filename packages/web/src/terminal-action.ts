import type { Session } from '@tracker/core/types';

export type TerminalAction =
  | { readonly kind: 'open'; readonly sessionId: string }
  | {
      readonly kind: 'resume-here';
      readonly sessionId: string;
      readonly busy: 'working' | 'asking' | null;
    }
  | { readonly kind: 'resume'; readonly sessionId: string }
  | { readonly kind: 'start' };

function latestOf(sessions: readonly Session[]): Session | null {
  let latest: Session | null = null;
  for (const session of sessions) {
    if (latest === null || session.startedAt > latest.startedAt) latest = session;
  }
  return latest;
}

export function terminalActionOf(sessions: readonly Session[]): TerminalAction {
  const current = latestOf(sessions.filter((session) => session.state !== 'ended'));
  if (current !== null) {
    const attachable = current.tmuxTarget !== null && current.tmuxSocket !== null;
    if (attachable) return { kind: 'open', sessionId: current.id };
    const busy = current.state === 'working' || current.state === 'asking' ? current.state : null;
    return { kind: 'resume-here', sessionId: current.id, busy };
  }
  const latest = latestOf(sessions);
  return latest === null ? { kind: 'start' } : { kind: 'resume', sessionId: latest.id };
}
