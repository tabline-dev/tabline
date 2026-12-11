import { useEffect, useEffectEvent, useState } from 'react';

export interface ReferenceHighlight {
  readonly number: number;
  readonly key: number;
}

export const highlightMs = 1500;

export function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function useReferenceHighlight(
  highlight: ReferenceHighlight | null,
  targetOf: (number: number) => Element | null | undefined,
): ReferenceHighlight | null {
  const [fadedKey, setFadedKey] = useState<number | null>(null);
  const scrollToTarget = useEffectEvent((number: number) => {
    targetOf(number)?.scrollIntoView({
      block: 'center',
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
  });
  const key = highlight?.key ?? null;
  const number = highlight?.number ?? null;
  useEffect(() => {
    if (key === null || number === null) return;
    scrollToTarget(number);
    const timer = setTimeout(() => {
      setFadedKey(key);
    }, highlightMs);
    return () => {
      clearTimeout(timer);
    };
  }, [key, number]);
  return highlight !== null && highlight.key !== fadedKey ? highlight : null;
}
