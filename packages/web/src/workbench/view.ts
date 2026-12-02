export type ViewName = 'dashboard' | 'sessions' | 'settings';

export function viewFromHash(hash: string): ViewName {
  if (hash === '#dashboard') return 'dashboard';
  if (hash === '#settings') return 'settings';
  return 'sessions';
}

export function hashOfView(view: ViewName, activeCardId: number | null): string {
  if (view !== 'sessions') return `#${view}`;
  return activeCardId === null ? '' : `#card/${String(activeCardId)}`;
}

export function hashAfterChange(event: HashChangeEvent): string {
  const at = event.newURL.indexOf('#');
  return at === -1 ? window.location.hash : event.newURL.slice(at);
}
