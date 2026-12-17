import {
  type CSSProperties,
  type DOMAttributes,
  type KeyboardEvent,
  type PointerEvent,
  type Ref,
  useEffect,
  useRef,
  useState,
} from 'react';
import { moveFocusWithin } from '../menu-focus.ts';
import type { DropSide } from '../workbench/pane-layout.ts';

const sideLabels: readonly (readonly [DropSide, string])[] = [
  ['left', 'Left'],
  ['right', 'Right'],
  ['top', 'Top'],
  ['bottom', 'Bottom'],
];

interface PaneMenuProps {
  readonly paneTitle: string;
  readonly onMove: (side: DropSide) => void;
}

function PaneMenu({ paneTitle, onMove }: PaneMenuProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open) menu.current?.querySelector<HTMLElement>('[role^="menuitem"]')?.focus();
  }, [open]);
  const closeAndRefocus = () => {
    setOpen(false);
    toggle.current?.focus();
  };
  return (
    <div className="pane-menu" ref={root}>
      <button
        ref={toggle}
        type="button"
        className="pane-button"
        aria-label={`${paneTitle} pane menu`}
        title="Move pane"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
        }}
      >
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          <circle cx="3" cy="8" r="1.3" fill="currentColor" />
          <circle cx="8" cy="8" r="1.3" fill="currentColor" />
          <circle cx="13" cy="8" r="1.3" fill="currentColor" />
        </svg>
      </button>
      {open && (
        <div
          ref={menu}
          role="menu"
          aria-label={`${paneTitle} pane`}
          className="pane-menu-popup"
          tabIndex={-1}
          onBlur={(event) => {
            const next = event.relatedTarget;
            if (!(next instanceof Node && root.current?.contains(next) === true)) setOpen(false);
          }}
          onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
            if (event.key === 'Escape') {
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
          <div className="pane-menu-group">
            <span className="pane-menu-heading" aria-hidden="true">
              Move to
            </span>
            {sideLabels.map(([side, label]) => (
              <button
                key={side}
                type="button"
                role="menuitem"
                tabIndex={-1}
                onClick={() => {
                  closeAndRefocus();
                  onMove(side);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export interface PanePoint {
  readonly x: number;
  readonly y: number;
}

export interface PaneSpot {
  readonly ref?: Ref<HTMLElement>;
  readonly style: CSSProperties;
  readonly atLeftEdge: boolean;
  readonly hidden: boolean;
  readonly maximized: boolean;
  readonly dragging: boolean;
  readonly dropSide: DropSide | null;
  readonly onMove: (side: DropSide) => void;
  readonly onToggleMaximize: () => void;
  readonly onDragStart: () => void;
  readonly onDragMove: (point: PanePoint) => void;
  readonly onDrop: (point: PanePoint) => void;
  readonly onDragCancel: () => void;
}

const headerControls =
  'button, input, select, option, textarea, a[href], label, [contenteditable], [role="button"], [role="switch"], [role="checkbox"], [role="combobox"], [role="menu"], [role="menuitem"], [role="option"], [role="slider"], [role="tab"], [role="textbox"]';

function pressesHeaderControl(target: EventTarget): boolean {
  return target instanceof Element && target.closest(headerControls) !== null;
}

function pointOf(event: PointerEvent): PanePoint {
  return { x: event.clientX, y: event.clientY };
}

export function paneGrip(
  spot: Pick<PaneSpot, 'dragging' | 'onDragStart' | 'onDragMove' | 'onDrop' | 'onDragCancel'>,
  movable: boolean,
): DOMAttributes<HTMLElement> {
  const { dragging, onDragStart, onDragMove, onDrop, onDragCancel } = spot;
  return {
    onPointerDown: (event) => {
      if (!movable || event.button !== 0) return;
      if (pressesHeaderControl(event.target)) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      onDragStart();
    },
    onPointerMove: (event) => {
      if (dragging) onDragMove(pointOf(event));
    },
    onPointerUp: (event) => {
      if (dragging) onDrop(pointOf(event));
    },
    onPointerCancel: onDragCancel,
    onLostPointerCapture: () => {
      if (dragging) onDragCancel();
    },
  };
}

export function PaneButtons({
  title,
  movable = true,
  maximizable = true,
  maximized,
  onMove,
  onToggleMaximize,
}: Pick<PaneSpot, 'maximized' | 'onMove' | 'onToggleMaximize'> & {
  readonly title: string;
  readonly movable?: boolean;
  readonly maximizable?: boolean;
}) {
  return (
    <>
      {movable && <PaneMenu paneTitle={title} onMove={onMove} />}
      {maximizable && (
        <button
          type="button"
          className="pane-button"
          aria-label={`Maximize ${title} pane`}
          title={maximized ? 'Restore' : 'Maximize'}
          aria-pressed={maximized}
          onClick={onToggleMaximize}
        >
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
            {maximized ? (
              <path
                d="M5.5 2.5h8v8M2.5 5.5h8v8h-8z"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.3"
              />
            ) : (
              <rect
                x="2.5"
                y="2.5"
                width="11"
                height="11"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.3"
              />
            )}
          </svg>
        </button>
      )}
    </>
  );
}

export function DropZone({ side }: { readonly side: DropSide | null }) {
  return side === null ? null : (
    <div className="drop-zone" data-drop-side={side} aria-hidden="true" />
  );
}
