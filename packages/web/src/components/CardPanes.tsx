import {
  type CSSProperties,
  type ReactNode,
  type Ref,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  type DropSide,
  dropSideOf,
  isInside,
  layoutAfterDock,
  layoutAfterDrop,
  maxPercent,
  minPercent,
  type PaneLayout,
  type PaneName,
  type PaneTree,
  paneNames,
  paneRegionsOf,
  panesOf,
  phonePaneLayout,
  phonePaneOf,
  type Region,
  resizedLayout,
  type SplitPath,
  type SplitRegion,
  splitRegionsOf,
  splitReset,
  stackedTree,
  withPhonePane,
} from '../workbench/pane-layout.ts';
import { paneLayoutSetting, phonePanesSetting } from '../workbench/settings.ts';
import { useStoredSetting } from '../workbench/stored-setting.ts';
import { useEscapeCancelsDrag } from '../workbench/use-escape-cancels-drag.ts';
import { useNarrowScreen, usePhoneScreen } from '../workbench/use-screen.ts';
import { ActivityIcon } from './ActivityIcon.tsx';
import { PaneFrame, type PanePoint } from './PaneFrame.tsx';
import { Splitter } from './Splitter.tsx';

const paneTitles: Readonly<Record<PaneName, string>> = {
  card: 'Plan',
  notes: 'Notes',
  files: 'Files',
  terminal: 'Terminal',
};

const paneIcons: Readonly<Record<PaneName, ReactNode>> = {
  card: (
    <ActivityIcon>
      <path d="M10 6.5h10M10 12h10M10 17.5h10" />
      <path d="M3.5 6.5l1.5 1.5 2.5-3" />
      <path d="M3.5 12l1.5 1.5 2.5-3" />
      <rect x="3.5" y="15.5" width="4" height="4" rx="1" />
    </ActivityIcon>
  ),
  notes: (
    <ActivityIcon>
      <path d="M5 3.5h10l4 4v13H5z" />
      <path d="M15 3.5v4h4" />
      <path d="M8.5 12h7M8.5 16h5" />
    </ActivityIcon>
  ),
  files: (
    <ActivityIcon>
      <path d="M3.5 6.5a1.5 1.5 0 0 1 1.5-1.5h4.5l2 2.5h7.5a1.5 1.5 0 0 1 1.5 1.5v9.5a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5z" />
      <path d="M12 10.5v5.5M9.5 13.5l2.5 2.5 2.5-2.5" />
    </ActivityIcon>
  ),
  terminal: (
    <ActivityIcon>
      <path d="M4 6.5l6 5.5-6 5.5" />
      <path d="M12.5 18.5h7.5" />
    </ActivityIcon>
  ),
};

const fullRegion: Region = { left: 0, top: 0, width: 100, height: 100 };

interface DropTarget {
  readonly pane: PaneName;
  readonly side: DropSide;
}

interface PaneDrag {
  readonly dragged: PaneName;
  readonly target: DropTarget | null;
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

function splitterStyle({ split, region }: SplitRegion): CSSProperties {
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

function titlesOf(tree: PaneTree): string {
  const titles = panesOf(tree).map((pane) => paneTitles[pane]);
  const last = titles.pop() ?? '';
  return titles.length === 0 ? last : `${titles.join(', ')} and ${last}`;
}

function splitterLabel({ split }: SplitRegion): string {
  return `Resize ${titlesOf(split.first)} against ${titlesOf(split.second)}`;
}

function pathKey(path: SplitPath): string {
  return path.length === 0 ? 'root' : path.join('-');
}

export interface CardPanesHandle {
  readonly show: (pane: PaneName) => void;
}

export interface CardPanesProps {
  readonly ref?: Ref<CardPanesHandle>;
  readonly cardId: number;
  readonly cardPane: ReactNode;
  readonly planTools?: ReactNode;
  readonly filesTools?: ReactNode;
  readonly phoneHeading?: ReactNode;
  readonly phonePlanHeading?: ReactNode;
  readonly notesPane: ReactNode;
  readonly filesPane: ReactNode;
  readonly terminalPane: (shown: boolean) => ReactNode;
  readonly sessionIcon?: string | null;
}

interface PaneSwitchProps {
  readonly shown: PaneName;
  readonly onShow: (pane: PaneName) => void;
}

function PaneSwitch({ shown, onShow }: PaneSwitchProps) {
  return (
    <fieldset className="pane-chooser" aria-label="Shown pane">
      {paneNames.map((pane) => (
        <button
          key={pane}
          type="button"
          className="pane-chooser-option"
          title={paneTitles[pane]}
          aria-label={paneTitles[pane]}
          aria-pressed={shown === pane}
          onClick={() => {
            onShow(pane);
          }}
        >
          {paneIcons[pane]}
        </button>
      ))}
    </fieldset>
  );
}

export function CardPanes({
  ref,
  cardId,
  cardPane,
  planTools,
  filesTools,
  phoneHeading,
  phonePlanHeading,
  notesPane,
  filesPane,
  terminalPane,
  sessionIcon = null,
}: CardPanesProps) {
  const narrow = useNarrowScreen();
  const phone = usePhoneScreen();
  const phonePane = phonePaneOf(useStoredSetting(phonePanesSetting), cardId);
  const showOnPhone = (pane: PaneName) => {
    phonePanesSetting.write(withPhonePane(phonePanesSetting.read(), cardId, pane));
  };
  const persistedLayout = useStoredSetting(paneLayoutSetting);
  const [draftLayout, setDraftLayout] = useState<PaneLayout | null>(null);
  const storedLayout = draftLayout ?? persistedLayout;
  const [stackedLayout, setStackedLayout] = useState<PaneLayout | null>(null);
  const [layoutBasis, setLayoutBasis] = useState({ narrow, persistedLayout });
  if (layoutBasis.narrow !== narrow || layoutBasis.persistedLayout !== persistedLayout) {
    setLayoutBasis({ narrow, persistedLayout });
    setStackedLayout(null);
    setDraftLayout(null);
  }
  const stackedOrStored: PaneLayout = narrow
    ? (stackedLayout ?? { ...storedLayout, tree: stackedTree(storedLayout.tree) })
    : storedLayout;
  const layout = phone ? phonePaneLayout(storedLayout, phonePane) : stackedOrStored;
  const changeLayout = (change: (current: PaneLayout) => PaneLayout, persist = true) => {
    const next = change(layout);
    if (narrow) {
      setStackedLayout(next);
      return;
    }
    if (!persist) {
      setDraftLayout(next);
      return;
    }
    setDraftLayout(null);
    paneLayoutSetting.write(next);
  };
  useImperativeHandle(ref, () => ({
    show: (pane) => {
      if (phone) {
        if (phonePane !== pane) showOnPhone(pane);
        return;
      }
      if (layout.maximized !== null && layout.maximized !== pane) {
        changeLayout((current) => ({ ...current, maximized: null }));
      }
    },
  }));
  const [drag, setDrag] = useState<PaneDrag | null>(null);
  const container = useRef<HTMLDivElement>(null);
  const [paneElements] = useState(() => new Map<PaneName, HTMLElement | null>());
  useEscapeCancelsDrag(drag !== null, () => {
    setDrag(null);
  });
  const { maximized } = layout;
  const regions = paneRegionsOf(layout.tree);
  const splits = maximized === null ? splitRegionsOf(layout.tree) : [];
  const shownPanes = paneNames.filter((pane) => maximized === null || maximized === pane);
  const targetUnder = (dragged: PaneName, point: PanePoint): DropTarget | null => {
    for (const pane of shownPanes) {
      if (pane === dragged) continue;
      const rect = paneElements.get(pane)?.getBoundingClientRect();
      if (rect !== undefined && isInside(rect, point)) {
        return { pane, side: dropSideOf(rect, point) };
      }
    }
    return null;
  };
  const percentAt = ({ split, region }: SplitRegion, pointer: PanePoint): number => {
    const rect = container.current?.getBoundingClientRect();
    if (rect === undefined) return split.firstPercent;
    if (split.direction === 'row') {
      const start = rect.left + (rect.width * region.left) / 100;
      return ((pointer.x - start) / ((rect.width * region.width) / 100)) * 100;
    }
    const start = rect.top + (rect.height * region.top) / 100;
    return ((pointer.y - start) / ((rect.height * region.height) / 100)) * 100;
  };
  const toolsOf = (pane: PaneName) => {
    if (pane === 'card') return planTools;
    if (pane === 'files') return filesTools;
    return undefined;
  };
  const frameOf = (pane: PaneName, content: ReactNode) => {
    const region = maximized === pane ? fullRegion : (regions.get(pane) ?? fullRegion);
    return (
      <PaneFrame
        key={pane}
        ref={(element) => {
          paneElements.set(pane, element);
        }}
        name={pane}
        title={paneTitles[pane]}
        titleIcon={pane === 'terminal' ? sessionIcon : null}
        style={regionStyle(region)}
        hidden={!shownPanes.includes(pane)}
        maximized={maximized === pane}
        dragging={drag?.dragged === pane}
        dropSide={drag?.target?.pane === pane ? drag.target.side : null}
        movable={!narrow}
        maximizable={!phone}
        titled={!phone || pane === 'card' || pane === 'files'}
        heading={phone && pane === 'card' ? phonePlanHeading : undefined}
        tools={toolsOf(pane)}
        onMove={(side) => {
          changeLayout((current) => layoutAfterDock(current, pane, side));
        }}
        onToggleMaximize={() => {
          changeLayout((current) => ({
            ...current,
            maximized: current.maximized === pane ? null : pane,
          }));
        }}
        onDragStart={() => {
          setDrag({ dragged: pane, target: null });
        }}
        onDragMove={(point) => {
          setDrag({ dragged: pane, target: targetUnder(pane, point) });
        }}
        onDrop={(point) => {
          const target = targetUnder(pane, point);
          setDrag(null);
          if (target !== null) {
            changeLayout((current) => layoutAfterDrop(current, pane, target.pane, target.side));
          }
        }}
        onDragCancel={() => {
          setDrag(null);
        }}
      >
        {content}
      </PaneFrame>
    );
  };
  return (
    <>
      {phone && (
        <div className="pane-chooser-row">
          {phoneHeading !== undefined && <div className="pane-chooser-heading">{phoneHeading}</div>}
          <PaneSwitch shown={phonePane} onShow={showOnPhone} />
        </div>
      )}
      <div ref={container} className={`card-panes${drag === null ? '' : ' card-panes-dragging'}`}>
        {frameOf('card', shownPanes.includes('card') ? cardPane : null)}
        {frameOf('notes', notesPane)}
        {frameOf('files', filesPane)}
        {frameOf('terminal', terminalPane(shownPanes.includes('terminal')))}
        {splits.map((split) => (
          <Splitter
            key={pathKey(split.path)}
            orientation={split.split.direction === 'row' ? 'vertical' : 'horizontal'}
            label={splitterLabel(split)}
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
              changeLayout((current) => splitReset(current, split.path));
            }}
          />
        ))}
      </div>
    </>
  );
}
