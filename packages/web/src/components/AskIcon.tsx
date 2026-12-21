import { LineIcon } from './LineIcon.tsx';

export function AskIcon({
  className,
  size,
}: {
  readonly className: string;
  readonly size: number;
}) {
  return (
    <LineIcon className={className} size={size}>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.4M12 17h.01" />
    </LineIcon>
  );
}
