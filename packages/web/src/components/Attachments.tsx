import { type Attachment, fileSizeText } from '@tracker/core/types';
import {
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  useEffect,
  useRef,
  useState,
} from 'react';
import { fetchAttachment } from '../api/client.ts';
import { filesOf, type PendingUpload } from '../attachment-uploads.ts';
import { moveFocusWithin } from '../menu-focus.ts';
import { saveBlob } from '../save-blob.ts';
import { usePhoneScreen } from '../workbench/use-screen.ts';
import { AttachmentViewer } from './AttachmentViewer.tsx';

const thumbnailMimes: ReadonlySet<string> = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
]);

function PaperclipIcon() {
  return (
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
      <path d="M21 11.5 12.5 20a5 5 0 0 1-7-7l8.5-8.5a3.5 3.5 0 0 1 5 5L10.5 18a2 2 0 0 1-3-3L15 7.5" />
    </svg>
  );
}

export function FileIcon() {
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
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5" />
    </svg>
  );
}

export interface AttachableFieldProps {
  readonly onPaste: (event: ClipboardEvent<HTMLTextAreaElement>) => void;
  readonly onDragOver: (event: DragEvent<HTMLTextAreaElement>) => void;
  readonly onDrop: (event: DragEvent<HTMLTextAreaElement>) => void;
}

export function attachableFieldProps(
  onFiles: (files: readonly File[]) => void,
): AttachableFieldProps {
  return {
    onPaste: (event) => {
      const pasted = filesOf(event.clipboardData.files);
      if (pasted.length === 0) return;
      event.preventDefault();
      onFiles(pasted);
    },
    onDragOver: (event) => {
      if (Array.from(event.dataTransfer.types).includes('Files')) event.preventDefault();
    },
    onDrop: (event) => {
      const dropped = filesOf(event.dataTransfer.files);
      if (dropped.length === 0) return;
      event.preventDefault();
      onFiles(dropped);
    },
  };
}

export interface AttachButtonProps {
  readonly onFiles: (files: readonly File[]) => void;
}

export function AttachButton({ onFiles }: AttachButtonProps) {
  const phone = usePhoneScreen();
  const [menuOpen, setMenuOpen] = useState(false);
  const chooser = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const holder = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!menuOpen) return;
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && holder.current?.contains(event.target) !== true) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
    };
  }, [menuOpen]);
  const take = (input: HTMLInputElement) => {
    onFiles(filesOf(input.files));
    input.value = '';
    setMenuOpen(false);
  };
  const keyInMenu = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setMenuOpen(false);
      return;
    }
    if (menu.current !== null && moveFocusWithin(menu.current, event.key)) event.preventDefault();
  };
  return (
    <span ref={holder} className="attach">
      <button
        type="button"
        className="compose-tool attach-button"
        aria-label={phone ? 'Attach' : 'Attach files'}
        title={phone ? 'Attach' : 'Attach files'}
        aria-haspopup={phone ? 'menu' : undefined}
        aria-expanded={phone ? menuOpen : undefined}
        onClick={() => {
          if (phone) setMenuOpen(!menuOpen);
          else chooser.current?.click();
        }}
      >
        <PaperclipIcon />
      </button>
      <input
        ref={chooser}
        type="file"
        multiple
        hidden
        aria-label="Choose files"
        onChange={(event) => {
          take(event.currentTarget);
        }}
      />
      {phone && (
        <input
          ref={camera}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          aria-label="Take a photo"
          onChange={(event) => {
            take(event.currentTarget);
          }}
        />
      )}
      {phone && menuOpen && (
        <div ref={menu} role="menu" className="attach-menu" onKeyDown={keyInMenu}>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              camera.current?.click();
            }}
          >
            Take photo
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              chooser.current?.click();
            }}
          >
            Choose file
          </button>
        </div>
      )}
    </span>
  );
}

export interface PendingUploadListProps {
  readonly uploads: readonly PendingUpload[];
  readonly notice: string | null;
  readonly onRemove: (key: number) => void;
  readonly onRetry: (key: number) => void;
}

const ringRadius = 15;
const ringLength = 2 * Math.PI * ringRadius;

function ProgressRing({ name, progress }: { readonly name: string; readonly progress: number }) {
  const percent = Math.round(progress * 100);
  return (
    <span
      className="upload-tile-ring"
      role="progressbar"
      aria-label={`Uploading ${name}`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
    >
      <svg viewBox="0 0 36 36" aria-hidden="true">
        <circle className="upload-tile-ring-track" cx="18" cy="18" r={ringRadius} />
        <circle
          className="upload-tile-ring-fill"
          cx="18"
          cy="18"
          r={ringRadius}
          strokeDasharray={ringLength}
          strokeDashoffset={ringLength * (1 - Math.max(progress, 0.04))}
        />
      </svg>
    </span>
  );
}

function RetryIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 12a9 9 0 1 0 3-6.7" />
      <path d="M3 4v5h5" />
    </svg>
  );
}

function WarningIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5v5" />
      <path d="M12 16.5h.01" />
    </svg>
  );
}

function UploadTile({
  entry,
  onRemove,
  onRetry,
}: {
  readonly entry: PendingUpload;
  readonly onRemove: (key: number) => void;
  readonly onRetry: (key: number) => void;
}) {
  const [undecodable, setUndecodable] = useState(false);
  const shownAsImage = entry.preview !== null && !undecodable;
  const uploading = entry.error === null && entry.attachment === null;
  const state =
    entry.error !== null ? ' upload-tile-failed' : uploading ? ' upload-tile-uploading' : '';
  return (
    <li
      className={`upload-tile ${shownAsImage ? 'upload-tile-image' : 'upload-tile-file'}${state}`}
      data-name={entry.name}
      title={entry.error ?? entry.name}
    >
      {shownAsImage ? (
        <img
          className="upload-tile-preview"
          src={entry.preview}
          alt={entry.name}
          onError={() => {
            setUndecodable(true);
          }}
        />
      ) : (
        <span className="upload-tile-about">
          <span className="upload-tile-icon">
            <FileIcon />
          </span>
          <span className="upload-tile-text">
            <span className="upload-tile-name">{entry.name}</span>
            <span className="upload-tile-size">{fileSizeText(entry.size)}</span>
          </span>
        </span>
      )}
      {uploading && <ProgressRing name={entry.name} progress={entry.progress} />}
      {entry.error !== null && (
        <span className="upload-tile-alert">
          {entry.retryable ? (
            <button
              type="button"
              className="upload-tile-retry"
              aria-label={`Retry ${entry.name}`}
              onClick={() => {
                onRetry(entry.key);
              }}
            >
              <RetryIcon />
            </button>
          ) : (
            <WarningIcon />
          )}
        </span>
      )}
      <button
        type="button"
        className="upload-tile-remove"
        aria-label={`Remove ${entry.name}`}
        onClick={() => {
          onRemove(entry.key);
        }}
      >
        <svg viewBox="0 0 12 12" aria-hidden="true">
          <path d="m3 3 6 6M9 3 3 9" />
        </svg>
      </button>
    </li>
  );
}

export function PendingUploadList({ uploads, notice, onRemove, onRetry }: PendingUploadListProps) {
  const failed = uploads.filter((entry) => entry.error !== null);
  return (
    <>
      {uploads.length > 0 && (
        <ul className="upload-tiles" aria-label="Files to attach">
          {uploads.map((entry) => (
            <UploadTile key={entry.key} entry={entry} onRemove={onRemove} onRetry={onRetry} />
          ))}
        </ul>
      )}
      {failed.map((entry) => (
        <p key={entry.key} className="upload-notice" role="status">
          <span className="upload-notice-name">{entry.name}</span> <span>{entry.error}</span>
        </p>
      ))}
      {notice !== null && (
        <p className="upload-notice" role="status">
          {notice}
        </p>
      )}
    </>
  );
}

function useAttachmentUrl(attachmentId: number): { url: string | null; failed: boolean } {
  const [state, setState] = useState<{ url: string | null; failed: boolean }>({
    url: null,
    failed: false,
  });
  useEffect(() => {
    let current = true;
    let url: string | null = null;
    fetchAttachment(attachmentId).then(
      (blob) => {
        url = URL.createObjectURL(blob);
        if (current) setState({ url, failed: false });
        else URL.revokeObjectURL(url);
      },
      () => {
        if (current) setState({ url: null, failed: true });
      },
    );
    return () => {
      current = false;
      if (url !== null) URL.revokeObjectURL(url);
    };
  }, [attachmentId]);
  return state;
}

function downloadAttachment(attachment: Attachment): Promise<void> {
  return fetchAttachment(attachment.id).then((blob) => {
    saveBlob(blob, attachment.name);
  });
}

function FileChip({ attachment }: { readonly attachment: Attachment }) {
  const [failed, setFailed] = useState(false);
  return (
    <button
      type="button"
      className={`attachment-file${failed ? ' attachment-file-failed' : ''}`}
      aria-label={`Download ${attachment.name}`}
      title={failed ? 'The download failed; try again' : `Download ${attachment.name}`}
      onClick={() => {
        setFailed(false);
        downloadAttachment(attachment).catch(() => {
          setFailed(true);
        });
      }}
    >
      <FileIcon />
      <span className="attachment-file-name">{attachment.name}</span>
      <span className="attachment-file-size">{fileSizeText(attachment.size)}</span>
    </button>
  );
}

function Thumbnail({ attachment }: { readonly attachment: Attachment }) {
  const { url, failed } = useAttachmentUrl(attachment.id);
  const [undecodable, setUndecodable] = useState(false);
  const [viewing, setViewing] = useState(false);
  if (failed || undecodable) return <FileChip attachment={attachment} />;
  if (url === null) {
    return (
      <span className="attachment-thumbnail attachment-thumbnail-loading" aria-hidden="true" />
    );
  }
  return (
    <>
      <button
        type="button"
        className="attachment-thumbnail"
        aria-label={`Open ${attachment.name}`}
        title={attachment.name}
        onClick={() => {
          setViewing(true);
        }}
      >
        <img
          src={url}
          alt={attachment.name}
          onError={() => {
            setUndecodable(true);
          }}
        />
      </button>
      {viewing && (
        <AttachmentViewer
          attachment={attachment}
          url={url}
          onClose={() => {
            setViewing(false);
          }}
        />
      )}
    </>
  );
}

export function AttachmentList({
  attachments,
  className = '',
}: {
  readonly attachments: readonly Attachment[];
  readonly className?: string;
}) {
  if (attachments.length === 0) return null;
  return (
    <ul className={`attachments ${className}`.trim()}>
      {attachments.map((attachment) => (
        <li key={attachment.id}>
          {thumbnailMimes.has(attachment.mime) ? (
            <Thumbnail attachment={attachment} />
          ) : (
            <FileChip attachment={attachment} />
          )}
        </li>
      ))}
    </ul>
  );
}
