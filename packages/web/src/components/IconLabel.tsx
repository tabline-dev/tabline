import type { ReactNode } from 'react';
import { LineIcon } from './LineIcon.tsx';

export const icons = {
  plus: <path d="M12 5v14M5 12h14" />,
  search: (
    <>
      <circle cx="11" cy="11" r="6" />
      <path d="m20 20-4.5-4.5" />
    </>
  ),
  layers: <path d="M12 3.5 21 8l-9 4.5L3 8Zm-9 8.3 9 4.5 9-4.5M3 15.8l9 4.5 9-4.5" />,
  folder: (
    <path d="M3.5 6.5a1.5 1.5 0 0 1 1.5-1.5h4.3l2 2.5H19a1.5 1.5 0 0 1 1.5 1.5v8.5A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5Z" />
  ),
  folderPlus: (
    <>
      <path d="M3.5 6.5a1.5 1.5 0 0 1 1.5-1.5h4.3l2 2.5H19a1.5 1.5 0 0 1 1.5 1.5v8.5A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5Z" />
      <path d="M12 10.5v5M9.5 13h5" />
    </>
  ),
  eye: (
    <>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="2.8" />
    </>
  ),
  tag: (
    <>
      <path d="M3.5 12.2V4.5a1 1 0 0 1 1-1h7.7l8.3 8.3a1 1 0 0 1 0 1.4l-7.3 7.3a1 1 0 0 1-1.4 0Z" />
      <circle cx="8" cy="8" r="1.3" />
    </>
  ),
  terminal: (
    <>
      <rect x="3" y="4.5" width="18" height="15" rx="2" />
      <path d="m7 9.5 3 2.5-3 2.5M12.5 15H17" />
    </>
  ),
  profile: (
    <>
      <circle cx="12" cy="8.5" r="3.5" />
      <path d="M5 19.5c1-3.3 3.6-5 7-5s6 1.7 7 5" />
    </>
  ),
  paperPlane: <path d="M20.5 4 3.5 11l6 2.5L12 20l8.5-16ZM9.5 13.5l5-4" />,
  back: <path d="M19 12H5m6-6-6 6 6 6" />,
  play: <path d="M8 5.5v13l10-6.5Z" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  brush: (
    <>
      <path d="M14.5 4.5 19.5 9.5 11 18l-5-5Z" />
      <path d="M6 13c-2 0-3 1.5-3 3.5V20h3.5C8.5 20 10 19 10 17" />
    </>
  ),
  bolt: <path d="M13 3 5 13.5h6L10 21l8-10.5h-6Z" />,
  power: <path d="M12 3.5v8M7 6.7a7.5 7.5 0 1 0 10 0" />,
  pause: <path d="M9 6v12M15 6v12" />,
  stop: <rect x="6.5" y="6.5" width="11" height="11" rx="1.5" />,
  globe: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.5 12h17M12 3.5c2.5 2.6 3.5 5.4 3.5 8.5s-1 5.9-3.5 8.5c-2.5-2.6-3.5-5.4-3.5-8.5s1-5.9 3.5-8.5Z" />
    </>
  ),
  swap: <path d="M7 7h11l-3-3M17 17H6l3 3" />,
  unlink: (
    <path d="m9 15-2.5 2.5a3.5 3.5 0 0 1-5-5L5 9M15 9l2.5-2.5a3.5 3.5 0 0 1 5 5L19 15M8.5 4v2.5M4 8.5h2.5M15.5 20v-2.5M20 15.5h-2.5" />
  ),
  restart: <path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4v4.5H9" />,
} as const;

export function IconLabel({
  icon,
  children,
}: {
  readonly icon: ReactNode;
  readonly children?: ReactNode;
}) {
  return (
    <>
      <LineIcon className="icon-label-icon" size={16}>
        {icon}
      </LineIcon>
      {children}
    </>
  );
}
