import type { ReactNode } from 'react';
import { usePhoneScreen } from '../workbench/use-screen.ts';
import type { ViewName } from '../workbench/view.ts';

function ViewIcon({ children }: { readonly children: ReactNode }) {
  return (
    <svg
      className="activity-icon"
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

const viewIcons: Readonly<Record<ViewName, ReactNode>> = {
  dashboard: (
    <ViewIcon>
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
    </ViewIcon>
  ),
  sessions: (
    <ViewIcon>
      <rect x="2.5" y="4" width="19" height="16" rx="2" />
      <path d="M6.5 9.5l3 2.5-3 2.5" />
      <path d="M12 15h5" />
    </ViewIcon>
  ),
  settings: (
    <ViewIcon>
      <path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1" />
      <circle cx="15" cy="6" r="2" />
      <circle cx="9" cy="12" r="2" />
      <circle cx="17" cy="18" r="2" />
    </ViewIcon>
  ),
  profile: (
    <ViewIcon>
      <circle cx="12" cy="8.5" r="3.5" />
      <path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5" />
    </ViewIcon>
  ),
};

const viewTitles: Readonly<Record<ViewName, string>> = {
  dashboard: 'Dashboard',
  sessions: 'Sessions',
  settings: 'Settings',
  profile: 'Profile',
};

const viewOrder: readonly ViewName[] = ['dashboard', 'sessions', 'settings', 'profile'];

export interface ActivityBarProps {
  readonly view: ViewName;
  readonly waitingCount: number;
  readonly onSelect: (view: ViewName) => void;
  readonly onOpenPicker?: () => void;
}

export function ActivityBar({ view, waitingCount, onSelect, onOpenPicker }: ActivityBarProps) {
  const phone = usePhoneScreen();
  return (
    <nav className={phone ? 'activity-bar activity-bar-bottom' : 'activity-bar'} aria-label="Views">
      {viewOrder.map((name) => {
        const badged = name === 'sessions' && waitingCount > 0;
        const title = viewTitles[name];
        return (
          <button
            key={name}
            type="button"
            className="activity-item"
            title={title}
            aria-label={badged ? `${title}, ${String(waitingCount)} need you` : title}
            aria-current={name === view ? 'page' : undefined}
            onClick={() => {
              onSelect(name);
            }}
          >
            {viewIcons[name]}
            {phone && (
              <span className="activity-label" aria-hidden="true">
                {title}
              </span>
            )}
            {badged && (
              <span className="activity-badge" aria-hidden="true">
                {waitingCount}
              </span>
            )}
          </button>
        );
      })}
      {phone && onOpenPicker !== undefined && (
        <button
          type="button"
          className="activity-item"
          title="Open a card"
          aria-label="Open a card"
          onClick={onOpenPicker}
        >
          <ViewIcon>
            <circle cx="10.5" cy="10.5" r="6" />
            <path d="M15 15l5.5 5.5" />
          </ViewIcon>
          <span className="activity-label" aria-hidden="true">
            Open a card
          </span>
        </button>
      )}
    </nav>
  );
}
