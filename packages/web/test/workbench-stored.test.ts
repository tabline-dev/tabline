import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readStored, writeStored } from '../src/workbench/stored.ts';

function memoryStorage(): Storage {
  const entries = new Map<string, string>();
  return {
    get length() {
      return entries.size;
    },
    clear: () => {
      entries.clear();
    },
    getItem: (key) => entries.get(key) ?? null,
    key: (index) => [...entries.keys()][index] ?? null,
    removeItem: (key) => {
      entries.delete(key);
    },
    setItem: (key, value) => {
      entries.set(key, value);
    },
  };
}

function throwingStorage(): Storage {
  const fail = (): never => {
    throw new Error('storage unavailable');
  };
  const storage = memoryStorage();
  storage.getItem = fail;
  storage.setItem = fail;
  return storage;
}

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('readStored and writeStored', () => {
  it('reads back what was written', () => {
    writeStored('key', 'value');
    expect(readStored('key')).toBe('value');
  });

  it('reads null for an unknown key', () => {
    expect(readStored('missing')).toBeNull();
  });

  it('swallows storage exceptions', () => {
    vi.stubGlobal('localStorage', throwingStorage());
    expect(() => {
      writeStored('key', 'value');
    }).not.toThrow();
    expect(readStored('key')).toBeNull();
  });
});
