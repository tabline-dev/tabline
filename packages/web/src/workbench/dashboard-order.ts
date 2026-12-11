import { createStoredSetting } from './stored-setting.ts';

export const defaultDashboardOrder = ['needs-you', 'up-next', 'usage', 'done'] as const;

export type DashboardWidgetId = (typeof defaultDashboardOrder)[number];

export const dashboardWidgetTitles: Readonly<Record<DashboardWidgetId, string>> = {
  'needs-you': 'Needs you',
  'up-next': 'Up next',
  usage: 'Usage',
  done: 'Done',
};

const fullWidthWidgets: ReadonlySet<DashboardWidgetId> = new Set(['needs-you']);

export type DashboardSegment =
  | { readonly kind: 'full'; readonly widget: DashboardWidgetId }
  | {
      readonly kind: 'run';
      readonly main: DashboardWidgetId;
      readonly side: readonly DashboardWidgetId[];
    };

export interface WidgetBox {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

export interface PlacedWidget {
  readonly id: DashboardWidgetId;
  readonly box: WidgetBox;
}

export interface ScreenPoint {
  readonly x: number;
  readonly y: number;
}

function isWidgetId(value: unknown): value is DashboardWidgetId {
  return defaultDashboardOrder.some((id) => id === value);
}

function storedIdsOf(raw: string | null): unknown[] {
  if (raw === null) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function withMissingWidgets(known: readonly DashboardWidgetId[]): DashboardWidgetId[] {
  const order = [...known];
  defaultDashboardOrder.forEach((id, defaultIndex) => {
    if (order.includes(id)) return;
    const precedingIds = defaultDashboardOrder.slice(0, defaultIndex).toReversed();
    const anchor = precedingIds.find((preceding) => order.includes(preceding));
    order.splice(anchor === undefined ? 0 : order.indexOf(anchor) + 1, 0, id);
  });
  return order;
}

export function parseDashboardOrder(raw: string | null): readonly DashboardWidgetId[] {
  const known = [...new Set(storedIdsOf(raw).filter(isWidgetId))];
  return withMissingWidgets(known);
}

export function isDefaultDashboardOrder(order: readonly DashboardWidgetId[]): boolean {
  return order.every((id, index) => defaultDashboardOrder[index] === id);
}

export function movedWithin<T>(list: readonly T[], item: T, toIndex: number): readonly T[] {
  const rest = list.filter((entry) => entry !== item);
  const index = Math.min(Math.max(toIndex, 0), rest.length);
  return [...rest.slice(0, index), item, ...rest.slice(index)];
}

export function withVisibleOrder(
  order: readonly DashboardWidgetId[],
  visible: readonly DashboardWidgetId[],
): readonly DashboardWidgetId[] {
  const shown = new Set(visible);
  let nextVisible = 0;
  return order.map((id) => {
    if (!shown.has(id)) return id;
    const placed = visible[nextVisible] ?? id;
    nextVisible += 1;
    return placed;
  });
}

export function dashboardSegmentsOf(
  order: readonly DashboardWidgetId[],
): readonly DashboardSegment[] {
  const segments: DashboardSegment[] = [];
  for (const widget of order) {
    const last = segments.at(-1);
    if (fullWidthWidgets.has(widget)) segments.push({ kind: 'full', widget });
    else if (last?.kind === 'run')
      segments[segments.length - 1] = { ...last, side: [...last.side, widget] };
    else segments.push({ kind: 'run', main: widget, side: [] });
  }
  return segments;
}

function contains(box: WidgetBox, point: ScreenPoint): boolean {
  return point.x >= box.left && point.x <= box.right && point.y >= box.top && point.y <= box.bottom;
}

export function orderAfterHovering(
  order: readonly DashboardWidgetId[],
  dragged: DashboardWidgetId,
  placed: readonly PlacedWidget[],
  point: ScreenPoint,
): readonly DashboardWidgetId[] {
  const target = placed.find((widget) => widget.id !== dragged && contains(widget.box, point));
  if (target === undefined) return order;
  const rest = order.filter((id) => id !== dragged);
  const upperHalf = point.y < (target.box.top + target.box.bottom) / 2;
  const index = rest.indexOf(target.id) + (upperHalf ? 0 : 1);
  const moved = movedWithin(order, dragged, index);
  return moved.every((id, position) => order[position] === id) ? order : moved;
}

export const dashboardOrderSetting = createStoredSetting(
  'tracker.dashboardOrder',
  parseDashboardOrder,
  (order) => JSON.stringify(order),
);
