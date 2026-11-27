import { describe, expect, it } from 'vitest';
import {
  chooseToken,
  createTokenStore,
  findToken,
  forgetToken,
  metaToken,
  splitFragment,
  storageKey,
} from '../src/api/token.ts';

function pageWith(head: string): Document {
  return new DOMParser().parseFromString(`<html><head>${head}</head></html>`, 'text/html');
}

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => {
      values.clear();
    },
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => {
      values.delete(key);
    },
    setItem: (key, value) => {
      values.set(key, value);
    },
  };
}

function blockedStorage(): Storage {
  throw new Error('storage is blocked');
}

function fakeWindow(hash: string): Window & { replaced: string[] } {
  const replaced: string[] = [];
  return {
    location: { hash, pathname: '/', search: '' },
    history: {
      state: null,
      replaceState: (_state: unknown, _title: string, url: string) => {
        replaced.push(url);
      },
    },
    replaced,
  } as unknown as Window & { replaced: string[] };
}

describe('splitFragment', () => {
  it('takes the token out of a fragment that holds only the token', () => {
    expect(splitFragment('#token=abc')).toEqual({ token: 'abc', remainingHash: '' });
  });

  it('keeps the open card when the token comes with it', () => {
    expect(splitFragment('#token=abc&card/12')).toEqual({
      token: 'abc',
      remainingHash: '#card/12',
    });
    expect(splitFragment('#card/12&token=abc')).toEqual({
      token: 'abc',
      remainingHash: '#card/12',
    });
  });

  it('leaves a fragment without a token alone', () => {
    expect(splitFragment('#card/12')).toEqual({ token: null, remainingHash: '#card/12' });
    expect(splitFragment('')).toEqual({ token: null, remainingHash: '' });
  });

  it('treats an empty token as no token', () => {
    expect(splitFragment('#token=').token).toBeNull();
  });
});

describe('chooseToken', () => {
  it('prefers the fragment, then the dev page meta tag, then storage', () => {
    expect(chooseToken({ fragment: 'f', stored: 's', meta: 'm' })).toBe('f');
    expect(chooseToken({ fragment: null, stored: 's', meta: 'm' })).toBe('m');
    expect(chooseToken({ fragment: null, stored: 's', meta: '' })).toBe('s');
    expect(chooseToken({ fragment: null, stored: '', meta: '' })).toBe('');
  });
});

describe('metaToken', () => {
  it('reads the token the dev server put into the page', () => {
    expect(metaToken(pageWith('<meta name="tracker-token" content="abc123" />'))).toBe('abc123');
  });

  it('is empty when the page carries no token', () => {
    expect(metaToken(pageWith(''))).toBe('');
  });
});

describe('createTokenStore', () => {
  it('keeps the token in the given storage under the tracker key', () => {
    const storage = memoryStorage();
    const store = createTokenStore(() => storage);
    store.write('abc');
    expect(storage.getItem(storageKey)).toBe('abc');
    expect(store.read()).toBe('abc');
    store.clear();
    expect(store.read()).toBeNull();
    expect(storage.getItem(storageKey)).toBeNull();
  });

  it('falls back to memory when storage is blocked', () => {
    const store = createTokenStore(blockedStorage);
    expect(store.read()).toBeNull();
    store.write('abc');
    expect(store.read()).toBe('abc');
    store.clear();
    expect(store.read()).toBeNull();
  });
});

describe('findToken', () => {
  it('stores a fragment token and removes it from the address', () => {
    const storage = memoryStorage();
    const view = fakeWindow('#token=abc');
    const token = findToken(
      pageWith(''),
      view,
      createTokenStore(() => storage),
    );
    expect(token).toBe('abc');
    expect(storage.getItem(storageKey)).toBe('abc');
    expect(view.replaced).toEqual(['/']);
  });

  it('keeps the open card in the address', () => {
    const view = fakeWindow('#token=abc&card/12');
    findToken(
      pageWith(''),
      view,
      createTokenStore(() => memoryStorage()),
    );
    expect(view.replaced).toEqual(['/#card/12']);
  });

  it('uses the stored token when the address has none and does not touch the address', () => {
    const storage = memoryStorage();
    storage.setItem(storageKey, 'kept');
    const view = fakeWindow('#card/3');
    expect(
      findToken(
        pageWith(''),
        view,
        createTokenStore(() => storage),
      ),
    ).toBe('kept');
    expect(view.replaced).toEqual([]);
  });

  it('uses the meta tag when no link token is given', () => {
    const view = fakeWindow('');
    const page = pageWith('<meta name="tracker-token" content="dev" />');
    expect(
      findToken(
        page,
        view,
        createTokenStore(() => memoryStorage()),
      ),
    ).toBe('dev');
  });

  it('still works when storage is blocked', () => {
    const view = fakeWindow('#token=abc');
    expect(findToken(pageWith(''), view, createTokenStore(blockedStorage))).toBe('abc');
  });

  it('is empty when no token is available anywhere', () => {
    expect(
      findToken(
        pageWith(''),
        fakeWindow(''),
        createTokenStore(() => memoryStorage()),
      ),
    ).toBe('');
  });
});

describe('forgetToken', () => {
  it('forgets the stored token the server rejected', () => {
    const storage = memoryStorage();
    const store = createTokenStore(() => storage);
    store.write('old');
    forgetToken(store, 'old');
    expect(store.read()).toBeNull();
  });

  it('keeps a newer token another tab stored meanwhile', () => {
    const storage = memoryStorage();
    const store = createTokenStore(() => storage);
    store.write('new');
    forgetToken(store, 'old');
    expect(store.read()).toBe('new');
  });
});
