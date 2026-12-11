import { within } from '@testing-library/react';
import { expect } from 'vitest';

export function expectSidePanelLook(panel: HTMLElement, title: string) {
  expect(panel.classList.contains('side-panel')).toBe(true);
  const header = panel.firstElementChild;
  expect(header?.classList.contains('side-panel-header')).toBe(true);
  const heading = header?.querySelector('.side-panel-title');
  expect(heading?.textContent).toBe(title);
  const items = within(panel).getAllByRole('treeitem');
  expect(items.length).toBeGreaterThan(0);
  for (const item of items) {
    expect(item.classList.contains('side-panel-item')).toBe(true);
    expect(item.classList.contains('side-panel-item-selected')).toBe(
      item.getAttribute('aria-selected') === 'true',
    );
  }
  for (const field of within(panel).queryAllByRole('searchbox')) {
    expect(field.classList.contains('side-panel-filter-input')).toBe(true);
    expect(
      field.closest('.side-panel-filter')?.querySelector('svg.side-panel-filter-icon'),
    ).not.toBeNull();
  }
}
