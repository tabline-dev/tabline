import type { Project, UsageSnapshot } from '@tracker/core/types';
import type { Live } from '../api/use-live.ts';
import { clockTime } from '../time.ts';
import { usageIsStale, usageResetsText, usageText } from '../workbench/usage.ts';
import { useMinuteClock } from '../workbench/use-minute-clock.ts';
import { usePhoneScreen } from '../workbench/use-screen.ts';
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

interface StatusUsageProps {
  readonly usage: UsageSnapshot;
  readonly onShow: () => void;
}

function StatusUsage({ usage, onShow }: StatusUsageProps) {
  const now = useMinuteClock();
  const text = usageText(usage);
  if (text === '') return null;
  const stale = usageIsStale(usage, now);
  const resets = usageResetsText(usage);
  return (
    <button
      type="button"
      className={`status-item status-usage${stale ? ' usage-stale' : ''}`}
      title={`Claude usage\n${resets}`}
      onClick={onShow}
    >
      <span className="visually-hidden">Claude usage: </span>
      <span>{stale ? `${text} · as of ${clockTime(usage.observedAt)}` : text}</span>
      <span className="visually-hidden">{`. ${resets.replaceAll('\n', '. ')}`}</span>
    </button>
  );
}

export interface StatusBarProps {
  readonly waitingCount: number;
  readonly workingCount: number;
  readonly pausedCount: number;
  readonly usage: UsageSnapshot | null;
  readonly onShowUsage: () => void;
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
  pausedCount,
  usage,
  onShowUsage,
  onOpenWaiting,
  connection,
  projects,
  projectId,
  onProjectChange,
  onOpenPicker,
  notifications,
}: StatusBarProps) {
  const phone = usePhoneScreen();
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
      {pausedCount > 0 && (
        <span className="status-item">
          <SessionIndicator group="paused" />
          {`${String(pausedCount)} paused`}
        </span>
      )}
      {!phone && usage !== null && <StatusUsage usage={usage} onShow={onShowUsage} />}
      {!phone && (
        <ProjectMenu projects={projects} projectId={projectId} onChange={onProjectChange} />
      )}
      <div className="status-connection">
        <LiveStatus live={connection} />
      </div>
      {!phone && (
        <>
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
        </>
      )}
    </footer>
  );
}
