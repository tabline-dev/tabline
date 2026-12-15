import type { ReleaseView, Space, UsageSnapshot } from '@tracker/core/types';
import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import type { Live } from '../api/use-live.ts';
import { usageIsStale, usageLineOf, usageResetsText, usageText } from '../workbench/usage.ts';
import { useMinuteClock } from '../workbench/use-minute-clock.ts';
import { usePhoneScreen } from '../workbench/use-screen.ts';
import { LiveStatus } from './LiveStatus.tsx';
import { SessionIndicator } from './SessionIndicator.tsx';
import { SpaceMenu } from './SpaceMenu.tsx';
import { UsageBars } from './UsageBars.tsx';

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

function StatusUsage({ usage }: { readonly usage: UsageSnapshot }) {
  const now = useMinuteClock();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const popoverId = useId();
  useEffect(() => {
    if (!open) return;
    popover.current?.focus();
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (event.target instanceof Node && root.current?.contains(event.target) !== true) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', closeOnOutsidePointer);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePointer);
    };
  }, [open]);
  const text = usageText(usage);
  if (text === '') return null;
  const stale = usageIsStale(usage, now);
  const resets = usageResetsText(usage);
  const closeOnEscape = (event: KeyboardEvent<HTMLElement>) => {
    if (!open || event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    setOpen(false);
    button.current?.focus();
  };
  return (
    <div className="status-usage-anchor" ref={root}>
      <button
        ref={button}
        type="button"
        className={`status-item status-usage${stale ? ' usage-stale' : ''}`}
        aria-expanded={open}
        aria-controls={popoverId}
        onKeyDown={closeOnEscape}
        onClick={() => {
          setOpen(!open);
        }}
      >
        <span className="visually-hidden">Claude usage: </span>
        <span>{usageLineOf(usage, now)}</span>
        <span className="visually-hidden">{`. ${resets.replaceAll('\n', '. ')}`}</span>
      </button>
      {open && (
        <div
          ref={popover}
          id={popoverId}
          role="dialog"
          aria-label="Claude usage"
          className="usage-popover"
          tabIndex={-1}
          onKeyDown={closeOnEscape}
          onBlur={(event) => {
            const next = event.relatedTarget;
            if (!(next instanceof Node && root.current?.contains(next) === true)) setOpen(false);
          }}
        >
          <UsageBars usage={usage} now={now} />
        </div>
      )}
    </div>
  );
}

const copiedShownMs = 3000;

function StatusRelease({
  available,
  updateCommand,
}: {
  readonly available: string;
  readonly updateCommand: string;
}) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => {
      setCopied(false);
    }, copiedShownMs);
    return () => {
      clearTimeout(timer);
    };
  }, [copied]);
  const explanation = `Tabline ${available} is out. Run ${updateCommand} in a terminal, then restart trk board`;
  return (
    <button
      type="button"
      className="status-item status-release"
      aria-label={`${explanation}. Copy the command`}
      title={explanation}
      onClick={() => {
        void navigator.clipboard.writeText(updateCommand).then(
          () => {
            setCopied(true);
          },
          () => undefined,
        );
      }}
    >
      {copied ? `Copied: ${updateCommand}` : `Update to ${available}`}
    </button>
  );
}

export interface StatusBarProps {
  readonly waitingCount: number;
  readonly workingCount: number;
  readonly pausedCount: number;
  readonly usage: UsageSnapshot | null;
  readonly onOpenWaiting: () => void;
  readonly connection: Live<unknown>;
  readonly spaces: readonly Space[];
  readonly spaceId: number | null;
  readonly onSpaceChange: (spaceId: number | null) => void;
  readonly onOpenPicker: () => void;
  readonly notifications: NotificationsControl;
  readonly release: ReleaseView | null;
}

export function StatusBar({
  waitingCount,
  workingCount,
  pausedCount,
  usage,
  onOpenWaiting,
  connection,
  spaces,
  spaceId,
  onSpaceChange,
  onOpenPicker,
  notifications,
  release,
}: StatusBarProps) {
  const phone = usePhoneScreen();
  if (phone) {
    return connection.status === 'ready' ? null : (
      <footer className="status-bar">
        <div className="status-connection">
          <LiveStatus live={connection} />
        </div>
      </footer>
    );
  }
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
      {usage !== null && <StatusUsage usage={usage} />}
      <SpaceMenu spaces={spaces} spaceId={spaceId} onChange={onSpaceChange} />
      <div className="status-connection">
        <LiveStatus live={connection} />
      </div>
      {release?.available != null && release.updateCommand !== null && (
        <StatusRelease available={release.available} updateCommand={release.updateCommand} />
      )}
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
