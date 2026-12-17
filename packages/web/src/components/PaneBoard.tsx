import { type CSSProperties, type ReactNode, type RefObject, useState } from 'react';
import {
  type DropSide,
  dropSideOf,
  isInside,
  layoutAfterDock,
  layoutAfterDrop,
  maxPercent,
  minPercent,
  type PaneLayout,
  type PaneTree,
  paneRegionsOf,
  panesOf,
  type Region,
  resizedLayout,
  type SplitPath,
  type SplitRegion,
  splitRegionsOf,
  splitReset,
} from '../workbench/pane-layout.ts';
import { useEscapeCancelsDrag } from '../workbench/use-escape-cancels-drag.ts';
import type { PanePoint, PaneSpot } from './PaneControls.tsx';
import { Splitter } from './Splitter.tsx';

const fullRegion: Region = { left: 0, top: 0, width: 100, height: 100 };

interface DropTarget<Name extends string> {
  readonly pane: Name;
  readonly side: DropSide;
}

interface PaneDrag<Name extends string> {
  readonly dragged: Name;
  readonly target: DropTarget<Name> | null;
}

function percent(value: number): string {
  return `${String(value)}%`;
}

function regionStyle(region: Region): CSSProperties {
  return {
    left: percent(region.left),
    top: percent(region.top),
    width: percent(region.width),
    height: percent(region.height),
  };
}

function splitterStyle<Name extends string>({ split, region }: SplitRegion<Name>): CSSProperties {
  if (split.direction === 'row') {
    return {
      left: percent(region.left + (region.width * split.firstPercent) / 100),
      top: percent(region.top),
      height: percent(region.height),
    };
  }
  return {
    top: percent(region.top + (region.height * split.firstPercent) / 100),
    left: percent(region.left),
    width: percent(region.width),
  };
}

function titlesOf<Name extends string>(
  tree: PaneTree<Name>,
  paneTitles: Readonly<Record<Name, string>>,
): string {
  const titles = panesOf(tree).map((pane) => paneTitles[pane]);
  const last = titles.pop() ?? '';
  return titles.length === 0 ? last : `${titles.join(', ')} and ${last}`;
}

function splitterLabel<Name extends string>(
  { split }: SplitRegion<Name>,
  paneTitles: Readonly<Record<Name, string>>,
): string {
  return `Resize ${titlesOf(split.first, paneTitles)} against ${titlesOf(split.second, paneTitles)}`;
}

function pathKey(path: SplitPath): string {
  return path.length === 0 ? 'root' : path.join('-');
}

export interface PaneBoard<Name extends string> {
  readonly dragging: boolean;
  readonly shownPanes: readonly Name[];
  readonly spotOf: (pane: Name) => PaneSpot;
  readonly splitters: ReactNode;
}

export function usePaneBoard<Name extends string>({
  container,
  titles,
  layout,
  defaultLayout,
  changeLayout,
}: {
  readonly container: RefObject<HTMLDivElement | null>;
  readonly titles: Readonly<Record<Name, string>>;
  readonly layout: PaneLayout<Name>;
  readonly defaultLayout: PaneLayout<Name>;
  readonly changeLayout: (
    change: (current: PaneLayout<Name>) => PaneLayout<Name>,
    persist?: boolean,
  ) => void;
}): PaneBoard<Name> {
  const [drag, setDrag] = useState<PaneDrag<Name> | null>(null);
  const [paneElements] = useState(() => new Map<Name, HTMLElement | null>());
  useEscapeCancelsDrag(drag !== null, () => {
    setDrag(null);
  });
  const { maximized } = layout;
  const regions = paneRegionsOf(layout.tree);
  const splits = maximized === null ? splitRegionsOf(layout.tree) : [];
  const shownPanes = maximized === null ? panesOf(layout.tree) : [maximized];
  const targetUnder = (dragged: Name, point: PanePoint): DropTarget<Name> | null => {
    for (const pane of shownPanes) {
      if (pane === dragged) continue;
      const rect = paneElements.get(pane)?.getBoundingClientRect();
      if (rect !== undefined && isInside(rect, point)) {
        return { pane, side: dropSideOf(rect, point) };
      }
    }
    return null;
  };
  const percentAt = ({ split, region }: SplitRegion<Name>, pointer: PanePoint): number => {
    const rect = container.current?.getBoundingClientRect();
    if (rect === undefined) return split.firstPercent;
    if (split.direction === 'row') {
      const start = rect.left + (rect.width * region.left) / 100;
      return ((pointer.x - start) / ((rect.width * region.width) / 100)) * 100;
    }
    const start = rect.top + (rect.height * region.top) / 100;
    return ((pointer.y - start) / ((rect.height * region.height) / 100)) * 100;
  };
  const regionOf = (pane: Name): Region =>
    maximized === pane ? fullRegion : (regions.get(pane) ?? fullRegion);
  const spotOf = (pane: Name): PaneSpot => ({
    ref: (element) => {
      paneElements.set(pane, element);
    },
    style: regionStyle(regionOf(pane)),
    atLeftEdge: regionOf(pane).left === 0,
    hidden: !shownPanes.includes(pane),
    maximized: maximized === pane,
    dragging: drag?.dragged === pane,
    dropSide: drag?.target?.pane === pane ? drag.target.side : null,
    onMove: (side) => {
      changeLayout((current) => layoutAfterDock(current, pane, side));
    },
    onToggleMaximize: () => {
      changeLayout((current) => ({
        ...current,
        maximized: current.maximized === pane ? null : pane,
      }));
    },
    onDragStart: () => {
      setDrag({ dragged: pane, target: null });
    },
    onDragMove: (point) => {
      setDrag({ dragged: pane, target: targetUnder(pane, point) });
    },
    onDrop: (point) => {
      const target = targetUnder(pane, point);
      setDrag(null);
      if (target !== null) {
        changeLayout((current) => layoutAfterDrop(current, pane, target.pane, target.side));
      }
    },
    onDragCancel: () => {
      setDrag(null);
    },
  });
  const splitters = splits.map((split) => (
    <Splitter
      key={pathKey(split.path)}
      orientation={split.split.direction === 'row' ? 'vertical' : 'horizontal'}
      label={splitterLabel(split, titles)}
      style={splitterStyle(split)}
      value={split.split.firstPercent}
      min={minPercent}
      max={maxPercent}
      step={5}
      toValue={(pointer) => percentAt(split, pointer)}
      onChange={(share) => {
        changeLayout((current) => resizedLayout(current, split.path, share), false);
      }}
      onCommit={(share) => {
        changeLayout((current) => resizedLayout(current, split.path, share));
      }}
      onReset={() => {
        changeLayout((current) => splitReset(current, split.path, defaultLayout));
      }}
    />
  ));
  return { dragging: drag !== null, shownPanes, spotOf, splitters };
}
