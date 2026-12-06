import {
  type Ref,
  type TextareaHTMLAttributes,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
} from 'react';

export interface AutoGrowTextAreaProps
  extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'rows' | 'value'> {
  readonly value: string;
  readonly onEnter?: () => void;
  readonly ref?: Ref<HTMLTextAreaElement>;
}

function fitHeight(element: HTMLTextAreaElement): void {
  const { scrollTop } = element;
  element.style.height = 'auto';
  const borders = element.offsetHeight - element.clientHeight;
  element.style.height = `${String(element.scrollHeight + borders)}px`;
  element.scrollTop = scrollTop;
}

function assignRef<T>(ref: Ref<T> | undefined, value: T | null): void {
  if (typeof ref === 'function') ref(value);
  else if (ref !== null && ref !== undefined) ref.current = value;
}

export function AutoGrowTextArea({
  value,
  onEnter,
  onKeyDown,
  className = '',
  ref,
  ...fieldProps
}: AutoGrowTextAreaProps) {
  const field = useRef<HTMLTextAreaElement | null>(null);
  const keepField = useCallback(
    (element: HTMLTextAreaElement | null) => {
      field.current = element;
      assignRef(ref, element);
    },
    [ref],
  );
  useLayoutEffect(() => {
    if (field.current !== null) fitHeight(field.current);
  });
  useEffect(() => {
    const element = field.current;
    if (element === null || typeof ResizeObserver === 'undefined') return;
    let width = element.clientWidth;
    const observer = new ResizeObserver(() => {
      if (element.clientWidth === width && width !== 0) return;
      width = element.clientWidth;
      fitHeight(element);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, []);
  return (
    <textarea
      {...fieldProps}
      ref={keepField}
      rows={1}
      value={value}
      className={`auto-grow ${className}`}
      onKeyDown={(event) => {
        if (
          onEnter !== undefined &&
          event.key === 'Enter' &&
          !event.shiftKey &&
          !event.nativeEvent.isComposing
        ) {
          event.preventDefault();
          onEnter();
        }
        onKeyDown?.(event);
      }}
    />
  );
}
