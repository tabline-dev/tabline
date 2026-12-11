import type { StepStatus } from '@tracker/core/step-status';
import type { PlanItem } from '@tracker/core/types';
import { type MouseEvent, type PointerEvent, useEffect, useId, useRef, useState } from 'react';
import type { StepProgressLine } from '../workbench/step-progress.ts';

const tapAgainHint: StepProgressLine = { label: 'Done?', text: 'Tap again to mark it done' };

export interface StepCheckProps {
  readonly item: PlanItem;
  readonly status: StepStatus;
  readonly touch: boolean;
  readonly progressLinesOf: (() => readonly StepProgressLine[]) | null;
  readonly onToggle: (done: boolean) => void;
}

function StepProgressTooltip({
  id,
  open,
  lines,
}: {
  readonly id: string;
  readonly open: boolean;
  readonly lines: readonly StepProgressLine[];
}) {
  return (
    <div
      role={open ? 'tooltip' : undefined}
      id={id}
      className={open ? 'step-progress-tooltip' : 'visually-hidden'}
    >
      {lines.map((line) => (
        <span key={line.label} className="step-progress-line">
          <span className="step-progress-label">{line.label}</span>
          <span className="step-progress-text">{line.text}</span>
        </span>
      ))}
    </div>
  );
}

export function StepCheck({ item, status, touch, progressLinesOf, onToggle }: StepCheckProps) {
  const started = item.startedAt !== null && !item.done;
  const working = status === 'in-progress' || status === 'needs-you';
  const explained = started && progressLinesOf !== null;
  const [shown, setShown] = useState(false);
  const tooltipId = useId();
  const anchor = useRef<HTMLSpanElement>(null);
  const visible = explained && shown;
  useEffect(() => {
    if (!visible || !touch) return;
    const hideOnTapElsewhere = (event: globalThis.PointerEvent) => {
      if (event.target instanceof Node && anchor.current?.contains(event.target) === true) return;
      setShown(false);
    };
    document.addEventListener('pointerdown', hideOnTapElsewhere);
    return () => {
      document.removeEventListener('pointerdown', hideOnTapElsewhere);
    };
  }, [visible, touch]);
  useEffect(() => {
    if (!visible || touch) return;
    const hideOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setShown(false);
    };
    document.addEventListener('keydown', hideOnEscape);
    return () => {
      document.removeEventListener('keydown', hideOnEscape);
    };
  }, [visible, touch]);
  const showOnHover = (event: PointerEvent<HTMLSpanElement>) => {
    if (!touch && event.pointerType !== 'touch') setShown(true);
  };
  const hideOnLeave = (event: PointerEvent<HTMLSpanElement>) => {
    if (touch || event.pointerType === 'touch') return;
    if (anchor.current?.contains(document.activeElement) === true) return;
    setShown(false);
  };
  const firstTapExplains = (event: MouseEvent<HTMLSpanElement>) => {
    if (!touch || !explained || shown) return;
    event.preventDefault();
    setShown(true);
  };
  return (
    <span
      ref={anchor}
      className="step-check-anchor"
      onPointerEnter={showOnHover}
      onPointerLeave={hideOnLeave}
    >
      <label
        className={`step-check${started ? ' step-check-started' : ''}${explained && touch ? ' step-check-tappable' : ''}`}
      >
        <input
          type="checkbox"
          aria-label={`Done: ${item.text}`}
          aria-describedby={explained ? tooltipId : undefined}
          checked={item.done}
          onChange={(event) => {
            setShown(false);
            onToggle(event.target.checked);
          }}
          onFocus={() => {
            if (!touch) setShown(true);
          }}
          onBlur={() => {
            setShown(false);
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Escape' || !visible) return;
            event.preventDefault();
            event.stopPropagation();
            setShown(false);
          }}
        />
        {started && status === 'paused' && (
          <>
            <span
              className="indicator indicator-paused"
              aria-hidden="true"
              onClick={firstTapExplains}
            />
            <span className="visually-hidden">Paused on this step</span>
          </>
        )}
        {started && working && (
          <>
            <span
              className="indicator indicator-spinner"
              aria-hidden="true"
              onClick={firstTapExplains}
            />
            <span className="visually-hidden">Working on this step</span>
          </>
        )}
      </label>
      {explained && (
        <StepProgressTooltip
          id={tooltipId}
          open={visible}
          lines={[...progressLinesOf(), ...(visible && touch ? [tapAgainHint] : [])]}
        />
      )}
    </span>
  );
}
