import { useEffect, useState } from 'react';

const clockTick = 60_000;

export function useMinuteClock(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, clockTick);
    return () => {
      window.clearInterval(timer);
    };
  }, []);
  return now;
}
