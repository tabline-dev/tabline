import type { ReactNode } from 'react';

export function ActivityIcon({ children }: { readonly children: ReactNode }) {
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
