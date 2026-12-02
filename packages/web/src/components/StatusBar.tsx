import type { Project } from '@tracker/core/types';
import type { Live } from '../api/use-live.ts';
import { LiveStatus } from './LiveStatus.tsx';
import { ProjectMenu } from './ProjectMenu.tsx';
import { SessionIndicator } from './SessionIndicator.tsx';

export interface NotificationsControl {
  readonly enabled: boolean;
  readonly unavailableReason: string | null;
  readonly onToggle: () => void;
}

function BellIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9z" />
      <path d="M10 20a2 2 0 0 0 4 0" />
    </svg>
  );
}

export interface StatusBarProps {
  readonly waitingCount: number;
  readonly workingCount: number;
  readonly onOpenWaiting: () => void;
  readonly connection: Live<unknown>;
  readonly projects: readonly Project[];
  readonly projectId: number | null;
  readonly onProjectChange: (projectId: number | null) => void;
  readonly onOpenPicker: () => void;
  readonly notifications: NotificationsControl;
}

export function StatusBar({
  waitingCount,
  workingCount,
  onOpenWaiting,
  connection,
  projects,
  projectId,
  onProjectChange,
  onOpenPicker,
  notifications,
}: StatusBarProps) {
  return (
    <footer className="status-bar">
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
        className="status-item status-bell"
        aria-label="Desktop notifications"
        aria-pressed={notifications.enabled}
        disabled={notifications.unavailableReason !== null}
        title={notifications.unavailableReason ?? 'Desktop notifications'}
        onClick={notifications.onToggle}
      >
        <BellIcon />
      </button>
      <button
        type="button"
        className="status-item status-shortcut"
        aria-label="Open a card (Ctrl+K)"
        onClick={onOpenPicker}
      >
        Ctrl+K
      </button>
    </footer>
  );
}
