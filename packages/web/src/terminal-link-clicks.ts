import type { ScrollPoint } from './terminal-scroll.ts';

const dragThresholdPixels = 4;

export interface LinkClickHandlers {
  readonly appTracksMouse: () => boolean;
  readonly isLink: (point: ScrollPoint) => boolean;
  readonly follow: (point: ScrollPoint) => void;
}

function pointOf(event: MouseEvent): ScrollPoint {
  return { x: event.clientX, y: event.clientY };
}

function isPlainPress(event: MouseEvent): boolean {
  return event.button === 0 && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey;
}

export function keepLinkClicksFromApp(host: HTMLElement, handlers: LinkClickHandlers): () => void {
  let held: MouseEvent | null = null;
  let replaying = false;
  const listeners = { capture: true } as const;
  const letGo = () => {
    held = null;
    window.removeEventListener('mousemove', move, listeners);
    window.removeEventListener('mouseup', release, listeners);
  };
  const swallow = (event: MouseEvent) => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const press = (event: MouseEvent) => {
    if (replaying || !isPlainPress(event)) return;
    if (!handlers.appTracksMouse() || !handlers.isLink(pointOf(event))) return;
    swallow(event);
    held = event;
    window.addEventListener('mousemove', move, listeners);
    window.addEventListener('mouseup', release, listeners);
  };
  const move = (event: MouseEvent) => {
    if (held === null) return;
    const distance = Math.hypot(event.clientX - held.clientX, event.clientY - held.clientY);
    if (distance < dragThresholdPixels) {
      swallow(event);
      return;
    }
    const pressed = held;
    letGo();
    replaying = true;
    pressed.target?.dispatchEvent(new MouseEvent('mousedown', pressed));
    replaying = false;
  };
  const release = (event: MouseEvent) => {
    if (held === null || event.button !== 0) return;
    const point = pointOf(held);
    swallow(event);
    letGo();
    handlers.follow(point);
  };
  host.addEventListener('mousedown', press, listeners);
  return () => {
    letGo();
    host.removeEventListener('mousedown', press, listeners);
  };
}
