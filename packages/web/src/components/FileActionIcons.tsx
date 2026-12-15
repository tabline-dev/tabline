import { LineIcon } from './LineIcon.tsx';

const iconSize = 16;

export function OpenOnComputerIcon() {
  return (
    <LineIcon className="file-action-icon" size={iconSize}>
      <path d="M14 4h6v6" />
      <path d="m20 4-9 9" />
      <path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
    </LineIcon>
  );
}

export function DownloadIcon() {
  return (
    <LineIcon className="file-action-icon" size={iconSize}>
      <path d="M12 4v11" />
      <path d="m7 10 5 5 5-5" />
      <path d="M5 20h14" />
    </LineIcon>
  );
}

export function SourceIcon() {
  return (
    <LineIcon className="file-action-icon" size={iconSize}>
      <path d="m8 7-5 5 5 5M16 7l5 5-5 5M13.5 5l-3 14" />
    </LineIcon>
  );
}

export function CopyIcon() {
  return (
    <LineIcon className="file-action-icon" size={iconSize}>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1" />
    </LineIcon>
  );
}

export function CopiedIcon() {
  return (
    <LineIcon className="file-action-icon" size={iconSize}>
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </LineIcon>
  );
}

export function CloseIcon() {
  return (
    <LineIcon className="file-action-icon" size={iconSize}>
      <path d="m6 6 12 12M18 6 6 18" />
    </LineIcon>
  );
}
