import type { ReactNode } from 'react';
import { allViews } from '../workbench/device-access.ts';
import { usePhoneScreen } from '../workbench/use-screen.ts';
import type { ViewName } from '../workbench/view.ts';
import { ActivityIcon } from './ActivityIcon.tsx';

const viewIcons: Readonly<Record<ViewName, ReactNode>> = {
  dashboard: (
    <ActivityIcon>
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
    </ActivityIcon>
  ),
  sessions: (
    <ActivityIcon>
      <rect x="2.5" y="4" width="19" height="16" rx="2" />
      <path d="M6.5 9.5l3 2.5-3 2.5" />
      <path d="M12 15h5" />
    </ActivityIcon>
  ),
  remote: (
    <ActivityIcon>
      <rect x="2.5" y="4" width="19" height="12.5" rx="2" />
      <path d="M8.5 20h7M12 16.5V20" />
      <path d="m6.5 8 2.5 2.25-2.5 2.25M17.5 8 15 10.25l2.5 2.25" />
    </ActivityIcon>
  ),
  settings: (
    <ActivityIcon>
      <path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1" />
      <circle cx="15" cy="6" r="2" />
      <circle cx="9" cy="12" r="2" />
      <circle cx="17" cy="18" r="2" />
    </ActivityIcon>
  ),
  profile: (
    <ActivityIcon>
      <circle cx="12" cy="8.5" r="3.5" />
      <path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5" />
    </ActivityIcon>
  ),
};

const viewTitles: Readonly<Record<ViewName, string>> = {
  dashboard: 'Dashboard',
  sessions: 'Sessions',
  remote: 'Remote',
  settings: 'Settings',
  profile: 'Profile',
};

export interface ActivityBarProps {
  readonly view: ViewName;
  readonly waitingCount: number;
  readonly onSelect: (view: ViewName) => void;
  readonly onOpenPicker?: () => void;
  readonly views?: readonly ViewName[];
  readonly onSignOut?: (() => void) | null;
}

function ProfileAvatar() {
  return (
    <span className="activity-avatar" aria-hidden="true">
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="9" r="3.5" />
        <path d="M5.5 20c.8-3.3 3.3-5 6.5-5s5.7 1.7 6.5 5" />
      </svg>
    </span>
  );
}

function SignOutButton({ onSignOut }: { readonly onSignOut: () => void }) {
  return (
    <button
      type="button"
      className="activity-item side-nav-item activity-sign-out"
      title="Sign out"
      aria-label="Sign out"
      onClick={onSignOut}
    >
      <ActivityIcon>
        <path d="M14 4.5h3.5a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H14" />
        <path d="M10 8l-4 4 4 4" />
        <path d="M6 12h9.5" />
      </ActivityIcon>
    </button>
  );
}

export function ActivityBar({
  view,
  waitingCount,
  onSelect,
  onOpenPicker,
  views = allViews,
  onSignOut = null,
}: ActivityBarProps) {
  const phone = usePhoneScreen();
  const viewButton = (name: ViewName) => {
    const badged = name === 'sessions' && waitingCount > 0;
    const title = viewTitles[name];
    const current = name === view;
    const avatar = !phone && name === 'profile';
    const className = avatar
      ? `activity-item activity-profile${current ? ' activity-profile-current' : ''}`
      : `activity-item side-nav-item${current ? ' side-nav-item-current' : ''}`;
    return (
      <button
        key={name}
        type="button"
        data-tour={`activity-${name}`}
        className={className}
        title={title}
        aria-label={badged ? `${title}, ${String(waitingCount)} need you` : title}
        aria-current={current ? 'page' : undefined}
        onClick={() => {
          onSelect(name);
        }}
      >
        {avatar ? <ProfileAvatar /> : viewIcons[name]}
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
  };
  if (!phone) {
    return (
      <nav className="activity-bar" aria-label="Views">
        <div className="activity-views">
          {views.filter((name) => name !== 'profile').map(viewButton)}
        </div>
        <div className="activity-account">
          {views.includes('profile') && viewButton('profile')}
          {onSignOut !== null && <SignOutButton onSignOut={onSignOut} />}
        </div>
      </nav>
    );
  }
  return (
    <nav className="activity-bar activity-bar-bottom" aria-label="Views">
      {views.map(viewButton)}
      {onOpenPicker !== undefined && (
        <button
          type="button"
          className="activity-item side-nav-item"
          data-tour="activity-open"
          title="Open a card"
          aria-label="Open a card"
          onClick={onOpenPicker}
        >
          <ActivityIcon>
            <circle cx="10.5" cy="10.5" r="6" />
            <path d="M15 15l5.5 5.5" />
          </ActivityIcon>
          <span className="activity-label" aria-hidden="true">
            Open
          </span>
        </button>
      )}
      {onSignOut !== null && <SignOutButton onSignOut={onSignOut} />}
    </nav>
  );
}
