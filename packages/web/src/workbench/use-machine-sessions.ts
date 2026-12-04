import type { MachineSessionList } from '@tracker/core/types';
import { useEffect, useState } from 'react';
import { listMachineSessions } from '../api/client.ts';
import { messageOf } from '../api/use-action.ts';

export interface MachineSessionsLoad {
  readonly list: MachineSessionList | null;
  readonly failure: string | null;
}

export const partialScanRetryMs = 1000;

const notLoaded: MachineSessionsLoad = { list: null, failure: null };

export function useMachineSessions(enabled: boolean, spaceId: number | null): MachineSessionsLoad {
  const [load, setLoad] = useState<MachineSessionsLoad>(notLoaded);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const fetchList = async (mayRetry: boolean) => {
      try {
        const list = await listMachineSessions(spaceId);
        if (cancelled) return;
        setLoad({ list, failure: null });
        if (!list.complete && mayRetry) {
          retry = setTimeout(() => {
            void fetchList(false);
          }, partialScanRetryMs);
        }
      } catch (error) {
        if (!cancelled) setLoad((previous) => ({ ...previous, failure: messageOf(error) }));
      }
    };
    void fetchList(true);
    return () => {
      cancelled = true;
      clearTimeout(retry);
      setLoad(notLoaded);
    };
  }, [enabled, spaceId]);
  return load;
}
