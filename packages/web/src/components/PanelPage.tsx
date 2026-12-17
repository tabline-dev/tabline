import { type ReactNode, type RefObject, useRef, useState } from 'react';
import type { PageLayout } from '../workbench/page-layouts.ts';
import {
  layoutOfShown,
  layoutWithHidden,
  type PaneLayout,
  panesOf,
} from '../workbench/pane-layout.ts';
import type { StatusTone } from '../workbench/remote-status.ts';
import { useStoredSetting } from '../workbench/stored-setting.ts';
import { useNarrowScreen, usePhoneScreen } from '../workbench/use-screen.ts';
import { LineIcon } from './LineIcon.tsx';
import { PageBlock } from './PageBlock.tsx';
import {
  type PageBlockName,
  pageBlockTitles,
  ShownPageBlocks,
  switchedBlocks,
} from './PageBlocks.tsx';
import { usePaneBoard } from './PaneBoard.tsx';
import { PaneSwitch } from './PaneSwitch.tsx';
import { StatusIndicator } from './StatusIndicator.tsx';

function usePageBoard(
  container: RefObject<HTMLDivElement | null>,
  { setting, defaults }: PageLayout,
  blocks: readonly PageBlockName[],
) {
  const stored = useStoredSetting(setting);
  const [draft, setDraft] = useState<PaneLayout<PageBlockName> | null>(null);
  const layout = draft ?? stored;
  return usePaneBoard({
    container,
    titles: pageBlockTitles,
    layout: layoutOfShown(layout, blocks),
    defaultLayout: defaults,
    changeLayout: (change, persist = true) => {
      const next = layoutWithHidden(change(layoutOfShown(layout, blocks)), panesOf(defaults.tree));
      setDraft(persist ? null : next);
      if (persist) setting.write(next);
    },
  });
}

export function PanelPage({
  header,
  layout,
  blocks = [],
  panel,
  children,
}: {
  readonly header: ReactNode;
  readonly layout: PageLayout;
  readonly blocks?: readonly PageBlockName[];
  readonly panel?: ReactNode;
  readonly children: ReactNode;
}) {
  const phone = usePhoneScreen();
  const narrow = useNarrowScreen();
  const [chosenBlock, setChosenBlock] = useState<PageBlockName | null>(null);
  const shownBlock = blocks.find((block) => block === chosenBlock) ?? blocks[0] ?? null;
  const switched = phone && blocks.length > 1;
  const docked = !narrow && blocks.length > 1;
  const container = useRef<HTMLDivElement>(null);
  const board = usePageBoard(container, layout, blocks);
  return (
    <div className={docked ? 'panel-page panel-page-docked' : 'panel-page'}>
      {header}
      {switched && shownBlock !== null && (
        <div className="pane-chooser-row page-block-switch">
          <PaneSwitch
            label="Shown block"
            panes={switchedBlocks(blocks)}
            shown={shownBlock}
            onShow={setChosenBlock}
          />
        </div>
      )}
      <div
        ref={container}
        className={`panel-page-columns${board.dragging ? ' card-panes-dragging' : ''}`}
      >
        <ShownPageBlocks
          value={{ only: switched ? shownBlock : null, spotOf: docked ? board.spotOf : null }}
        >
          <div className="panel-page-main">{children}</div>
          {panel}
        </ShownPageBlocks>
        {docked && board.splitters}
      </div>
    </div>
  );
}

export function PagePanel({
  block,
  title,
  tools,
  dialogs,
  children,
}: {
  readonly block: PageBlockName;
  readonly title: string;
  readonly tools?: ReactNode;
  readonly dialogs?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <PageBlock title={title} block={block} className="page-panel" tools={tools} dialogs={dialogs}>
      {children}
    </PageBlock>
  );
}

export interface PanelCardFact {
  readonly label: string;
  readonly value: ReactNode;
}

export function PanelCard({
  icon,
  name,
  actions,
  status,
  notice,
  facts,
}: {
  readonly icon: ReactNode;
  readonly name: ReactNode;
  readonly actions?: ReactNode;
  readonly status: { readonly tone: StatusTone; readonly label: string };
  readonly notice?: ReactNode;
  readonly facts: readonly PanelCardFact[];
}) {
  return (
    <li className="panel-card">
      <header className="panel-card-head">
        <LineIcon className="panel-card-icon" size={20}>
          {icon}
        </LineIcon>
        {name}
        <span className="panel-card-actions">{actions}</span>
      </header>
      <StatusIndicator tone={status.tone} label={status.label} />
      {notice}
      <dl className="panel-card-facts">
        {facts.map((fact) => (
          <div key={fact.label}>
            <dt>{fact.label}</dt>
            <dd>{fact.value}</dd>
          </div>
        ))}
      </dl>
    </li>
  );
}
