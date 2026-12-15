import type { ReleaseView } from '@tracker/core/types';
import { useEffect, useState } from 'react';
import { getRelease } from '../api/client.ts';

const releasePollMs = 60 * 60 * 1000;

export function useRelease(): ReleaseView | null {
  const [release, setRelease] = useState<ReleaseView | null>(null);
  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const next = await getRelease();
        if (active) setRelease(next);
      } catch {
        return;
      }
    };
    void load();
    const timer = setInterval(() => {
      void load();
    }, releasePollMs);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);
  return release;
}
