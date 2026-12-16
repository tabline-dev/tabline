import { type CSSProperties, type KeyboardEvent, type PointerEvent, useState } from 'react';

export interface SplitterProps {
  readonly orientation: 'vertical' | 'horizontal';
  readonly label: string;
  readonly style?: CSSProperties;
  readonly sizes?: 'before' | 'after';
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly toValue: (pointer: { x: number; y: number }) => number;
  readonly onChange: (value: number) => void;
  readonly onCommit: (value: number) => void;
  readonly onReset: () => void;
}

const decreasingKeys: Readonly<Record<SplitterProps['orientation'], string>> = {
  vertical: 'ArrowLeft',
  horizontal: 'ArrowUp',
};

const increasingKeys: Readonly<Record<SplitterProps['orientation'], string>> = {
  vertical: 'ArrowRight',
  horizontal: 'ArrowDown',
};

export function Splitter({
  orientation,
  label,
  style,
  sizes = 'before',
  value,
  min,
  max,
  step,
  toValue,
  onChange,
  onCommit,
  onReset,
}: SplitterProps) {
  const [dragging, setDragging] = useState(false);
  const clamp = (next: number) => Math.min(max, Math.max(min, next));
  const forward = sizes === 'before' ? step : -step;
  const keyTargets: Readonly<Record<string, number>> = {
    [decreasingKeys[orientation]]: value - forward,
    [increasingKeys[orientation]]: value + forward,
    Home: min,
    End: max,
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: an hr cannot be focused and dragged
    <div
      role="separator"
      tabIndex={0}
      aria-orientation={orientation}
      aria-label={label}
      style={style}
      aria-valuenow={Math.round(value)}
      aria-valuemin={min}
      aria-valuemax={max}
      className={`splitter splitter-${orientation}${dragging ? ' splitter-dragging' : ''}`}
      onPointerDown={(event: PointerEvent<HTMLDivElement>) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        setDragging(true);
      }}
      onPointerMove={(event: PointerEvent<HTMLDivElement>) => {
        if (!dragging) return;
        onChange(clamp(toValue({ x: event.clientX, y: event.clientY })));
      }}
      onPointerUp={(event: PointerEvent<HTMLDivElement>) => {
        if (!dragging) return;
        event.currentTarget.releasePointerCapture(event.pointerId);
        setDragging(false);
        onCommit(clamp(toValue({ x: event.clientX, y: event.clientY })));
      }}
      onPointerCancel={() => {
        setDragging(false);
      }}
      onLostPointerCapture={() => {
        setDragging(false);
      }}
      onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
        const target = keyTargets[event.key];
        if (target === undefined) return;
        event.preventDefault();
        onChange(clamp(target));
        onCommit(clamp(target));
      }}
      onDoubleClick={onReset}
    />
  );
}
