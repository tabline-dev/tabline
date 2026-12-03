import { type ReactNode, useEffect, useRef, useState } from 'react';
import {
  cardPercentReset,
  type DropSide,
  dropSideOf,
  isInside,
  layoutAfterDrop,
  type PaneLayout,
  type PaneName,
  phonePaneLayout,
  phonePaneOf,
  resizedLayout,
  withPhonePane,
} from '../workbench/pane-layout.ts';
import { paneLayoutSetting, phonePanesSetting } from '../workbench/settings.ts';
import { useStoredSetting } from '../workbench/stored-setting.ts';
import { useNarrowScreen, usePhoneScreen } from '../workbench/use-screen.ts';
import { PaneFrame, type PanePoint } from './PaneFrame.tsx';
import { Splitter } from './Splitter.tsx';

const paneTitles: Readonly<Record<PaneName, string>> = { card: 'Card', terminal: 'Terminal' };

interface PaneDrag {
  readonly dragged: PaneName;
  readonly side: DropSide | null;
}

function otherPane(pane: PaneName): PaneName {
  return pane === 'card' ? 'terminal' : 'card';
}

function sideOver(target: HTMLElement | null | undefined, point: PanePoint): DropSide | null {
  if (target === null || target === undefined) return null;
  const rect = target.getBoundingClientRect();
  return isInside(rect, point) ? dropSideOf(rect, point) : null;
}

function shareOf(layout: PaneLayout, pane: PaneName): number {
  return layout.first === pane ? layout.firstPercent : 100 - layout.firstPercent;
}

export interface CardPanesProps {
  readonly cardId: number;
  readonly cardPane: ReactNode;
  readonly terminalPane: (shown: boolean) => ReactNode;
  readonly terminalControls?: ReactNode;
}

interface PaneSwitchProps {
  readonly shown: PaneName;
  readonly onShow: (pane: PaneName) => void;
}

function PaneSwitch({ shown, onShow }: PaneSwitchProps) {
  return (
    <fieldset className="pane-chooser" aria-label="Shown pane">
      {(['card', 'terminal'] as const).map((pane) => (
        <button
          key={pane}
          type="button"
          className="pane-chooser-option"
          aria-pressed={shown === pane}
          onClick={() => {
            onShow(pane);
          }}
        >
          {paneTitles[pane]}
        </button>
      ))}
    </fieldset>
  );
}

export function CardPanes({
  cardId,
  cardPane,
  terminalPane,
  terminalControls = null,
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
    ? (stackedLayout ?? { ...storedLayout, direction: 'column' })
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
  const [drag, setDrag] = useState<PaneDrag | null>(null);
  const container = useRef<HTMLDivElement>(null);
  const [paneElements] = useState(() => new Map<PaneName, HTMLElement | null>());
  const { direction } = layout;
  const dragged = drag?.dragged ?? null;
  useEffect(() => {
    if (dragged === null) return;
    const cancelOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setDrag(null);
    };
    window.addEventListener('keydown', cancelOnEscape, true);
    return () => {
      window.removeEventListener('keydown', cancelOnEscape, true);
    };
  }, [dragged]);
  const sideUnder = (pane: PaneName, point: PanePoint): DropSide | null =>
    sideOver(paneElements.get(otherPane(pane)), point);
  const percentAt = (pointer: PanePoint): number => {
    const rect = container.current?.getBoundingClientRect();
    if (rect === undefined) return layout.firstPercent;
    return direction === 'row'
      ? ((pointer.x - rect.left) / rect.width) * 100
      : ((pointer.y - rect.top) / rect.height) * 100;
  };
  const frameOf = (pane: PaneName, content: ReactNode) => (
    <PaneFrame
      key={pane}
      ref={(element) => {
        paneElements.set(pane, element);
      }}
      name={pane}
      title={paneTitles[pane]}
      order={layout.first === pane ? 1 : 3}
      grow={layout.maximized === null ? shareOf(layout, pane) : 1}
      hidden={layout.maximized !== null && layout.maximized !== pane}
      maximized={layout.maximized === pane}
      dragging={dragged === pane}
      dropSide={drag !== null && drag.dragged !== pane ? drag.side : null}
      movable={!narrow}
      maximizable={!phone}
      titled={!phone}
      titleControls={pane === 'terminal' ? terminalControls : null}
      onMove={(side) => {
        changeLayout((current) => layoutAfterDrop(current, pane, side));
      }}
      onToggleMaximize={() => {
        changeLayout((current) => ({
          ...current,
          maximized: current.maximized === pane ? null : pane,
        }));
      }}
      onDragStart={() => {
        setDrag({ dragged: pane, side: null });
      }}
      onDragMove={(point) => {
        setDrag({ dragged: pane, side: sideUnder(pane, point) });
      }}
      onDrop={(point) => {
        const side = sideUnder(pane, point);
        setDrag(null);
        if (side !== null) changeLayout((current) => layoutAfterDrop(current, pane, side));
      }}
      onDragCancel={() => {
        setDrag(null);
      }}
    >
      {content}
    </PaneFrame>
  );
  return (
    <>
      {phone && (
        <div className="pane-chooser-row">
          <PaneSwitch shown={phonePane} onShow={showOnPhone} />
          {phonePane === 'terminal' && terminalControls}
        </div>
      )}
      <div
        ref={container}
        className={`card-panes card-panes-${direction}${drag === null ? '' : ' card-panes-dragging'}`}
      >
        {layout.maximized !== 'terminal' && frameOf('card', cardPane)}
        {layout.maximized === null && (
          <Splitter
            orientation={direction === 'row' ? 'vertical' : 'horizontal'}
            label="Resize panes"
            value={layout.firstPercent}
            min={20}
            max={80}
            step={5}
            toValue={percentAt}
            onChange={(percent) => {
              changeLayout((current) => resizedLayout(current, percent), false);
            }}
            onCommit={(percent) => {
              changeLayout((current) => resizedLayout(current, percent));
            }}
            onReset={() => {
              changeLayout(cardPercentReset);
            }}
          />
        )}
        {frameOf('terminal', terminalPane(layout.maximized !== 'card'))}
      </div>
    </>
  );
}
