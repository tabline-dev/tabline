import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PaneFrame } from '../src/components/PaneFrame.tsx';
import { PlanListMenu } from '../src/components/PlanListMenu.tsx';

function renderFrame(tools: ReactNode) {
  const onDragStart = vi.fn();
  render(
    <PaneFrame
      name="card"
      title="Plan"
      style={{}}
      atLeftEdge={false}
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
    <select key="select" aria-label="Status">
      <option>In progress</option>
      <option>Done</option>
    </select>,
    () => screen.getByRole('combobox', { name: 'Status' }),
  ],
  [
    'an option of a select',
    <select key="select" aria-label="Status" size={2}>
      <option>In progress</option>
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

  it('opens the plan list menu on a press and click of its button without starting a pane drag', () => {
    const onDragStart = renderFrame(
      <PlanListMenu
        lists={[{ id: 1, cardId: 1, name: 'Main', position: 1, working: true }]}
        items={[]}
        shownListId={1}
        onShow={vi.fn()}
        onAdd={vi.fn(() => Promise.resolve())}
        onRename={vi.fn()}
        onMakeWorking={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    const button = screen.getByRole('button', { name: 'Plan list: Main' });
    const delivered = fireEvent.pointerDown(button, { button: 0, pointerId: 1 });
    fireEvent.pointerUp(button, { button: 0, pointerId: 1 });
    fireEvent.click(button);
    expect(delivered).toBe(true);
    expect(onDragStart).not.toHaveBeenCalled();
    expect(screen.getByRole('menu', { name: 'Plan lists' })).toBeDefined();
  });

  it('starts no pane drag from a press between the rows of the open plan list menu', () => {
    const onDragStart = renderFrame(
      <PlanListMenu
        lists={[
          { id: 1, cardId: 1, name: 'Main', position: 1, working: true },
          { id: 2, cardId: 1, name: 'Bugs', position: 2, working: false },
        ]}
        items={[]}
        shownListId={1}
        onShow={vi.fn()}
        onAdd={vi.fn(() => Promise.resolve())}
        onRename={vi.fn()}
        onMakeWorking={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Plan list: Main' }));
    const row = screen.getByRole('group', { name: 'Bugs' });
    fireEvent.pointerDown(row, { button: 0, pointerId: 1 });
    fireEvent.pointerMove(row, { pointerId: 1, clientX: 80, clientY: 80 });
    expect(onDragStart).not.toHaveBeenCalled();
  });

  it('starts a pane drag from the bare title bar', () => {
    const onDragStart = renderFrame(null);
    fireEvent.pointerDown(screen.getByText('Plan'), { button: 0, pointerId: 1 });
    expect(onDragStart).toHaveBeenCalledOnce();
  });
});
