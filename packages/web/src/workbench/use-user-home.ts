import { useEffect, useState } from 'react';
import { getMachine } from '../api/client.ts';

export function useUserHome(): string | null {
  const [userHome, setUserHome] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const { userHome: found } = await getMachine();
        if (!cancelled) setUserHome(found);
      } catch {
        return;
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, []);
  return userHome;
}
