import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Splitter, type SplitterProps } from '../src/components/Splitter.tsx';

function renderSplitter(overrides: Partial<SplitterProps> = {}) {
  const props: SplitterProps = {
    orientation: 'vertical',
    label: 'Resize panes',
    value: 40,
    min: 20,
    max: 80,
    step: 5,
    toValue: (pointer) => pointer.x / 10,
    onChange: vi.fn(),
    onReset: vi.fn(),
    onCommit: vi.fn(),
    ...overrides,
  };
  render(<Splitter {...props} />);
  return { props, separator: screen.getByRole('separator', { name: 'Resize panes' }) };
}

describe('Splitter', () => {
  beforeEach(() => {
    Object.defineProperty(HTMLElement.prototype, 'setPointerCapture', {
      configurable: true,
      value: vi.fn(),
    });
    Object.defineProperty(HTMLElement.prototype, 'releasePointerCapture', {
      configurable: true,
      value: vi.fn(),
    });
  });

  it('exposes its orientation, value and range', () => {
    const { separator } = renderSplitter({ orientation: 'horizontal' });
    expect(separator.getAttribute('aria-orientation')).toBe('horizontal');
    expect(separator.getAttribute('aria-valuenow')).toBe('40');
    expect(separator.getAttribute('aria-valuemin')).toBe('20');
    expect(separator.getAttribute('aria-valuemax')).toBe('80');
    expect(separator.tabIndex).toBe(0);
  });

  it('follows the pointer while dragged and stops after release', () => {
    const { props, separator } = renderSplitter();
    fireEvent.pointerDown(separator, { button: 0, pointerId: 1, clientX: 400, clientY: 0 });
    fireEvent.pointerMove(separator, { pointerId: 1, clientX: 550, clientY: 0 });
    fireEvent.pointerUp(separator, { pointerId: 1, clientX: 550, clientY: 0 });
    fireEvent.pointerMove(separator, { pointerId: 1, clientX: 700, clientY: 0 });
    expect(props.onChange).toHaveBeenCalledTimes(1);
    expect(props.onChange).toHaveBeenCalledWith(55);
  });

  it('stops following the pointer once it loses the pointer capture', () => {
    const { props, separator } = renderSplitter();
    fireEvent.pointerDown(separator, { button: 0, pointerId: 1, clientX: 400, clientY: 0 });
    fireEvent.lostPointerCapture(separator, { pointerId: 1 });
    fireEvent.pointerMove(separator, { pointerId: 1, clientX: 550, clientY: 0 });
    expect(props.onChange).not.toHaveBeenCalled();
  });

  it('ignores pointer moves without a press', () => {
    const { props, separator } = renderSplitter();
    fireEvent.pointerMove(separator, { pointerId: 1, clientX: 550, clientY: 0 });
    expect(props.onChange).not.toHaveBeenCalled();
  });

  it('keeps a dragged value inside the range', () => {
    const { props, separator } = renderSplitter();
    fireEvent.pointerDown(separator, { button: 0, pointerId: 1, clientX: 400, clientY: 0 });
    fireEvent.pointerMove(separator, { pointerId: 1, clientX: 990, clientY: 0 });
    expect(props.onChange).toHaveBeenCalledWith(80);
  });

  it('steps with the arrow keys of its orientation', () => {
    const { props, separator } = renderSplitter();
    fireEvent.keyDown(separator, { key: 'ArrowRight' });
    fireEvent.keyDown(separator, { key: 'ArrowLeft' });
    expect(props.onChange).toHaveBeenNthCalledWith(1, 45);
    expect(props.onChange).toHaveBeenNthCalledWith(2, 35);
  });

  it('steps with the up and down keys when horizontal', () => {
    const { props, separator } = renderSplitter({ orientation: 'horizontal' });
    fireEvent.keyDown(separator, { key: 'ArrowDown' });
    fireEvent.keyDown(separator, { key: 'ArrowUp' });
    expect(props.onChange).toHaveBeenNthCalledWith(1, 45);
    expect(props.onChange).toHaveBeenNthCalledWith(2, 35);
  });

  it('does not step past the range', () => {
    const { props, separator } = renderSplitter({ value: 80 });
    fireEvent.keyDown(separator, { key: 'ArrowRight' });
    expect(props.onChange).toHaveBeenCalledWith(80);
  });

  it('jumps to either end with Home and End', () => {
    const { props, separator } = renderSplitter();
    fireEvent.keyDown(separator, { key: 'Home' });
    fireEvent.keyDown(separator, { key: 'End' });
    expect(props.onChange).toHaveBeenNthCalledWith(1, 20);
    expect(props.onChange).toHaveBeenNthCalledWith(2, 80);
  });

  it('resets on double click', () => {
    const { props, separator } = renderSplitter();
    fireEvent.doubleClick(separator);
    expect(props.onReset).toHaveBeenCalledTimes(1);
  });

  it('commits the value where a drag ends, not while it moves', () => {
    const { props, separator } = renderSplitter();
    fireEvent.pointerDown(separator, { button: 0, pointerId: 1, clientX: 400, clientY: 0 });
    fireEvent.pointerMove(separator, { pointerId: 1, clientX: 500, clientY: 0 });
    fireEvent.pointerMove(separator, { pointerId: 1, clientX: 600, clientY: 0 });
    expect(props.onCommit).not.toHaveBeenCalled();
    fireEvent.pointerUp(separator, { pointerId: 1, clientX: 620, clientY: 0 });
    expect(props.onCommit).toHaveBeenCalledOnce();
    expect(props.onCommit).toHaveBeenCalledWith(62);
  });

  it('commits each key step', () => {
    const { props, separator } = renderSplitter();
    fireEvent.keyDown(separator, { key: 'ArrowRight' });
    expect(props.onCommit).toHaveBeenCalledWith(45);
  });

  it('commits nothing when released without a drag', () => {
    const { props, separator } = renderSplitter();
    fireEvent.pointerUp(separator, { pointerId: 1, clientX: 620, clientY: 0 });
    expect(props.onCommit).not.toHaveBeenCalled();
  });
});
