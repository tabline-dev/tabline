import { type CSSProperties, type ReactNode, useId, useRef, useState } from 'react';
import {
  defaultPagePanelWidth,
  maxPagePanelWidth,
  minPagePanelWidth,
  pagePanelWidthSetting,
} from '../workbench/page-panel.ts';
import type { StatusTone } from '../workbench/remote-status.ts';
import { useStoredSetting } from '../workbench/stored-setting.ts';
import { usePhoneScreen } from '../workbench/use-screen.ts';
import { LineIcon } from './LineIcon.tsx';
import {
  OnlyShownBlock,
  type PageBlockName,
  switchedBlocks,
  useBlockHidden,
} from './PageBlocks.tsx';
import { PaneSwitch } from './PaneSwitch.tsx';
import { SidePanelHeader } from './SidePanel.tsx';
import { Splitter } from './Splitter.tsx';
import { StatusIndicator } from './StatusIndicator.tsx';

export function PanelPage({
  header,
  blocks = [],
  panel,
  children,
}: {
  readonly header: ReactNode;
  readonly blocks?: readonly PageBlockName[];
  readonly panel?: ReactNode;
  readonly children: ReactNode;
}) {
  const storedWidth = useStoredSetting(pagePanelWidthSetting);
  const [draggedWidth, setDraggedWidth] = useState<number | null>(null);
  const columns = useRef<HTMLDivElement>(null);
  const phone = usePhoneScreen();
  const [chosenBlock, setChosenBlock] = useState<PageBlockName | null>(null);
  const shownBlock = blocks.find((block) => block === chosenBlock) ?? blocks[0] ?? null;
  const switched = phone && blocks.length > 1;
  const width = draggedWidth ?? storedWidth;
  const keep = (next: number) => {
    setDraggedWidth(null);
    pagePanelWidthSetting.write(Math.round(next));
  };
  return (
    <div
      className="panel-page"
      style={{ '--page-panel-width': `${String(width)}px` } as CSSProperties}
    >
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
      <div className="panel-page-columns" ref={columns}>
        <OnlyShownBlock value={switched ? shownBlock : null}>
          <div className="panel-page-main">{children}</div>
          {panel}
        </OnlyShownBlock>
        <Splitter
          orientation="vertical"
          label="Resize the side panel"
          sizes="after"
          value={width}
          min={minPagePanelWidth}
          max={maxPagePanelWidth}
          step={20}
          toValue={(pointer) => (columns.current?.getBoundingClientRect().right ?? 0) - pointer.x}
          onChange={setDraggedWidth}
          onCommit={keep}
          onReset={() => {
            keep(defaultPagePanelWidth);
          }}
        />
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
  const titleId = useId();
  return (
    <section
      className="page-panel side-panel"
      aria-labelledby={titleId}
      hidden={useBlockHidden(block)}
    >
      <SidePanelHeader title={title} titleId={titleId} level={2}>
        {tools}
      </SidePanelHeader>
      <div className="page-panel-body">{children}</div>
      {dialogs}
    </section>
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
