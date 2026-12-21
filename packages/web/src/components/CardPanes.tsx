import type { BoardScreen } from '@tracker/core/types';
import { type ReactNode, type Ref, useImperativeHandle, useRef, useState } from 'react';
import { screenOpened } from '../api/use-screen-report.ts';
import {
  defaultPaneLayout,
  type PaneLayout,
  type PaneName,
  paneNames,
  phonePaneLayout,
  phonePaneOf,
  stackedTree,
  withPhonePane,
} from '../workbench/pane-layout.ts';
import { paneLayoutSetting, phonePanesSetting } from '../workbench/settings.ts';
import { useStoredSetting } from '../workbench/stored-setting.ts';
import { useNarrowScreen, usePhoneScreen } from '../workbench/use-screen.ts';
import { ActivityIcon } from './ActivityIcon.tsx';
import { usePaneBoard } from './PaneBoard.tsx';
import { PaneFrame } from './PaneFrame.tsx';
import { PaneSwitch, type SwitchedPane } from './PaneSwitch.tsx';

const paneTitles: Readonly<Record<PaneName, string>> = {
  card: 'Plan',
  notes: 'Notes',
  files: 'Files',
  terminal: 'Terminal',
};

const phoneScreens: Readonly<Record<PaneName, BoardScreen>> = {
  card: 'plan on phone',
  notes: 'notes on phone',
  files: 'files on phone',
  terminal: 'terminal on phone',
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

const switchedPanes: readonly SwitchedPane<PaneName>[] = paneNames.map((name) => ({
  name,
  title: paneTitles[name],
  icon: paneIcons[name],
}));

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
    screenOpened(phoneScreens[pane]);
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
  const container = useRef<HTMLDivElement>(null);
  const board = usePaneBoard({
    container,
    titles: paneTitles,
    layout,
    defaultLayout: defaultPaneLayout,
    changeLayout,
  });
  const { shownPanes } = board;
  const toolsOf = (pane: PaneName) => {
    if (pane === 'card') return planTools;
    if (pane === 'files') return filesTools;
    return undefined;
  };
  const frameOf = (pane: PaneName, content: ReactNode) => {
    return (
      <PaneFrame
        key={pane}
        {...board.spotOf(pane)}
        name={pane}
        title={paneTitles[pane]}
        titleIcon={pane === 'terminal' ? sessionIcon : null}
        movable={!narrow}
        maximizable={!phone}
        titled={!phone || pane === 'card' || pane === 'files'}
        heading={phone && pane === 'card' ? phonePlanHeading : undefined}
        tools={toolsOf(pane)}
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
          <PaneSwitch
            label="Shown pane"
            panes={switchedPanes}
            shown={phonePane}
            onShow={showOnPhone}
          />
        </div>
      )}
      <div ref={container} className={`card-panes${board.dragging ? ' card-panes-dragging' : ''}`}>
        {frameOf('card', shownPanes.includes('card') ? cardPane : null)}
        {frameOf('notes', notesPane)}
        {frameOf('files', filesPane)}
        {frameOf('terminal', terminalPane(shownPanes.includes('terminal')))}
        {board.splitters}
      </div>
    </>
  );
}
