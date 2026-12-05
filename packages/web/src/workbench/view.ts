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

export const settingsCategories = [
  'appearance',
  'notifications',
  'spaces',
  'projects',
  'states',
  'layout',
  'shortcuts',
] as const;

export type SettingsCategory = (typeof settingsCategories)[number];

const settingsPrefix = '#settings/';

export function settingsHashOf(category: SettingsCategory): string {
  return `${settingsPrefix}${category}`;
}

export function settingsCategoryFromHash(hash: string): SettingsCategory | null {
  const named = hash.startsWith(settingsPrefix) ? hash.slice(settingsPrefix.length) : null;
  return settingsCategories.find((category) => category === named) ?? null;
}

export function viewFromHash(hash: string): ViewName {
  if (hash === '#dashboard') return 'dashboard';
  if (hash === '#remote' || hash.startsWith('#remote/')) return 'remote';
  if (hash === '#settings' || hash.startsWith(settingsPrefix)) return 'settings';
  if (hash === '#profile') return 'profile';
  return 'sessions';
}

export function hashOfView(view: ViewName, activeCardId: number | null, currentHash = ''): string {
  if (view === 'settings' && settingsCategoryFromHash(currentHash) !== null) return currentHash;
  if (view !== 'sessions') return `#${view}`;
  return activeCardId === null ? '' : `#card/${String(activeCardId)}`;
}

export function hashAfterChange(event: HashChangeEvent): string {
  const at = event.newURL.indexOf('#');
  return at === -1 ? window.location.hash : event.newURL.slice(at);
}

export function replaceAddressHash(hash: string): void {
  const { pathname, search, hash: currentHash, href } = window.location;
  if (currentHash === hash && !href.endsWith('#')) return;
  window.history.replaceState(window.history.state, '', `${pathname}${search}${hash}`);
}
