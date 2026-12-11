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
  lines,
}: {
  readonly id: string;
  readonly lines: readonly StepProgressLine[];
}) {
  return (
    <div role="tooltip" id={id} className="step-progress-tooltip">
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
  const label = useRef<HTMLLabelElement>(null);
  const visible = explained && shown;
  useEffect(() => {
    if (!visible || !touch) return;
    const hideOnTapElsewhere = (event: globalThis.PointerEvent) => {
      if (event.target instanceof Node && label.current?.contains(event.target) === true) return;
      setShown(false);
    };
    document.addEventListener('pointerdown', hideOnTapElsewhere);
    return () => {
      document.removeEventListener('pointerdown', hideOnTapElsewhere);
    };
  }, [visible, touch]);
  const showOnHover = (event: PointerEvent<HTMLLabelElement>) => {
    if (!touch && event.pointerType !== 'touch') setShown(true);
  };
  const hideOnLeave = (event: PointerEvent<HTMLLabelElement>) => {
    if (touch || event.pointerType === 'touch') return;
    if (label.current?.contains(document.activeElement) === true) return;
    setShown(false);
  };
  const firstTapExplains = (event: MouseEvent<HTMLSpanElement>) => {
    if (!touch || !explained || shown) return;
    event.preventDefault();
    setShown(true);
  };
  return (
    <>
      <label
        ref={label}
        className={`step-check${started ? ' step-check-started' : ''}${explained && touch ? ' step-check-tappable' : ''}`}
        onPointerEnter={showOnHover}
        onPointerLeave={hideOnLeave}
      >
        <input
          type="checkbox"
          aria-label={`Done: ${item.text}`}
          aria-describedby={visible ? tooltipId : undefined}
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
      {visible && (
        <StepProgressTooltip
          id={tooltipId}
          lines={[...progressLinesOf(), ...(touch ? [tapAgainHint] : [])]}
        />
      )}
    </>
  );
}
