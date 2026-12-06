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
import { usePhoneScreen } from '../workbench/use-screen.ts';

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

function FileIcon() {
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
}

export function PendingUploadList({ uploads, notice, onRemove }: PendingUploadListProps) {
  return (
    <>
      {uploads.length > 0 && (
        <ul className="pending-uploads" aria-label="Files to attach">
          {uploads.map((entry) => {
            const percent = Math.round(entry.progress * 100);
            return (
              <li
                key={entry.key}
                className={`pending-upload${entry.error === null ? '' : ' pending-upload-failed'}`}
              >
                <span className="pending-upload-name">{entry.name}</span>
                <span className="pending-upload-size">{fileSizeText(entry.size)}</span>
                {entry.error !== null && (
                  <span className="pending-upload-error">{entry.error}</span>
                )}
                {entry.error === null && entry.attachment === null && (
                  <span
                    className="pending-upload-progress"
                    role="progressbar"
                    aria-label={`Uploading ${entry.name}`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={percent}
                  >
                    <span className="pending-upload-bar" style={{ width: `${String(percent)}%` }} />
                  </span>
                )}
                <button
                  type="button"
                  className="pending-upload-remove"
                  aria-label={`Remove ${entry.name}`}
                  onClick={() => {
                    onRemove(entry.key);
                  }}
                >
                  ×
                </button>
              </li>
            );
          })}
        </ul>
      )}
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
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = attachment.name;
    link.click();
    setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 60_000);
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
  if (failed || undecodable) return <FileChip attachment={attachment} />;
  if (url === null) {
    return (
      <span className="attachment-thumbnail attachment-thumbnail-loading" aria-hidden="true" />
    );
  }
  return (
    <a
      className="attachment-thumbnail"
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      title={attachment.name}
    >
      <img
        src={url}
        alt={attachment.name}
        onError={() => {
          setUndecodable(true);
        }}
      />
    </a>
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
