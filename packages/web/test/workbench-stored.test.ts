import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readStored, readStoredNumber, writeStored } from '../src/workbench/stored.ts';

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

describe('readStoredNumber', () => {
  it('returns the stored number', () => {
    writeStored('width', '300');
    expect(readStoredNumber('width', 260, 200, 500)).toBe(300);
  });

  it('clamps to the minimum and maximum', () => {
    writeStored('width', '50');
    expect(readStoredNumber('width', 260, 200, 500)).toBe(200);
    writeStored('width', '900');
    expect(readStoredNumber('width', 260, 200, 500)).toBe(500);
  });

  it('returns the fallback for a missing or non-numeric value', () => {
    expect(readStoredNumber('width', 260, 200, 500)).toBe(260);
    writeStored('width', 'wide');
    expect(readStoredNumber('width', 260, 200, 500)).toBe(260);
    writeStored('width', '');
    expect(readStoredNumber('width', 260, 200, 500)).toBe(260);
  });

  it('returns the fallback when storage throws', () => {
    vi.stubGlobal('localStorage', throwingStorage());
    expect(readStoredNumber('width', 260, 200, 500)).toBe(260);
  });
});
