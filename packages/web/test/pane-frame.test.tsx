import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PaneFrame } from '../src/components/PaneFrame.tsx';

function renderFrame(tools: ReactNode) {
  const onDragStart = vi.fn();
  render(
    <PaneFrame
      name="card"
      title="Plan"
      style={{}}
      hidden={false}
      maximized={false}
      dragging={false}
      dropSide={null}
      movable
      tools={tools}
      onMove={vi.fn()}
      onToggleMaximize={vi.fn()}
      onDragStart={onDragStart}
      onDragMove={vi.fn()}
      onDrop={vi.fn()}
      onDragCancel={vi.fn()}
    >
      <p>body</p>
    </PaneFrame>,
  );
  return onDragStart;
}

const headerControls: readonly (readonly [string, ReactNode, () => HTMLElement])[] = [
  [
    'a status select',
    <select key="select" aria-label="Show steps">
      <option>All steps</option>
      <option>Done</option>
    </select>,
    () => screen.getByRole('combobox', { name: 'Show steps' }),
  ],
  [
    'an option of a select',
    <select key="select" aria-label="Show steps" size={2}>
      <option>All steps</option>
      <option>Done</option>
    </select>,
    () => screen.getByRole('option', { name: 'Done' }),
  ],
  [
    'a button',
    <button key="button" type="button">
      Tool
    </button>,
    () => screen.getByRole('button', { name: 'Tool' }),
  ],
  [
    'an icon inside a button',
    <button key="button" type="button" aria-label="Tool">
      <svg data-testid="tool-icon" />
    </button>,
    () => screen.getByTestId('tool-icon'),
  ],
  [
    'a text field',
    <input key="input" aria-label="Find" />,
    () => screen.getByRole('textbox', { name: 'Find' }),
  ],
  [
    'a text area',
    <textarea key="textarea" aria-label="Note" />,
    () => screen.getByRole('textbox', { name: 'Note' }),
  ],
  [
    'a link',
    <a key="link" href="#plan">
      Plan link
    </a>,
    () => screen.getByRole('link', { name: 'Plan link' }),
  ],
  [
    'a label around a control',
    <label key="label">
      <span>Wrapped</span>
      <input type="checkbox" />
    </label>,
    () => screen.getByText('Wrapped'),
  ],
  [
    'a widget with a role of its own',
    <span key="switch" role="switch" aria-checked="false" tabIndex={0}>
      Toggle
    </span>,
    () => screen.getByRole('switch', { name: 'Toggle' }),
  ],
];

describe('PaneFrame', () => {
  beforeEach(() => {
    Object.defineProperty(HTMLElement.prototype, 'setPointerCapture', {
      configurable: true,
      value: vi.fn(),
    });
  });

  it.each(headerControls)(
    'leaves pointer presses on %s in the title bar to the control instead of starting a pane drag',
    (_name, tool, controlOf) => {
      const onDragStart = renderFrame(tool);
      const delivered = fireEvent.pointerDown(controlOf(), { button: 0, pointerId: 1 });
      expect(onDragStart).not.toHaveBeenCalled();
      expect(delivered).toBe(true);
    },
  );

  it('starts a pane drag from the bare title bar', () => {
    const onDragStart = renderFrame(null);
    fireEvent.pointerDown(screen.getByText('Plan'), { button: 0, pointerId: 1 });
    expect(onDragStart).toHaveBeenCalledOnce();
  });
});
