import { useSyncExternalStore } from 'react';
import { readStored, writeStored } from './stored.ts';

export interface StoredSetting<T> {
  readonly read: () => T;
  readonly write: (value: T) => void;
  readonly subscribe: (listener: () => void) => () => void;
}

export function createStoredSetting<T>(
  key: string,
  parse: (raw: string | null) => T,
  serialize: (value: T) => string,
): StoredSetting<T> {
  const listeners = new Set<() => void>();
  let parsedFrom: { readonly raw: string | null; readonly value: T } | null = null;
  let unsaved: string | null = null;
  const read = (): T => {
    const raw = unsaved ?? readStored(key);
    if (parsedFrom?.raw !== raw) parsedFrom = { raw, value: parse(raw) };
    return parsedFrom.value;
  };
  const write = (value: T) => {
    const raw = serialize(value);
    writeStored(key, raw);
    unsaved = readStored(key) === raw ? null : raw;
    for (const listener of listeners) listener();
  };
  const subscribe = (listener: () => void) => {
    const followOtherWindows = (event: StorageEvent) => {
      if (event.key === key || event.key === null) listener();
    };
    listeners.add(listener);
    window.addEventListener('storage', followOtherWindows);
    return () => {
      listeners.delete(listener);
      window.removeEventListener('storage', followOtherWindows);
    };
  };
  return { read, write, subscribe };
}

export function useStoredSetting<T>(setting: StoredSetting<T>): T {
  return useSyncExternalStore(setting.subscribe, setting.read);
}
