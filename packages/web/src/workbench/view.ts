export type ViewName = 'dashboard' | 'sessions' | 'remote' | 'settings' | 'profile';

export type RemotePanel = 'access' | 'server' | 'telegram';

export interface RemoteFocusRequest {
  readonly panel: RemotePanel;
}

const remotePanels: readonly RemotePanel[] = ['access', 'server', 'telegram'];

export function remoteHashOf(panel: RemotePanel): string {
  return `#remote/${panel}`;
}

export function remotePanelFromHash(hash: string): RemotePanel | null {
  const named = hash.startsWith('#remote/') ? hash.slice('#remote/'.length) : null;
  return remotePanels.find((panel) => panel === named) ?? null;
}

export function viewFromHash(hash: string): ViewName {
  if (hash === '#dashboard') return 'dashboard';
  if (hash === '#remote' || hash.startsWith('#remote/')) return 'remote';
  if (hash === '#settings') return 'settings';
  if (hash === '#profile') return 'profile';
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
