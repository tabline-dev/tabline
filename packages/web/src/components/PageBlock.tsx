import { type ReactNode, useContext, useId } from 'react';
import { type PageBlockName, ShownPageBlocks } from './PageBlocks.tsx';
import { DropZone, PaneButtons, paneGrip } from './PaneControls.tsx';

export function PageBlock({
  title,
  block,
  className,
  tools,
  dialogs,
  children,
}: {
  readonly title: string;
  readonly block?: PageBlockName | undefined;
  readonly className?: string;
  readonly tools?: ReactNode;
  readonly dialogs?: ReactNode;
  readonly children?: ReactNode;
}) {
  const titleId = useId();
  const { only, spotOf } = useContext(ShownPageBlocks);
  const spot = block === undefined || spotOf === null ? null : spotOf(block);
  const hidden = spot?.hidden ?? (only !== null && block !== undefined && block !== only);
  const classes = [
    'remote-block',
    className,
    spot !== null && 'remote-block-movable',
    spot?.atLeftEdge === true && 'remote-block-at-edge',
    spot?.dragging === true && 'remote-block-dragged',
  ];
  return (
    <section
      ref={spot?.ref}
      className={classes.filter((name) => typeof name === 'string').join(' ')}
      aria-labelledby={titleId}
      hidden={hidden}
      style={spot?.style}
    >
      <header className="remote-block-head" {...(spot === null ? {} : paneGrip(spot, true))}>
        <h3 id={titleId} className="remote-block-title">
          {title}
        </h3>
        {tools}
        {spot !== null && (
          <PaneButtons
            title={title}
            maximized={spot.maximized}
            onMove={spot.onMove}
            onToggleMaximize={spot.onToggleMaximize}
          />
        )}
      </header>
      {children !== undefined && <div className="remote-block-body">{children}</div>}
      {dialogs}
      <DropZone side={spot?.dropSide ?? null} />
    </section>
  );
}
