import type { Project } from '@tracker/core/types';
import type { Ref } from 'react';
import type { Live } from '../api/use-live.ts';
import { LiveStatus } from './LiveStatus.tsx';
import { ProjectMenu } from './ProjectMenu.tsx';
import { SessionIndicator } from './SessionIndicator.tsx';

export interface StatusBarProps {
  readonly waitingCount: number;
  readonly workingCount: number;
  readonly onOpenWaiting: () => void;
  readonly connection: Live<unknown>;
  readonly projects: readonly Project[];
  readonly projectId: number | null;
  readonly onProjectChange: (projectId: number | null) => void;
  readonly onOpenPalette?: () => void;
  readonly sidebarToggle?: SidebarToggle | null;
  readonly sidebarToggleRef?: Ref<HTMLButtonElement>;
}

export interface SidebarToggle {
  readonly expanded: boolean;
  readonly controls: string;
  readonly onToggle: () => void;
}

export function StatusBar({
  waitingCount,
  workingCount,
  onOpenWaiting,
  connection,
  projects,
  projectId,
  onProjectChange,
  onOpenPalette,
  sidebarToggle = null,
  sidebarToggleRef,
}: StatusBarProps) {
  return (
    <footer className="status-bar">
      {sidebarToggle !== null && (
        <button
          type="button"
          ref={sidebarToggleRef}
          className="status-item status-cards"
          aria-expanded={sidebarToggle.expanded}
          aria-controls={sidebarToggle.controls}
          onClick={sidebarToggle.onToggle}
        >
          Cards
        </button>
      )}
      {waitingCount > 0 && (
        <button type="button" className="status-item status-waiting" onClick={onOpenWaiting}>
          <SessionIndicator group="needs-you" />
          {`${String(waitingCount)} need you`}
        </button>
      )}
      <span className="status-item">
        <SessionIndicator group={workingCount > 0 ? 'working' : 'idle'} />
        {`${String(workingCount)} working`}
      </span>
      <ProjectMenu projects={projects} projectId={projectId} onChange={onProjectChange} />
      <div className="status-connection">
        <LiveStatus live={connection} />
      </div>
      <button
        type="button"
        className="status-item status-palette"
        aria-label="Command palette (Ctrl+K)"
        onClick={onOpenPalette}
      >
        Ctrl+K
      </button>
    </footer>
  );
}
