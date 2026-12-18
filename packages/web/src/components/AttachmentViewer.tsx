import { type Attachment, fileSizeText } from '@tracker/core/types';
import { useState } from 'react';
import { saveBlob } from '../save-blob.ts';
import { useModalPicker } from '../workbench/use-modal-picker.ts';
import { usePhoneScreen } from '../workbench/use-screen.ts';
import { useSwipeDismiss } from '../workbench/use-swipe-dismiss.ts';
import { CloseIcon, DownloadIcon } from './FileActionIcons.tsx';
import { ZoomableImage } from './ZoomableImage.tsx';

export function AttachmentViewer({
  attachment,
  url,
  onClose,
}: {
  readonly attachment: Attachment;
  readonly url: string;
  readonly onClose: () => void;
}) {
  const { dialogProps } = useModalPicker(onClose);
  const phone = usePhoneScreen();
  const swipeDismiss = useSwipeDismiss(onClose);
  const [failure, setFailure] = useState<string | null>(null);
  const download = () => {
    setFailure(null);
    fetch(url)
      .then((response) => response.blob())
      .then((blob) => {
        saveBlob(blob, attachment.name);
      })
      .catch(() => {
        setFailure('The download failed; try again');
      });
  };
  return (
    <dialog
      {...dialogProps}
      onKeyDown={(event) => {
        dialogProps.onKeyDown(event);
        event.stopPropagation();
      }}
      className={`file-preview${phone ? ' file-preview-sheet' : ''}`}
      aria-label={attachment.name}
    >
      {phone && (
        <div className="file-preview-grip" {...swipeDismiss}>
          <span className="file-preview-handle" aria-hidden="true" />
        </div>
      )}
      <header className="file-preview-header">
        <div className="file-preview-heading">
          <h2 className="file-preview-name">{attachment.name}</h2>
          <span className="file-preview-size">{fileSizeText(attachment.size)}</span>
          {failure !== null && <span className="session-file-failed">{failure}</span>}
        </div>
        <div className="file-preview-tools">
          <button type="button" aria-label="Download" title="Download" onClick={download}>
            <DownloadIcon />
          </button>
          <button type="button" aria-label="Close" title="Close" onClick={onClose}>
            <CloseIcon />
          </button>
        </div>
      </header>
      <div className="file-preview-body file-preview-body-image">
        <ZoomableImage url={url} name={attachment.name} />
      </div>
    </dialog>
  );
}
