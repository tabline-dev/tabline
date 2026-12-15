import { useEffect, useRef, useState } from 'react';
import {
  distanceBetween,
  type ImageView,
  largestImageScale,
  middleOf,
  movedBy,
  type Point,
  toggledAt,
  wheelFactorOf,
  wholeImage,
  zoomedAt,
  zoomStep,
} from '../workbench/image-zoom.ts';

const centre: Point = { x: 0, y: 0 };

function fromCentreOf(frame: HTMLElement, point: Point): Point {
  const box = frame.getBoundingClientRect();
  return { x: point.x - box.left - box.width / 2, y: point.y - box.top - box.height / 2 };
}

function listenForGestures(
  frame: HTMLElement,
  change: (next: (view: ImageView) => ImageView) => void,
): () => void {
  const pointers = new Map<number, Point>();
  const sizeOf = () => frame.getBoundingClientRect();
  const wheel = (event: WheelEvent) => {
    event.preventDefault();
    const at = fromCentreOf(frame, { x: event.clientX, y: event.clientY });
    const factor = wheelFactorOf(event);
    change((view) => zoomedAt(view, factor, at, sizeOf()));
  };
  const press = (event: PointerEvent) => {
    if (event.button !== 0) return;
    event.preventDefault();
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    frame.setPointerCapture(event.pointerId);
  };
  const move = (event: PointerEvent) => {
    const before = pointers.get(event.pointerId);
    if (before === undefined) return;
    const now = { x: event.clientX, y: event.clientY };
    pointers.set(event.pointerId, now);
    const other = [...pointers].find(([id]) => id !== event.pointerId)?.[1];
    if (other === undefined) {
      const by = { x: now.x - before.x, y: now.y - before.y };
      change((view) => movedBy(view, by, sizeOf()));
      return;
    }
    const earlierMiddle = middleOf(before, other);
    const middle = middleOf(now, other);
    const factor = distanceBetween(now, other) / Math.max(1, distanceBetween(before, other));
    const by = { x: middle.x - earlierMiddle.x, y: middle.y - earlierMiddle.y };
    change((view) =>
      movedBy(zoomedAt(view, factor, fromCentreOf(frame, earlierMiddle), sizeOf()), by, sizeOf()),
    );
  };
  const release = (event: PointerEvent) => {
    pointers.delete(event.pointerId);
  };
  const toggle = (event: MouseEvent) => {
    const at = fromCentreOf(frame, { x: event.clientX, y: event.clientY });
    change((view) => toggledAt(view, at, sizeOf()));
  };
  frame.addEventListener('wheel', wheel, { passive: false });
  frame.addEventListener('pointerdown', press);
  frame.addEventListener('pointermove', move);
  frame.addEventListener('pointerup', release);
  frame.addEventListener('pointercancel', release);
  frame.addEventListener('dblclick', toggle);
  return () => {
    frame.removeEventListener('wheel', wheel);
    frame.removeEventListener('pointerdown', press);
    frame.removeEventListener('pointermove', move);
    frame.removeEventListener('pointerup', release);
    frame.removeEventListener('pointercancel', release);
    frame.removeEventListener('dblclick', toggle);
  };
}

export function ZoomableImage({ url, name }: { readonly url: string; readonly name: string }) {
  const [view, setView] = useState(wholeImage);
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = frame.current;
    return element === null ? undefined : listenForGestures(element, setView);
  }, []);
  const zoomBy = (factor: number) => {
    const size = frame.current?.getBoundingClientRect() ?? { width: 0, height: 0 };
    setView((current) => zoomedAt(current, factor, centre, size));
  };
  return (
    <div className="image-zoom">
      <div ref={frame} className={`image-zoom-frame${view.scale > 1 ? ' image-zoom-moves' : ''}`}>
        <img
          className="file-preview-image"
          src={url}
          alt={name}
          draggable={false}
          style={{
            transform: `translate(${String(view.x)}px, ${String(view.y)}px) scale(${String(view.scale)})`,
          }}
        />
      </div>
      <fieldset className="image-zoom-tools">
        <legend className="visually-hidden">Zoom</legend>
        <button
          type="button"
          aria-label="Zoom out"
          disabled={view.scale <= 1}
          onClick={() => {
            zoomBy(1 / zoomStep);
          }}
        >
          −
        </button>
        <button
          type="button"
          aria-label="Show the whole image"
          title="Show the whole image"
          onClick={() => {
            setView(wholeImage);
          }}
        >
          {`${String(Math.round(view.scale * 100))}%`}
        </button>
        <button
          type="button"
          aria-label="Zoom in"
          disabled={view.scale >= largestImageScale}
          onClick={() => {
            zoomBy(zoomStep);
          }}
        >
          +
        </button>
      </fieldset>
    </div>
  );
}
