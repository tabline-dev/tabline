import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { tourTargetSelector } from '../workbench/tour.ts';
import {
  type Box,
  cutoutOf,
  type PopoverPlacement,
  popoverPlacement,
  type Size,
} from '../workbench/tour-placement.ts';

export interface SpotlightAction {
  readonly label: string;
  readonly run: () => void;
}

export interface SpotlightStop {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly target: string | null;
  readonly beside?: string | null;
  readonly watchForProgress?: () => () => boolean;
  readonly action?: SpotlightAction;
  readonly closing?: ReactNode;
}

export interface TourSpotlightProps {
  readonly stops: readonly SpotlightStop[];
  readonly onEnter: (stop: SpotlightStop) => void;
  readonly onSkip: () => void;
  readonly onFinish: () => void;
  readonly targetWaitMs?: number;
  readonly pollMs?: number;
  readonly docked?: boolean;
}

type Direction = 1 | -1;

interface FoundTarget {
  readonly stopId: string;
  readonly element: HTMLElement;
}

function visibleTarget(target: string): HTMLElement | null {
  for (const element of document.querySelectorAll<HTMLElement>(tourTargetSelector(target))) {
    const rect = element.getBoundingClientRect();
    if (rect.width > 0 || rect.height > 0) return element;
  }
  return null;
}

function viewportSize(): Size {
  return { width: window.innerWidth, height: window.innerHeight };
}

function boxOf(element: Element): Box {
  const { top, left, width, height } = element.getBoundingClientRect();
  return { top, left, width, height };
}

function sameBox(first: Box | null, second: Box | null): boolean {
  if (first === null || second === null) return first === second;
  return (
    first.top === second.top &&
    first.left === second.left &&
    first.width === second.width &&
    first.height === second.height
  );
}

function useLatestTargetBox(target: HTMLElement | null, pollMs: number): Box | null {
  const [box, setBox] = useState<Box | null>(null);
  useEffect(() => {
    if (target === null) return;
    const measure = () => {
      if (!target.isConnected) return;
      const next = cutoutOf(boxOf(target), viewportSize());
      setBox((current) => (sameBox(current, next) ? current : next));
    };
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    const timer = window.setInterval(measure, pollMs);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
      window.clearInterval(timer);
    };
  }, [target, pollMs]);
  return box;
}

function focusablesOf(popover: HTMLElement | null): HTMLElement[] {
  return [...(popover?.querySelectorAll<HTMLElement>('button:not([disabled])') ?? [])];
}

function boxStyle(box: Box): CSSProperties {
  return { top: box.top, left: box.left, width: box.width, height: box.height };
}

function blockersAround(box: Box): Box[] {
  const bottom = box.top + box.height;
  const right = box.left + box.width;
  return [
    { top: 0, left: 0, width: window.innerWidth, height: box.top },
    { top: bottom, left: 0, width: window.innerWidth, height: window.innerHeight - bottom },
    { top: box.top, left: 0, width: box.left, height: box.height },
    { top: box.top, left: right, width: window.innerWidth - right, height: box.height },
  ];
}

function typesText(element: EventTarget | null): boolean {
  return (
    element instanceof HTMLElement &&
    (element.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName))
  );
}

export function TourSpotlight({
  stops,
  onEnter,
  onSkip,
  onFinish,
  targetWaitMs = 2000,
  pollMs = 200,
  docked = false,
}: TourSpotlightProps) {
  const [index, setIndex] = useState(0);
  const [direction, setDirection] = useState<Direction>(1);
  const [found, setFound] = useState<FoundTarget | null>(null);
  const [popoverSize, setPopoverSize] = useState<Size>({ width: 0, height: 0 });
  const popover = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const bodyId = useId();
  const stop = stops[index];
  const target = found !== null && found.stopId === stop?.id ? found.element : null;
  const searching = stop?.target != null && target === null;
  const shownStopId = stop === undefined || searching ? null : stop.id;
  const last = index === stops.length - 1;
  const box = useLatestTargetBox(target, pollMs);
  const move = useCallback(
    (step: Direction) => {
      const next = index + step;
      if (next >= stops.length) {
        onFinish();
        return;
      }
      if (next < 0) return;
      setDirection(step);
      setIndex(next);
    },
    [index, stops.length, onFinish],
  );
  const enter = useEffectEvent(onEnter);
  const skipMissing = useEffectEvent(() => {
    const next = index + direction;
    if (next < 0) move(1);
    else move(direction);
  });
  const advance = useEffectEvent(() => {
    move(1);
  });
  useEffect(() => {
    if (stop === undefined) return;
    enter(stop);
    const name = stop.target;
    if (name === null) return;
    const giveUpAt = Date.now() + targetWaitMs;
    const look = () => {
      const element = visibleTarget(name);
      if (element !== null) {
        setFound({ stopId: stop.id, element });
        window.clearInterval(timer);
      } else if (Date.now() >= giveUpAt) {
        window.clearInterval(timer);
        skipMissing();
      }
    };
    const timer = window.setInterval(look, pollMs);
    const firstLook = window.setTimeout(look, 0);
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(firstLook);
    };
  }, [stop, targetWaitMs, pollMs]);
  useEffect(() => {
    if (target === null) return;
    target.setAttribute('data-tour-current', '');
    return () => {
      target.removeAttribute('data-tour-current');
    };
  }, [target]);
  useEffect(() => {
    if (stop?.watchForProgress === undefined || target === null) return;
    const progressed = stop.watchForProgress();
    const timer = window.setInterval(() => {
      if (progressed()) {
        window.clearInterval(timer);
        advance();
      }
    }, pollMs);
    return () => {
      window.clearInterval(timer);
    };
  }, [stop, target, pollMs]);
  const measurePopover = useCallback((element: HTMLDivElement | null) => {
    popover.current = element;
    if (element === null) return;
    const measure = () => {
      const size = { width: element.offsetWidth, height: element.offsetHeight };
      setPopoverSize((current) =>
        current.width === size.width && current.height === size.height ? current : size,
      );
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, []);
  useEffect(() => {
    if (shownStopId === null) return;
    focusablesOf(popover.current)
      .find((button) => button.dataset['primary'] === 'true')
      ?.focus();
  }, [shownStopId]);
  const keepFocus = useEffectEvent((event: FocusEvent) => {
    const next = event.target;
    if (!(next instanceof Node) || popover.current?.contains(next) === true) return;
    if (stop?.watchForProgress !== undefined && target?.contains(next) === true) return;
    const buttons = focusablesOf(popover.current);
    (buttons.find((button) => button.dataset['primary'] === 'true') ?? buttons[0])?.focus();
  });
  const followKeys = useEffectEvent((event: globalThis.KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onSkip();
      return;
    }
    if (stop?.closing !== undefined || typesText(event.target)) return;
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      event.stopPropagation();
      move(event.key === 'ArrowRight' ? 1 : -1);
    }
  });
  useEffect(() => {
    const onFocus = (event: FocusEvent) => {
      keepFocus(event);
    };
    const onKey = (event: globalThis.KeyboardEvent) => {
      followKeys(event);
    };
    document.addEventListener('focusin', onFocus);
    window.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('focusin', onFocus);
      window.removeEventListener('keydown', onKey, true);
    };
  }, []);
  if (stop === undefined) return null;
  const trapTab = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Tab') return;
    const buttons = focusablesOf(popover.current);
    const first = buttons[0];
    const lastButton = buttons.at(-1);
    if (first === undefined || lastButton === undefined) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      lastButton.focus();
    } else if (!event.shiftKey && document.activeElement === lastButton) {
      event.preventDefault();
      first.focus();
    }
  };
  const cutout = stop.target === null ? null : box;
  const besideElement = stop.beside == null ? null : visibleTarget(stop.beside);
  const placement: PopoverPlacement = popoverPlacement(
    cutout,
    popoverSize,
    viewportSize(),
    docked,
    besideElement === null ? null : boxOf(besideElement),
  );
  const interactive = stop.watchForProgress !== undefined && cutout !== null && target !== null;
  return createPortal(
    <div className="tour" data-searching={searching ? 'true' : undefined}>
      {cutout === null ? (
        <div key="dim" className="tour-dim" />
      ) : (
        <div key="cutout" className="tour-cutout" style={boxStyle(cutout)} />
      )}
      {interactive ? (
        blockersAround(cutout).map((blocker) => (
          <div
            key={`${String(blocker.top)}-${String(blocker.left)}`}
            className="tour-blocker"
            style={boxStyle(blocker)}
          />
        ))
      ) : (
        <div className="tour-blocker tour-blocker-whole" />
      )}
      <div
        ref={measurePopover}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        className={`tour-popover tour-popover-${placement.side}`}
        style={{ top: placement.top, left: placement.left }}
        onKeyDown={trapTab}
      >
        <p className="tour-counter">{`${String(index + 1)} of ${String(stops.length)}`}</p>
        <h2 className="tour-title" id={titleId}>
          {stop.title}
        </h2>
        <p className="tour-body" id={bodyId}>
          {stop.body}
        </p>
        {stop.closing ?? (
          <div className="tour-actions">
            <button type="button" className="tour-skip" onClick={onSkip}>
              Skip tour
            </button>
            <span className="tour-actions-gap" />
            {index > 0 && (
              <button
                type="button"
                onClick={() => {
                  move(-1);
                }}
              >
                Back
              </button>
            )}
            {stop.action !== undefined && (
              <button type="button" onClick={stop.action.run}>
                {stop.action.label}
              </button>
            )}
            <button
              type="button"
              className="button-primary"
              data-primary="true"
              onClick={() => {
                move(1);
              }}
            >
              {last ? 'Finish' : 'Next'}
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
