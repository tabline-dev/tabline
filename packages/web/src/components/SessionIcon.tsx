import { sessionImageIconHash } from '@tracker/core/types';
import { useSessionIconImage } from '../workbench/session-icon-images.ts';

const photoClassName = 'session-icon session-icon-image';

export function SessionPhoto({
  contentHash,
  label = null,
}: {
  readonly contentHash: string;
  readonly label?: string | null;
}) {
  const url = useSessionIconImage(contentHash);
  if (url === null) return <span className={photoClassName} aria-hidden="true" />;
  if (label !== null) return <img className={photoClassName} src={url} alt={label} />;
  return <img className={photoClassName} src={url} alt="" aria-hidden="true" />;
}

export function SessionIcon({ icon }: { readonly icon: string | null }) {
  if (icon === null) return null;
  const contentHash = sessionImageIconHash(icon);
  if (contentHash !== null) return <SessionPhoto contentHash={contentHash} />;
  return (
    <span className="session-icon" aria-hidden="true">
      {icon}
    </span>
  );
}
