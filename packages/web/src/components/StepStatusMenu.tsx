import {
  type SettableStepStatus,
  type StepStatus,
  stepStatusChoicesOf,
  stepStatusLabels,
} from '@tracker/core/step-status';
import { useEffect, useRef, useState } from 'react';
import { moveFocusWithin } from '../menu-focus.ts';

export interface StepStatusMenuProps {
  readonly stepText: string;
  readonly status: StepStatus;
  readonly onSetStatus: (status: SettableStepStatus) => void;
}

export function StepStatusMenu({ stepText, status, onSetStatus }: StepStatusMenuProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const entries = menu.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]');
    const checked = menu.current?.querySelector<HTMLElement>('[aria-checked="true"]');
    (checked ?? entries?.[0])?.focus();
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (event.target instanceof Node && root.current?.contains(event.target) !== true) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', closeOnOutsidePointer);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePointer);
    };
  }, [open]);
  const closeAndRefocus = () => {
    setOpen(false);
    button.current?.focus();
  };
  const label = stepStatusLabels[status];
  return (
    <span className="step-status-menu" ref={root}>
      <button
        ref={button}
        type="button"
        className="step-status"
        data-status={status}
        aria-label={`Status of ${stepText}`}
        title={`${label}: change the status`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
        }}
      >
        <span className="status-indicator-dot" aria-hidden="true" />
        <span className="step-status-label">{label}</span>
      </button>
      {open && (
        <div
          ref={menu}
          role="menu"
          aria-label={`Set the status of ${stepText}`}
          className="pane-menu-popup step-status-popup"
          tabIndex={-1}
          onKeyDown={(event) => {
            if (event.key === 'Escape' || event.key === 'Tab') {
              event.preventDefault();
              event.stopPropagation();
              closeAndRefocus();
              return;
            }
            if (menu.current !== null && moveFocusWithin(menu.current, event.key)) {
              event.preventDefault();
            }
          }}
        >
          {status === 'needs-you' && (
            <span className="pane-menu-heading">The session asks about this step</span>
          )}
          {stepStatusChoicesOf(status).map((choice) => (
            <button
              key={choice}
              type="button"
              role="menuitemradio"
              aria-checked={choice === status}
              data-status={choice}
              tabIndex={-1}
              onClick={() => {
                closeAndRefocus();
                if (choice !== status) onSetStatus(choice);
              }}
            >
              <span className="status-indicator-dot" aria-hidden="true" />
              {stepStatusLabels[choice]}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}
