import type { ReactNode } from 'react';
import type { PaneName } from '../workbench/pane-layout.ts';
import { DropZone, PaneButtons, type PaneSpot, paneGrip } from './PaneControls.tsx';
import { SessionIcon } from './SessionIcon.tsx';

export interface PaneFrameProps extends PaneSpot {
  readonly name: PaneName;
  readonly title: string;
  readonly titleIcon?: string | null;
  readonly movable: boolean;
  readonly maximizable?: boolean;
  readonly titled?: boolean;
  readonly heading?: ReactNode;
  readonly tools?: ReactNode;
  readonly children: ReactNode;
}

export function PaneFrame({
  name,
  title,
  titleIcon = null,
  style,
  hidden,
  maximized,
  dragging,
  dropSide,
  movable,
  maximizable = true,
  titled = true,
  heading,
  tools,
  onMove,
  onToggleMaximize,
  onDragStart,
  onDragMove,
  onDrop,
  onDragCancel,
  ref,
  children,
}: PaneFrameProps) {
  return (
    <section
      ref={ref}
      data-tour={`pane-${name}`}
      className={`pane pane-${name}${dragging ? ' pane-dragged' : ''}${movable ? '' : ' pane-fixed'}`}
      aria-label={`${title} pane`}
      hidden={hidden}
      style={style}
    >
      {titled && (
        <div
          className="pane-title-bar"
          {...paneGrip({ dragging, onDragStart, onDragMove, onDrop, onDragCancel }, movable)}
        >
          <div className="pane-title-group">
            {heading ?? (
              <>
                <SessionIcon icon={titleIcon} />
                <span className="pane-name">{title}</span>
              </>
            )}
            {tools}
          </div>
          <PaneButtons
            title={title}
            movable={movable}
            maximizable={maximizable}
            maximized={maximized}
            onMove={onMove}
            onToggleMaximize={onToggleMaximize}
          />
        </div>
      )}
      <div className="pane-body">{children}</div>
      <DropZone side={dropSide} />
    </section>
  );
}
