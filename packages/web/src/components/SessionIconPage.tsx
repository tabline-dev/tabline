import { forwardRef, type PointerEvent, useRef } from 'react';
import { SessionIconPicker } from './SessionIconPicker.tsx';

const swipeDistance = 60;

export interface SessionIconPageProps {
  readonly shown: boolean;
  readonly icon: string | null;
  readonly onBack: () => void;
  readonly onChange: (icon: string | null) => void;
}

export const SessionIconPage = forwardRef<HTMLDivElement, SessionIconPageProps>(
  function SessionIconPage({ shown, icon, onBack, onChange }, ref) {
    const swipeStart = useRef<{ readonly x: number; readonly y: number } | null>(null);
    const endSwipe = (event: PointerEvent<HTMLDivElement>) => {
      const start = swipeStart.current;
      swipeStart.current = null;
      if (start === null) return;
      const across = event.clientX - start.x;
      const down = event.clientY - start.y;
      if (across > swipeDistance && across > Math.abs(down) * 2) onBack();
    };
    return (
      <div
        ref={ref}
        className="session-icon-page"
        inert={!shown}
        aria-hidden={!shown}
        onPointerDown={(event) => {
          swipeStart.current =
            event.pointerType === 'touch' ? { x: event.clientX, y: event.clientY } : null;
        }}
        onPointerUp={endSwipe}
        onPointerCancel={() => {
          swipeStart.current = null;
        }}
      >
        <div className="session-icon-header">
          <button type="button" className="session-icon-back" onClick={onBack}>
            Back
          </button>
          <p className="session-settings-heading">Choose an icon</p>
        </div>
        <SessionIconPicker icon={icon} onChange={onChange} />
      </div>
    );
  },
);
