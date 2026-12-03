import { type TextareaHTMLAttributes, useLayoutEffect, useRef } from 'react';

export interface AutoGrowTextAreaProps
  extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'rows' | 'value'> {
  readonly value: string;
  readonly onEnter: () => void;
}

export function AutoGrowTextArea({
  value,
  onEnter,
  onKeyDown,
  className = '',
  ...fieldProps
}: AutoGrowTextAreaProps) {
  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const element = field.current;
    if (element === null) return;
    element.style.height = 'auto';
    const borders = element.offsetHeight - element.clientHeight;
    element.style.height = `${String(element.scrollHeight + borders)}px`;
  });
  return (
    <textarea
      {...fieldProps}
      ref={field}
      rows={1}
      value={value}
      className={`auto-grow ${className}`}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
          event.preventDefault();
          onEnter();
        }
        onKeyDown?.(event);
      }}
    />
  );
}
