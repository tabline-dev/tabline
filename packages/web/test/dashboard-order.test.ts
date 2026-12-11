import { describe, expect, it } from 'vitest';
import {
  type DashboardWidgetId,
  dashboardSegmentsOf,
  defaultDashboardOrder,
  isDefaultDashboardOrder,
  movedWithin,
  orderAfterHovering,
  parseDashboardOrder,
  withVisibleOrder,
} from '../src/workbench/dashboard-order.ts';

const boxAt = (top: number) => ({ left: 0, right: 400, top, bottom: top + 90 });

describe('parseDashboardOrder', () => {
  it('starts from Needs you, Up next, Usage and Done', () => {
    expect(parseDashboardOrder(null)).toEqual(['needs-you', 'up-next', 'usage', 'done']);
    expect(defaultDashboardOrder).toEqual(['needs-you', 'up-next', 'usage', 'done']);
  });

  it('keeps a stored order of every widget', () => {
    expect(parseDashboardOrder('["done","usage","up-next","needs-you"]')).toEqual([
      'done',
      'usage',
      'up-next',
      'needs-you',
    ]);
  });

  it('falls back to the default order when the stored text is not a list', () => {
    expect(parseDashboardOrder('not json')).toEqual(defaultDashboardOrder);
    expect(parseDashboardOrder('{"done":1}')).toEqual(defaultDashboardOrder);
  });

  it('drops unknown and repeated ids', () => {
    expect(parseDashboardOrder('["done","bogus","done",7,"usage","up-next","needs-you"]')).toEqual([
      'done',
      'usage',
      'up-next',
      'needs-you',
    ]);
  });

  it('puts a widget missing from the stored order after the widget it follows by default', () => {
    expect(parseDashboardOrder('["done","usage"]')).toEqual([
      'needs-you',
      'up-next',
      'done',
      'usage',
    ]);
    expect(parseDashboardOrder('["usage","needs-you","done"]')).toEqual([
      'usage',
      'needs-you',
      'up-next',
      'done',
    ]);
  });
});

describe('isDefaultDashboardOrder', () => {
  it('tells the default order from a moved one', () => {
    expect(isDefaultDashboardOrder(defaultDashboardOrder)).toBe(true);
    expect(isDefaultDashboardOrder(['up-next', 'needs-you', 'usage', 'done'])).toBe(false);
  });
});

describe('movedWithin', () => {
  it('moves an item to a new index and shifts the others', () => {
    expect(movedWithin(['a', 'b', 'c', 'd'], 'a', 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(movedWithin(['a', 'b', 'c', 'd'], 'd', 0)).toEqual(['d', 'a', 'b', 'c']);
  });

  it('clamps the index to the ends of the list', () => {
    expect(movedWithin(['a', 'b', 'c'], 'b', -1)).toEqual(['b', 'a', 'c']);
    expect(movedWithin(['a', 'b', 'c'], 'b', 9)).toEqual(['a', 'c', 'b']);
  });
});

describe('withVisibleOrder', () => {
  it('reorders the shown widgets and keeps a hidden one in its slot', () => {
    const order: DashboardWidgetId[] = ['up-next', 'needs-you', 'usage', 'done'];
    expect(withVisibleOrder(order, ['done', 'up-next', 'usage'])).toEqual([
      'done',
      'needs-you',
      'up-next',
      'usage',
    ]);
  });
});

describe('dashboardSegmentsOf', () => {
  it('gives Needs you a full row and stacks the widgets after the first of a run beside it', () => {
    expect(dashboardSegmentsOf(defaultDashboardOrder)).toEqual([
      { kind: 'full', widget: 'needs-you' },
      { kind: 'run', main: 'up-next', side: ['usage', 'done'] },
    ]);
  });

  it('splits runs around Needs you', () => {
    expect(dashboardSegmentsOf(['done', 'needs-you', 'usage', 'up-next'])).toEqual([
      { kind: 'run', main: 'done', side: [] },
      { kind: 'full', widget: 'needs-you' },
      { kind: 'run', main: 'usage', side: ['up-next'] },
    ]);
  });
});

describe('orderAfterHovering', () => {
  const order: DashboardWidgetId[] = ['needs-you', 'up-next', 'usage', 'done'];
  const boxes = order.map((id, index) => ({ id, box: boxAt(index * 100) }));

  it('places the dragged widget before a widget whose upper half is under the pointer', () => {
    expect(orderAfterHovering(order, 'done', boxes, { x: 10, y: 110 })).toEqual([
      'needs-you',
      'done',
      'up-next',
      'usage',
    ]);
  });

  it('places the dragged widget after a widget whose lower half is under the pointer', () => {
    expect(orderAfterHovering(order, 'needs-you', boxes, { x: 10, y: 180 })).toEqual([
      'up-next',
      'needs-you',
      'usage',
      'done',
    ]);
  });

  it('keeps the order while the pointer is over the dragged widget or no widget', () => {
    expect(orderAfterHovering(order, 'usage', boxes, { x: 10, y: 210 })).toBe(order);
    expect(orderAfterHovering(order, 'usage', boxes, { x: 900, y: 10 })).toBe(order);
  });
});
