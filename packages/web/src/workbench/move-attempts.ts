const attemptedSessionIds = new Set<string>();

export function claimMoveAttempt(sessionId: string): boolean {
  if (attemptedSessionIds.has(sessionId)) return false;
  attemptedSessionIds.add(sessionId);
  return true;
}

export function forgetAttemptedMoves(): void {
  attemptedSessionIds.clear();
}
