export const paneNames = ['card', 'notes', 'files', 'terminal'] as const;
export type PaneName = (typeof paneNames)[number];
export type DropSide = 'left' | 'right' | 'top' | 'bottom';
export type SplitDirection = 'row' | 'column';
export type SplitBranch = 'first' | 'second';
export type SplitPath = readonly SplitBranch[];

export interface PaneSplit {
  readonly direction: SplitDirection;
  readonly firstPercent: number;
  readonly first: PaneTree;
  readonly second: PaneTree;
}

export type PaneTree = PaneName | PaneSplit;

export interface PaneLayout {
  readonly tree: PaneTree;
  readonly maximized: PaneName | null;
}

export interface Region {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface SplitRegion {
  readonly path: SplitPath;
  readonly split: PaneSplit;
  readonly region: Region;
}

export const minPercent = 20;
export const maxPercent = 80;
const evenPercent = 50;

const notesBesideFiles: PaneSplit = {
  direction: 'row',
  firstPercent: 50,
  first: 'notes',
  second: 'files',
};

const defaultTree: PaneTree = {
  direction: 'row',
  firstPercent: 40,
  first: { direction: 'column', firstPercent: 70, first: 'card', second: notesBesideFiles },
  second: 'terminal',
};

export const defaultPaneLayout: PaneLayout = { tree: defaultTree, maximized: null };

const wholeRegion: Region = { left: 0, top: 0, width: 100, height: 100 };

function clampPercent(percent: number): number {
  return Math.min(maxPercent, Math.max(minPercent, percent));
}

function isPaneName(value: unknown): value is PaneName {
  return paneNames.some((pane) => pane === value);
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function treeOf(value: unknown): PaneTree | null {
  if (isPaneName(value)) return value;
  if (!isRecord(value)) return null;
  const { direction, firstPercent, first, second } = value;
  if (direction !== 'row' && direction !== 'column') return null;
  if (typeof firstPercent !== 'number' || !Number.isFinite(firstPercent)) return null;
  const firstTree = treeOf(first);
  const secondTree = treeOf(second);
  if (firstTree === null || secondTree === null) return null;
  return {
    direction,
    firstPercent: clampPercent(firstPercent),
    first: firstTree,
    second: secondTree,
  };
}

export function panesOf(tree: PaneTree): PaneName[] {
  return typeof tree === 'string' ? [tree] : [...panesOf(tree.first), ...panesOf(tree.second)];
}

function holdsEachPaneOnce(tree: PaneTree, expected: readonly PaneName[]): boolean {
  const panes = panesOf(tree);
  return panes.length === expected.length && expected.every((pane) => panes.includes(pane));
}

const panesBeforeFiles = paneNames.filter((pane) => pane !== 'files');

function withFilesPane(tree: PaneTree): PaneTree | null {
  if (holdsEachPaneOnce(tree, paneNames)) return tree;
  if (!holdsEachPaneOnce(tree, panesBeforeFiles)) return null;
  return replacedPane(tree, 'notes', notesBesideFiles);
}

export function parseStoredPaneLayout(raw: string | null): PaneLayout {
  const parsed = raw === null ? null : parseJson(raw);
  if (!isRecord(parsed)) return defaultPaneLayout;
  const storedTree = treeOf(parsed['tree']);
  const tree = storedTree === null ? null : withFilesPane(storedTree);
  if (tree === null) return defaultPaneLayout;
  const { maximized } = parsed;
  return { tree, maximized: isPaneName(maximized) ? maximized : null };
}

function withoutPane(tree: PaneTree, pane: PaneName): PaneTree | null {
  if (typeof tree === 'string') return tree === pane ? null : tree;
  const first = withoutPane(tree.first, pane);
  const second = withoutPane(tree.second, pane);
  if (first === null) return second;
  if (second === null) return first;
  return { ...tree, first, second };
}

function directionOf(side: DropSide): SplitDirection {
  return side === 'left' || side === 'right' ? 'row' : 'column';
}

function placedBeside(target: PaneTree, pane: PaneName, side: DropSide): PaneSplit {
  const leading = side === 'left' || side === 'top';
  return {
    direction: directionOf(side),
    firstPercent: evenPercent,
    first: leading ? pane : target,
    second: leading ? target : pane,
  };
}

function replacedPane(tree: PaneTree, target: PaneName, replacement: PaneTree): PaneTree {
  if (typeof tree === 'string') return tree === target ? replacement : tree;
  return {
    ...tree,
    first: replacedPane(tree.first, target, replacement),
    second: replacedPane(tree.second, target, replacement),
  };
}

export function layoutAfterDrop(
  layout: PaneLayout,
  dragged: PaneName,
  target: PaneName,
  side: DropSide,
): PaneLayout {
  if (dragged === target) return layout;
  const rest = withoutPane(layout.tree, dragged);
  if (rest === null) return layout;
  return {
    tree: replacedPane(rest, target, placedBeside(target, dragged, side)),
    maximized: null,
  };
}

export function layoutAfterDock(layout: PaneLayout, pane: PaneName, side: DropSide): PaneLayout {
  const rest = withoutPane(layout.tree, pane);
  if (rest === null) return layout;
  return { tree: placedBeside(rest, pane, side), maximized: null };
}

export function splitAt(tree: PaneTree, path: SplitPath): PaneSplit | null {
  if (typeof tree === 'string') return null;
  const [branch, ...rest] = path;
  return branch === undefined ? tree : splitAt(tree[branch], rest);
}

function changedSplit(
  tree: PaneTree,
  path: SplitPath,
  change: (split: PaneSplit) => PaneSplit,
): PaneTree {
  if (typeof tree === 'string') return tree;
  const [branch, ...rest] = path;
  if (branch === undefined) return change(tree);
  return { ...tree, [branch]: changedSplit(tree[branch], rest, change) };
}

export function resizedLayout(layout: PaneLayout, path: SplitPath, percent: number): PaneLayout {
  return {
    ...layout,
    tree: changedSplit(layout.tree, path, (split) => ({
      ...split,
      firstPercent: clampPercent(percent),
    })),
  };
}

function samePanes(left: PaneTree, right: PaneTree): boolean {
  const leftPanes = panesOf(left);
  const rightPanes = panesOf(right);
  return (
    leftPanes.length === rightPanes.length && leftPanes.every((pane) => rightPanes.includes(pane))
  );
}

function defaultPercentOf(split: PaneSplit): number {
  const matching = splitRegionsOf(defaultTree).find(
    ({ split: candidate }) =>
      candidate.direction === split.direction &&
      samePanes(candidate.first, split.first) &&
      samePanes(candidate.second, split.second),
  );
  return matching?.split.firstPercent ?? evenPercent;
}

export function splitReset(layout: PaneLayout, path: SplitPath): PaneLayout {
  return {
    ...layout,
    tree: changedSplit(layout.tree, path, (split) => ({
      ...split,
      firstPercent: defaultPercentOf(split),
    })),
  };
}

function dividedRegion(region: Region, split: PaneSplit): readonly [Region, Region] {
  const share = split.firstPercent / 100;
  if (split.direction === 'row') {
    const firstWidth = region.width * share;
    return [
      { ...region, width: firstWidth },
      { ...region, left: region.left + firstWidth, width: region.width - firstWidth },
    ];
  }
  const firstHeight = region.height * share;
  return [
    { ...region, height: firstHeight },
    { ...region, top: region.top + firstHeight, height: region.height - firstHeight },
  ];
}

export function paneRegionsOf(tree: PaneTree, region: Region = wholeRegion): Map<PaneName, Region> {
  if (typeof tree === 'string') return new Map([[tree, region]]);
  const [firstRegion, secondRegion] = dividedRegion(region, tree);
  return new Map([
    ...paneRegionsOf(tree.first, firstRegion),
    ...paneRegionsOf(tree.second, secondRegion),
  ]);
}

export function splitRegionsOf(
  tree: PaneTree,
  region: Region = wholeRegion,
  path: SplitPath = [],
): SplitRegion[] {
  if (typeof tree === 'string') return [];
  const [firstRegion, secondRegion] = dividedRegion(region, tree);
  return [
    { path, split: tree, region },
    ...splitRegionsOf(tree.first, firstRegion, [...path, 'first']),
    ...splitRegionsOf(tree.second, secondRegion, [...path, 'second']),
  ];
}

export function stackedTree(tree: PaneTree): PaneTree {
  if (typeof tree === 'string') return tree;
  return {
    ...tree,
    direction: 'column',
    first: stackedTree(tree.first),
    second: stackedTree(tree.second),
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
  return { ...layout, maximized: shown };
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
