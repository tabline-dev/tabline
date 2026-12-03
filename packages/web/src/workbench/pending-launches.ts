const launchedTargets = new Map<number, string>();

export function rememberCardLaunch(cardId: number, target: string): void {
  launchedTargets.set(cardId, target);
}

export function pendingLaunchOf(cardId: number): string | null {
  return launchedTargets.get(cardId) ?? null;
}

export function forgetCardLaunch(cardId: number): void {
  launchedTargets.delete(cardId);
}
