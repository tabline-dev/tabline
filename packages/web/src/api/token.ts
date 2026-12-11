export const storageKey = 'tracker-token';
export const deviceNotPairedReason = 'device-not-paired';

export type SignInState = 'signed-in' | 'signed-out' | 'unpaired';

const fragmentKey = 'token';

export interface FragmentSplit {
  readonly token: string | null;
  readonly remainingHash: string;
}

export function splitFragment(hash: string): FragmentSplit {
  const parts = hash.replace(/^#/, '').split('&');
  const prefix = `${fragmentKey}=`;
  const tokenPart = parts.find((part) => part.startsWith(prefix));
  if (tokenPart === undefined) return { token: null, remainingHash: hash };
  const rest = parts.filter((part) => part !== tokenPart && part !== '').join('&');
  const token = tokenPart.slice(prefix.length);
  return { token: token === '' ? null : token, remainingHash: rest === '' ? '' : `#${rest}` };
}

export function metaToken(page: Document): string {
  return page.querySelector('meta[name="tracker-token"]')?.getAttribute('content') ?? '';
}

export function chooseToken(candidates: {
  readonly fragment: string | null;
  readonly stored: string | null;
  readonly meta: string;
}): string {
  if (candidates.fragment !== null && candidates.fragment !== '') return candidates.fragment;
  if (candidates.meta !== '') return candidates.meta;
  return candidates.stored ?? '';
}

export interface TokenStore {
  readonly read: () => string | null;
  readonly write: (token: string) => void;
  readonly clear: () => void;
}

export function createTokenStore(storage: () => Storage): TokenStore {
  let memory: string | null = null;
  return {
    read: () => {
      try {
        return storage().getItem(storageKey) ?? memory;
      } catch {
        return memory;
      }
    },
    write: (token) => {
      memory = token;
      try {
        storage().setItem(storageKey, token);
      } catch {
        return;
      }
    },
    clear: () => {
      memory = null;
      try {
        storage().removeItem(storageKey);
      } catch {
        return;
      }
    },
  };
}

export function findToken(page: Document, view: Window, store: TokenStore): string {
  const { token: fragment, remainingHash } = splitFragment(view.location.hash);
  if (fragment !== null) {
    store.write(fragment);
    const { pathname, search } = view.location;
    view.history.replaceState(view.history.state, '', `${pathname}${search}${remainingHash}`);
  }
  return chooseToken({ fragment, stored: store.read(), meta: metaToken(page) });
}

export function forgetToken(store: TokenStore, rejected: string): void {
  if (store.read() === rejected) store.clear();
}

const browserStore = createTokenStore(() => window.localStorage);
const listeners = new Set<() => void>();
let current: string | null = null;
let unpaired = false;

export function currentToken(): string {
  current ??= findToken(document, window, browserStore);
  return current;
}

export function rejectToken(rejected: string, reason: string | null = null): void {
  if (reason === deviceNotPairedReason) unpaired = true;
  forgetToken(browserStore, rejected);
  const next = findToken(document, window, browserStore);
  current = next === rejected ? '' : next;
  notifyListeners();
}

function reloadToken(): void {
  current = findToken(document, window, browserStore);
  notifyListeners();
}

function notifyListeners(): void {
  for (const listener of listeners) listener();
}

window.addEventListener('hashchange', () => {
  if (splitFragment(window.location.hash).token !== null) reloadToken();
});

window.addEventListener('storage', (event) => {
  if (event.key === storageKey) reloadToken();
});

export function subscribeToken(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function hasToken(): boolean {
  return currentToken() !== '';
}

export function signInState(): SignInState {
  if (hasToken()) return 'signed-in';
  return unpaired ? 'unpaired' : 'signed-out';
}

export function adoptToken(token: string): void {
  browserStore.write(token);
  unpaired = false;
  current = token;
  notifyListeners();
}

export function forgetDevice(): void {
  browserStore.clear();
  unpaired = true;
  current = '';
  notifyListeners();
}
