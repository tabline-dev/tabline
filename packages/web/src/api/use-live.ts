import { useEffect, useEffectEvent, useState } from 'react';
import { onChange } from './events.ts';
import { messageOf } from './use-action.ts';

export type Live<T> =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly value: T }
  | { readonly status: 'failed'; readonly message: string };

export function useLive<T>(key: string, load: () => Promise<T>): Live<T> {
  const [live, setLive] = useState<Live<T>>({ status: 'loading' });
  const fetchLatest = useEffectEvent(load);
  // biome-ignore lint/correctness/useExhaustiveDependencies: key restarts the subscription
  useEffect(() => {
    let current = true;
    let latestRequest = 0;
    const refresh = () => {
      latestRequest += 1;
      const request = latestRequest;
      const isLatest = () => current && request === latestRequest;
      fetchLatest().then(
        (value) => {
          if (isLatest()) setLive({ status: 'ready', value });
        },
        (error: unknown) => {
          if (isLatest()) setLive({ status: 'failed', message: messageOf(error) });
        },
      );
    };
    refresh();
    const unsubscribe = onChange(refresh);
    return () => {
      current = false;
      unsubscribe();
    };
  }, [key]);
  return live;
}
