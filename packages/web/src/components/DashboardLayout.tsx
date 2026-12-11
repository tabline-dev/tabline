import {
  Fragment,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  type DashboardSegment,
  type DashboardWidgetId,
  dashboardOrderSetting,
  dashboardSegmentsOf,
  dashboardWidgetTitles,
  defaultDashboardOrder,
  isDefaultDashboardOrder,
  movedWithin,
  orderAfterHovering,
  type PlacedWidget,
  type ScreenPoint,
  withVisibleOrder,
} from '../workbench/dashboard-order.ts';
import { useStoredSetting } from '../workbench/stored-setting.ts';
import { useAwayEndsKeyboardMove } from '../workbench/use-away-ends-keyboard-move.ts';
import { useEdgeAutoScroll } from '../workbench/use-edge-auto-scroll.ts';
import { useEscapeCancelsDrag } from '../workbench/use-escape-cancels-drag.ts';

const primaryButton = 0;
const mouseDragThresholdPixels = 4;
const touchSlopPixels = 8;
const longPressMilliseconds = 300;
const shiftMilliseconds = 180;

export interface WidgetFrame {
  readonly widget: DashboardWidgetId;
  readonly grip: ReactNode;
  readonly dragged: boolean;
}

export type WidgetRenderer = (frame: WidgetFrame) => ReactNode;

type MoveMode = 'keyboard' | 'pointer';

interface WidgetMove {
  readonly widget: DashboardWidgetId;
  readonly mode: MoveMode;
  readonly order: readonly DashboardWidgetId[];
}

interface PointerPress {
  readonly widget: DashboardWidgetId;
  readonly pointerId: number;
  readonly touch: boolean;
  readonly start: ScreenPoint;
  longPressTimer: number | null;
}

function pointOf(event: PointerEvent): ScreenPoint {
  return { x: event.clientX, y: event.clientY };
}

function distanceBetween(from: ScreenPoint, to: ScreenPoint): number {
  return Math.hypot(to.x - from.x, to.y - from.y);
}

function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function widgetElementsIn(root: HTMLElement | null): HTMLElement[] {
  return root === null ? [] : [...root.querySelectorAll<HTMLElement>('[data-widget-id]')];
}

function widgetIdOf(element: HTMLElement): DashboardWidgetId | undefined {
  const id = element.dataset['widgetId'];
  return defaultDashboardOrder.find((known) => known === id);
}

function placedWidgetsIn(root: HTMLElement | null): PlacedWidget[] {
  return widgetElementsIn(root).flatMap((element) => {
    const id = widgetIdOf(element);
    return id === undefined ? [] : [{ id, box: element.getBoundingClientRect() }];
  });
}

function positionText(order: readonly DashboardWidgetId[], widget: DashboardWidgetId): string {
  return `position ${String(order.indexOf(widget) + 1)} of ${String(order.length)}`;
}

function keyboardStep(key: string): number {
  if (key === 'ArrowUp' || key === 'ArrowLeft') return -1;
  if (key === 'ArrowDown' || key === 'ArrowRight') return 1;
  return 0;
}

function isPickKey(key: string): boolean {
  return key === 'Enter' || key === ' ';
}

function isRun(segment: DashboardSegment): boolean {
  return segment.kind === 'run';
}

function GripIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      {[5, 11].flatMap((x) =>
        [3, 8, 13].map((y) => (
          <circle key={`${String(x)}-${String(y)}`} cx={x} cy={y} r="1.3" fill="currentColor" />
        )),
      )}
    </svg>
  );
}

function useShiftAnimation(root: RefObject<HTMLDivElement | null>) {
  const positionsBefore = useRef<ReadonlyMap<string, DOMRect> | null>(null);
  const runningAnimations = useRef(0);
  useLayoutEffect(() => {
    const before = positionsBefore.current;
    positionsBefore.current = null;
    if (before === null || prefersReducedMotion()) return;
    for (const element of widgetElementsIn(root.current)) {
      const previous = before.get(element.dataset['widgetId'] ?? '');
      if (previous === undefined || typeof element.animate !== 'function') continue;
      const now = element.getBoundingClientRect();
      const shiftX = previous.left - now.left;
      const shiftY = previous.top - now.top;
      if (shiftX === 0 && shiftY === 0) continue;
      const animation = element.animate(
        [
          { transform: `translate(${String(shiftX)}px, ${String(shiftY)}px)` },
          { transform: 'none' },
        ],
        { duration: shiftMilliseconds, easing: 'ease-out' },
      );
      runningAnimations.current += 1;
      const release = () => {
        runningAnimations.current -= 1;
      };
      void animation.finished.then(release, release);
    }
  });
  return {
    rememberPositions: () => {
      positionsBefore.current = new Map(
        widgetElementsIn(root.current).map((element) => [
          element.dataset['widgetId'] ?? '',
          element.getBoundingClientRect(),
        ]),
      );
    },
    isShifting: () => runningAnimations.current > 0,
  };
}

export function ResetLayoutButton() {
  const order = useStoredSetting(dashboardOrderSetting);
  return (
    <button
      type="button"
      className="pane-button dashboard-reset"
      aria-label="Reset layout"
      title="Reset layout"
      disabled={isDefaultDashboardOrder(order)}
      onClick={() => {
        dashboardOrderSetting.write(defaultDashboardOrder);
      }}
    >
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
        <path
          d="M3 8a5 5 0 1 0 1.6-3.7M3 2.5v2.8h2.8"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

export function DashboardWidgets({
  widgets,
}: {
  readonly widgets: ReadonlyMap<DashboardWidgetId, WidgetRenderer>;
}) {
  const storedOrder = useStoredSetting(dashboardOrderSetting);
  const [move, setMove] = useState<WidgetMove | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const press = useRef<PointerPress | null>(null);
  const instructionsId = useId();
  const shownOrder = storedOrder.filter((id) => widgets.has(id));
  const order = move?.order ?? shownOrder;
  const { rememberPositions, isShifting } = useShiftAnimation(root);
  const latestMove = useRef(move);

  useEffect(() => {
    latestMove.current = move;
  });

  useEffect(
    () => () => {
      const timer = press.current?.longPressTimer;
      if (timer !== null && timer !== undefined) window.clearTimeout(timer);
    },
    [],
  );

  useLayoutEffect(() => {
    if (move?.mode !== 'keyboard') return;
    const grip = root.current?.querySelector<HTMLElement>(
      `[data-widget-id="${move.widget}"] .widget-grip`,
    );
    if (grip !== null && grip !== undefined && document.activeElement !== grip) grip.focus();
  }, [move]);

  const showOrder = (next: WidgetMove | null) => {
    rememberPositions();
    setMove(next);
  };

  const begin = (
    widget: DashboardWidgetId,
    mode: MoveMode,
    order: readonly DashboardWidgetId[] = shownOrder,
  ) => {
    showOrder({ widget, mode, order });
  };

  const commit = (finished: WidgetMove) => {
    dashboardOrderSetting.write(withVisibleOrder(storedOrder, finished.order));
    setMove(null);
  };

  const cancel = () => {
    showOrder(null);
    return shownOrder;
  };

  const dropMove = (lifted: WidgetMove) => {
    commit(lifted);
    setAnnouncement(
      `${dashboardWidgetTitles[lifted.widget]} dropped, ${positionText(lifted.order, lifted.widget)}`,
    );
  };

  const cancelKeyboardMove = (lifted: WidgetMove) => {
    setAnnouncement(
      `${dashboardWidgetTitles[lifted.widget]} move cancelled, ${positionText(cancel(), lifted.widget)}`,
    );
  };

  const retarget = (point: ScreenPoint) => {
    if (move?.mode !== 'pointer' || isShifting()) return;
    const next = orderAfterHovering(move.order, move.widget, placedWidgetsIn(root.current), point);
    if (next !== move.order) showOrder({ ...move, order: next });
  };

  const autoScroll = useEdgeAutoScroll(root, retarget);

  const forgetPress = () => {
    autoScroll.stop();
    const timer = press.current?.longPressTimer;
    if (timer !== null && timer !== undefined) window.clearTimeout(timer);
    press.current = null;
  };

  useEscapeCancelsDrag(move?.mode === 'pointer', () => {
    forgetPress();
    cancel();
  });

  const startPointerDrag = (pressed: PointerPress, point: ScreenPoint) => {
    pressed.longPressTimer = null;
    root.current?.setPointerCapture(pressed.pointerId);
    const order = orderAfterHovering(
      shownOrder,
      pressed.widget,
      placedWidgetsIn(root.current),
      point,
    );
    begin(pressed.widget, 'pointer', order);
  };

  const pressGrip = (widget: DashboardWidgetId, event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== primaryButton || move?.mode === 'pointer') return;
    forgetPress();
    const touch = event.pointerType === 'touch' || event.pointerType === 'pen';
    const pressed: PointerPress = {
      widget,
      pointerId: event.pointerId,
      touch,
      start: pointOf(event),
      longPressTimer: null,
    };
    if (touch) {
      pressed.longPressTimer = window.setTimeout(() => {
        startPointerDrag(pressed, pressed.start);
      }, longPressMilliseconds);
    } else {
      event.preventDefault();
    }
    press.current = pressed;
  };

  const movePointer = (event: PointerEvent<HTMLDivElement>) => {
    const pressed = press.current;
    if (pressed?.pointerId !== event.pointerId) return;
    const point = pointOf(event);
    if (move?.mode !== 'pointer') {
      const distance = distanceBetween(pressed.start, point);
      if (pressed.touch && distance > touchSlopPixels) forgetPress();
      if (!pressed.touch && distance >= mouseDragThresholdPixels) {
        startPointerDrag(pressed, point);
        autoScroll.follow(point);
      }
      return;
    }
    autoScroll.follow(point);
    retarget(point);
  };

  const endPointer = (event: PointerEvent<HTMLDivElement>, drop: boolean) => {
    if (press.current?.pointerId !== event.pointerId) return;
    forgetPress();
    if (move?.mode !== 'pointer') return;
    if (drop) dropMove(move);
    else cancel();
  };

  useAwayEndsKeyboardMove(
    move?.mode === 'keyboard',
    () => {
      if (move !== null) cancelKeyboardMove(move);
    },
    () => {
      if (move !== null) dropMove(move);
    },
  );

  const pickUp = (widget: DashboardWidgetId) => {
    begin(widget, 'keyboard');
    setAnnouncement(
      `${dashboardWidgetTitles[widget]} picked up, ${positionText(shownOrder, widget)}`,
    );
  };

  const pressKey = (widget: DashboardWidgetId, event: KeyboardEvent<HTMLButtonElement>) => {
    const title = dashboardWidgetTitles[widget];
    if (move === null || move.widget !== widget) {
      if (!isPickKey(event.key) || move !== null) return;
      event.preventDefault();
      pickUp(widget);
      return;
    }
    if (isPickKey(event.key)) {
      event.preventDefault();
      dropMove(move);
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      cancelKeyboardMove(move);
      return;
    }
    const step = keyboardStep(event.key);
    if (step === 0) return;
    event.preventDefault();
    const from = move.order.indexOf(widget);
    const next = movedWithin(move.order, widget, from + step);
    if (next.indexOf(widget) === from) {
      setAnnouncement(`${title}, already ${step < 0 ? 'first' : 'last'}`);
      return;
    }
    showOrder({ ...move, order: next });
    setAnnouncement(`${title}, ${positionText(next, widget)}`);
  };

  const gripHasFocus = (widget: DashboardWidgetId) =>
    root.current?.querySelector(`[data-widget-id="${widget}"] .widget-grip`) ===
    document.activeElement;

  const gripOf = (widget: DashboardWidgetId) => {
    const title = dashboardWidgetTitles[widget];
    const lifted = move?.widget === widget;
    return (
      <button
        type="button"
        className="pane-button widget-grip"
        aria-label={`Move ${title}`}
        aria-describedby={instructionsId}
        aria-pressed={lifted}
        title="Drag to move"
        onPointerDown={(event) => {
          pressGrip(widget, event);
        }}
        onContextMenu={(event) => {
          event.preventDefault();
        }}
        onKeyDown={(event) => {
          pressKey(widget, event);
        }}
        onKeyUp={(event) => {
          if (event.key === ' ') event.preventDefault();
        }}
        onClick={(event) => {
          if (event.detail !== 0) return;
          if (move === null) pickUp(widget);
          else if (lifted) dropMove(move);
        }}
        onBlur={(event) => {
          if (!lifted || move.mode !== 'keyboard') return;
          if (event.relatedTarget !== null) {
            commit(move);
            return;
          }
          queueMicrotask(() => {
            const stillLifted = latestMove.current;
            if (
              stillLifted?.widget === widget &&
              stillLifted.mode === 'keyboard' &&
              !gripHasFocus(widget)
            )
              dropMove(stillLifted);
          });
        }}
      >
        <GripIcon />
      </button>
    );
  };

  const renderWidget = (widget: DashboardWidgetId) => {
    const render = widgets.get(widget);
    return render === undefined ? null : (
      <Fragment key={widget}>
        {render({ widget, grip: gripOf(widget), dragged: move?.widget === widget })}
      </Fragment>
    );
  };

  return (
    <div
      ref={root}
      className={`dashboard-widgets${move?.mode === 'pointer' ? ' dashboard-dragging' : ''}`}
      onPointerMove={movePointer}
      onPointerUp={(event) => {
        endPointer(event, true);
      }}
      onPointerCancel={(event) => {
        endPointer(event, false);
      }}
      onLostPointerCapture={(event) => {
        endPointer(event, false);
      }}
    >
      {dashboardSegmentsOf(order).map((segment, index, segments) =>
        segment.kind === 'full' ? (
          renderWidget(segment.widget)
        ) : (
          <div
            key={`run-${String(segments.slice(0, index).filter(isRun).length)}`}
            className={`dashboard-run${segment.side.length > 0 ? ' dashboard-run-split' : ''}`}
          >
            {renderWidget(segment.main)}
            {segment.side.length > 0 && (
              <div className="dashboard-side">{segment.side.map(renderWidget)}</div>
            )}
          </div>
        ),
      )}
      <p id={instructionsId} className="visually-hidden">
        Press Space or Enter to pick the widget up, the arrow keys to move it, Space or Enter to
        drop it and Escape to cancel.
      </p>
      <p
        className="visually-hidden dashboard-announcement"
        aria-live="assertive"
        aria-atomic="true"
      >
        {announcement}
      </p>
    </div>
  );
}
