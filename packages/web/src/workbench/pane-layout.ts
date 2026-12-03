export type PaneName = 'card' | 'terminal';
export type DropSide = 'left' | 'right' | 'top' | 'bottom';

export interface PaneLayout {
  readonly direction: 'row' | 'column';
  readonly first: PaneName;
  readonly firstPercent: number;
  readonly maximized: PaneName | null;
}

const minPercent = 20;
const maxPercent = 80;
const defaultCardPercent = 40;

export const defaultPaneLayout: PaneLayout = {
  direction: 'row',
  first: 'card',
  firstPercent: defaultCardPercent,
  maximized: null,
};

function clampPercent(percent: number): number {
  return Math.min(maxPercent, Math.max(minPercent, percent));
}

function isPaneName(value: unknown): value is PaneName {
  return value === 'card' || value === 'terminal';
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function parseStoredPaneLayout(raw: string | null): PaneLayout {
  const parsed = raw === null ? null : parseJson(raw);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return defaultPaneLayout;
  }
  const { direction, first, firstPercent, maximized } = parsed as Record<string, unknown>;
  return {
    direction:
      direction === 'row' || direction === 'column' ? direction : defaultPaneLayout.direction,
    first: isPaneName(first) ? first : defaultPaneLayout.first,
    firstPercent:
      typeof firstPercent === 'number' && Number.isFinite(firstPercent)
        ? clampPercent(firstPercent)
        : defaultPaneLayout.firstPercent,
    maximized: isPaneName(maximized) ? maximized : null,
  };
}

function cardPercentOf(layout: PaneLayout): number {
  return layout.first === 'card' ? layout.firstPercent : 100 - layout.firstPercent;
}

function otherPane(pane: PaneName): PaneName {
  return pane === 'card' ? 'terminal' : 'card';
}

export function layoutAfterDrop(layout: PaneLayout, dragged: PaneName, side: DropSide): PaneLayout {
  const first = side === 'left' || side === 'top' ? dragged : otherPane(dragged);
  const cardPercent = cardPercentOf(layout);
  return {
    direction: side === 'left' || side === 'right' ? 'row' : 'column',
    first,
    firstPercent: first === 'card' ? cardPercent : 100 - cardPercent,
    maximized: null,
  };
}

export function dropSideOf(
  rect: { left: number; top: number; width: number; height: number },
  point: { x: number; y: number },
): DropSide {
  const across = (point.x - rect.left) / rect.width;
  const down = (point.y - rect.top) / rect.height;
  const distances: readonly (readonly [DropSide, number])[] = [
    ['left', across],
    ['right', 1 - across],
    ['top', down],
    ['bottom', 1 - down],
  ];
  let nearest: readonly [DropSide, number] = ['left', across];
  for (const candidate of distances) {
    if (candidate[1] < nearest[1]) nearest = candidate;
  }
  return nearest[0];
}

export function resizedLayout(layout: PaneLayout, firstPercent: number): PaneLayout {
  return { ...layout, firstPercent: clampPercent(firstPercent) };
}

export function cardPercentReset(layout: PaneLayout): PaneLayout {
  return {
    ...layout,
    firstPercent: layout.first === 'card' ? defaultCardPercent : 100 - defaultCardPercent,
  };
}

export function isInside(
  rect: { left: number; top: number; width: number; height: number },
  point: { x: number; y: number },
): boolean {
  return (
    point.x >= rect.left &&
    point.x <= rect.left + rect.width &&
    point.y >= rect.top &&
    point.y <= rect.top + rect.height
  );
}

export function phonePaneLayout(layout: PaneLayout, shown: PaneName): PaneLayout {
  return { ...layout, direction: 'column', maximized: shown };
}

export type PaneChooser = 'user' | 'entry';

export type PhonePanes = readonly (readonly [number, PaneName, PaneChooser])[];

const rememberedPhonePanes = 100;

function isPaneChooser(value: unknown): value is PaneChooser {
  return value === 'user' || value === 'entry';
}

function isPhonePaneEntry(entry: unknown): entry is readonly [number, PaneName, PaneChooser] {
  return (
    Array.isArray(entry) &&
    entry.length === 3 &&
    Number.isInteger(entry[0]) &&
    isPaneName(entry[1]) &&
    isPaneChooser(entry[2])
  );
}

export function parsePhonePanes(raw: string | null): PhonePanes {
  const parsed = raw === null ? null : parseJson(raw);
  return Array.isArray(parsed) ? parsed.filter(isPhonePaneEntry) : [];
}

export function phonePaneOf(panes: PhonePanes, cardId: number): PaneName {
  return panes.find(([remembered]) => remembered === cardId)?.[1] ?? 'card';
}

function withRemembered(
  panes: PhonePanes,
  cardId: number,
  pane: PaneName,
  chooser: PaneChooser,
): PhonePanes {
  const others = panes.filter(([remembered]) => remembered !== cardId);
  return [...others, [cardId, pane, chooser] as const].slice(-rememberedPhonePanes);
}

export function withPhonePane(panes: PhonePanes, cardId: number, pane: PaneName): PhonePanes {
  return withRemembered(panes, cardId, pane, 'user');
}

export function withEntryPane(panes: PhonePanes, cardId: number, pane: PaneName): PhonePanes {
  const chosenByUser = panes.some(
    ([remembered, , chooser]) => remembered === cardId && chooser === 'user',
  );
  return chosenByUser ? panes : withRemembered(panes, cardId, pane, 'entry');
}
