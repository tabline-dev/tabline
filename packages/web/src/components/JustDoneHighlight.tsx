import { useEffect, useRef, useState } from 'react';
import {
  type DoneHighlights,
  doneHighlightFadeMs,
  doneHighlightHoldMs,
} from '../workbench/done-highlights.ts';
import { prefersReducedMotion } from '../workbench/use-reference-highlight.ts';

type HighlightMotion = 'full' | 'reduced';

const visibleShare = 0.5;

export interface JustDoneHighlightProps {
  readonly stepId: number;
  readonly highlights: DoneHighlights;
}

export function JustDoneHighlight({ stepId, highlights }: JustDoneHighlightProps) {
  const anchor = useRef<HTMLSpanElement>(null);
  const [motion, setMotion] = useState<HighlightMotion | null>(null);
  useEffect(() => {
    const row = anchor.current?.closest('li');
    if (row == null || !highlights.waits(stepId, Date.now())) return;
    let rowInView = false;
    let endTimer: number | undefined;
    const observer =
      typeof IntersectionObserver === 'function'
        ? new IntersectionObserver(
            (entries) => {
              for (const entry of entries) rowInView = entry.intersectionRatio >= visibleShare;
              playWhenSeen();
            },
            { threshold: [0, visibleShare, 1] },
          )
        : null;
    function stopWatching() {
      observer?.disconnect();
      document.removeEventListener('visibilitychange', playWhenSeen);
    }
    function playWhenSeen() {
      if (!rowInView || document.visibilityState !== 'visible') return;
      stopWatching();
      if (!highlights.waits(stepId, Date.now())) return;
      highlights.markPlayed(stepId);
      const reduced = prefersReducedMotion();
      setMotion(reduced ? 'reduced' : 'full');
      endTimer = window.setTimeout(
        () => {
          setMotion(null);
        },
        reduced ? doneHighlightHoldMs : doneHighlightHoldMs + doneHighlightFadeMs,
      );
    }
    document.addEventListener('visibilitychange', playWhenSeen);
    if (observer === null) {
      rowInView = true;
      playWhenSeen();
    } else {
      observer.observe(row);
    }
    return () => {
      stopWatching();
      window.clearTimeout(endTimer);
    };
  }, [stepId, highlights]);
  return (
    <span ref={anchor} className="step-highlight-anchor" aria-hidden="true">
      {motion !== null && <span className="step-just-done" data-motion={motion} />}
    </span>
  );
}
