import type { ReactNode } from 'react';

export function LineIcon({
  className,
  size = 20,
  children,
}: {
  readonly className: string;
  readonly size?: number;
  readonly children: ReactNode;
}) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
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
