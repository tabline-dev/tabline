import { fileSizeText } from '@tracker/core/types';
import { useContext, useEffect, useRef, useState } from 'react';
import { fetchSessionFile } from '../api/client.ts';
import { copyImage, copyText } from '../workbench/copy-to-clipboard.ts';
import { OpensFilesContext } from '../workbench/device-access.ts';
import { docxPreviewOf } from '../workbench/docx-preview.ts';
import {
  blobTypeOf,
  type FilePreviewKind,
  formattedJson,
  previewKindOf,
  usesScripts,
} from '../workbench/file-preview.ts';
import { markdownPreviewOf } from '../workbench/markdown-preview.ts';
import { type TablePreview, tablePreviewOf } from '../workbench/table-preview.ts';
import { useFileActions } from '../workbench/use-file-actions.ts';
import { useModalPicker } from '../workbench/use-modal-picker.ts';
import { usePhoneScreen } from '../workbench/use-screen.ts';
import { useSwipeDismiss } from '../workbench/use-swipe-dismiss.ts';
import {
  CloseIcon,
  CopiedIcon,
  CopyIcon,
  DownloadIcon,
  OpenOnComputerIcon,
  SourceIcon,
} from './FileActionIcons.tsx';
import { ZoomableImage } from './ZoomableImage.tsx';

export interface PreviewedFile {
  readonly id: number;
  readonly name: string;
  readonly size: number | null;
}

type PreviewContent =
  | { readonly status: 'loading' }
  | { readonly status: 'failed' }
  | { readonly status: 'none' }
  | { readonly status: 'text'; readonly text: string }
  | { readonly status: 'markdown'; readonly text: string; readonly fragment: DocumentFragment }
  | { readonly status: 'html'; readonly text: string }
  | { readonly status: 'table'; readonly text: string; readonly table: TablePreview }
  | { readonly status: 'json'; readonly text: string; readonly formatted: string }
  | { readonly status: 'image'; readonly url: string }
  | { readonly status: 'pdf'; readonly url: string }
  | { readonly status: 'document'; readonly fragment: DocumentFragment };

type ShownKind = Exclude<FilePreviewKind, 'none'>;

async function contentOf(
  file: PreviewedFile,
  kind: ShownKind,
  keepUrl: (url: string) => void,
): Promise<PreviewContent> {
  const blob = await fetchSessionFile(file.id);
  if (kind === 'text' || kind === 'html') return { status: kind, text: await blob.text() };
  if (kind === 'markdown') {
    const text = await blob.text();
    return { status: kind, text, fragment: await markdownPreviewOf(text) };
  }
  if (kind === 'table') {
    const text = await blob.text();
    return { status: kind, text, table: tablePreviewOf(text, file.name) };
  }
  if (kind === 'json') {
    const text = await blob.text();
    return { status: kind, text, formatted: formattedJson(text) };
  }
  if (kind === 'docx') {
    const preview = await docxPreviewOf(blob);
    for (const url of preview.imageUrls) keepUrl(url);
    return { status: 'document', fragment: preview.fragment };
  }
  const url = URL.createObjectURL(new Blob([blob], { type: blobTypeOf(file.name) }));
  keepUrl(url);
  return { status: kind, url };
}

function usePreviewContent(file: PreviewedFile): PreviewContent {
  const kind = previewKindOf(file.name, file.size);
  const [content, setContent] = useState<PreviewContent>(
    kind === 'none' ? { status: 'none' } : { status: 'loading' },
  );
  const { id, name, size } = file;
  useEffect(() => {
    if (kind === 'none') return;
    let open = true;
    const urls: string[] = [];
    const keepUrl = (url: string) => {
      if (open) urls.push(url);
      else URL.revokeObjectURL(url);
    };
    contentOf({ id, name, size }, kind, keepUrl).then(
      (loaded) => {
        if (open) setContent(loaded);
      },
      () => {
        if (open) setContent({ status: 'failed' });
      },
    );
    return () => {
      open = false;
      for (const url of urls) URL.revokeObjectURL(url);
    };
  }, [id, name, size, kind]);
  return content;
}

function ConvertedDocument({ fragment }: { readonly fragment: DocumentFragment }) {
  const holder = useRef<HTMLDivElement>(null);
  useEffect(() => {
    holder.current?.replaceChildren(fragment.cloneNode(true));
  }, [fragment]);
  return <div ref={holder} className="file-preview-document" />;
}

function HtmlPage({ html, name }: { readonly html: string; readonly name: string }) {
  const opensFiles = useContext(OpensFilesContext);
  return (
    <>
      {usesScripts(html) && (
        <p className="muted file-preview-limit">
          {`Scripts are off in this preview. ${opensFiles ? 'Open' : 'Download'} the file to see the whole page.`}
        </p>
      )}
      <iframe
        className="file-preview-frame file-preview-page"
        sandbox=""
        srcDoc={html}
        title={name}
      />
    </>
  );
}

const keyed = <Value,>(values: readonly Value[]) =>
  values.map((value, index) => ({ key: String(index), value }));

function DataTable({ table }: { readonly table: TablePreview }) {
  return (
    <div className="file-preview-document">
      {table.hiddenRowCount > 0 && (
        <p className="muted">
          {`Showing the first ${String(table.rows.length)} rows, ${String(table.hiddenRowCount)} more in the file.`}
        </p>
      )}
      <table>
        <thead>
          <tr>
            {keyed(table.header).map((cell) => (
              <th key={cell.key}>{cell.value}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {keyed(table.rows).map((row) => (
            <tr key={row.key}>
              {keyed(row.value).map((cell) => (
                <td key={cell.key}>{cell.value}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PreviewBody({
  content,
  name,
  showsSource,
}: {
  readonly content: PreviewContent;
  readonly showsSource: boolean;
  readonly name: string;
}) {
  if (showsSource && 'text' in content) {
    return <pre className="file-preview-text">{content.text}</pre>;
  }
  switch (content.status) {
    case 'loading':
      return <p className="muted file-preview-note">Opening…</p>;
    case 'failed':
      return (
        <p role="alert" className="error file-preview-note">
          Could not open the file
        </p>
      );
    case 'none':
      return <p className="muted file-preview-note">No preview for this file</p>;
    case 'text':
      return <pre className="file-preview-text">{content.text}</pre>;
    case 'image':
      return <ZoomableImage url={content.url} name={name} />;
    case 'pdf':
      return <iframe className="file-preview-frame" src={content.url} title={name} />;
    case 'html':
      return <HtmlPage html={content.text} name={name} />;
    case 'table':
      return <DataTable table={content.table} />;
    case 'json':
      return <pre className="file-preview-text">{content.formatted}</pre>;
    case 'markdown':
    case 'document':
      return <ConvertedDocument fragment={content.fragment} />;
  }
}

type CopyOutcome = 'copied' | 'failed';

const copyOutcomeShownMs = 2000;

const copyTitles: Readonly<Record<CopyOutcome, string>> = {
  copied: 'Copied',
  failed: 'Could not copy',
};

function copyOf(content: PreviewContent, shownText: () => string): (() => Promise<void>) | null {
  if ('text' in content) return () => copyText(content.text);
  if (content.status === 'image') return () => copyImage(content.url);
  if (content.status === 'document') return () => copyText(shownText());
  return null;
}

function CopyButton({
  content,
  shownText,
}: {
  readonly content: PreviewContent;
  readonly shownText: () => string;
}) {
  const [outcome, setOutcome] = useState<CopyOutcome | null>(null);
  useEffect(() => {
    if (outcome === null) return;
    const timer = setTimeout(() => {
      setOutcome(null);
    }, copyOutcomeShownMs);
    return () => {
      clearTimeout(timer);
    };
  }, [outcome]);
  const copy = copyOf(content, shownText);
  if (copy === null) return null;
  const copyAndReport = async () => {
    try {
      await copy();
      setOutcome('copied');
    } catch {
      setOutcome('failed');
    }
  };
  return (
    <>
      <span role="status" className={outcome === 'failed' ? 'error' : 'visually-hidden'}>
        {outcome === null ? '' : copyTitles[outcome]}
      </span>
      <button
        type="button"
        aria-label="Copy"
        title={outcome === null ? 'Copy the contents' : copyTitles[outcome]}
        data-outcome={outcome ?? undefined}
        onClick={() => {
          void copyAndReport();
        }}
      >
        {outcome === 'copied' ? <CopiedIcon /> : <CopyIcon />}
      </button>
    </>
  );
}

export function FilePreview({
  file,
  onClose,
}: {
  readonly file: PreviewedFile;
  readonly onClose: () => void;
}) {
  const { dialogProps } = useModalPicker(onClose);
  const phone = usePhoneScreen();
  const swipeDismiss = useSwipeDismiss(onClose);
  const content = usePreviewContent(file);
  const [showsSource, setShowsSource] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const hasSource = 'text' in content && content.status !== 'text';
  const shownStatus = showsSource && hasSource ? 'text' : content.status;
  const { failure, download, openOnComputer } = useFileActions(file.id);
  return (
    <dialog
      {...dialogProps}
      onKeyDown={(event) => {
        dialogProps.onKeyDown(event);
        event.stopPropagation();
      }}
      className={`file-preview${phone ? ' file-preview-sheet' : ''}`}
      aria-label={file.name}
    >
      {phone && (
        <div className="file-preview-grip" {...swipeDismiss}>
          <span className="file-preview-handle" aria-hidden="true" />
        </div>
      )}
      <header className="file-preview-header">
        <div className="file-preview-heading">
          <h2 className="file-preview-name">{file.name}</h2>
          {file.size !== null && (
            <span className="file-preview-size">{fileSizeText(file.size)}</span>
          )}
          {failure !== null && <span className="session-file-failed">{failure}</span>}
        </div>
        <div className="file-preview-tools">
          {hasSource && (
            <button
              type="button"
              aria-label="Source"
              title={showsSource ? 'Show the file rendered' : 'Show the text of the file'}
              aria-pressed={showsSource}
              onClick={() => {
                setShowsSource(!showsSource);
              }}
            >
              <SourceIcon />
            </button>
          )}
          <CopyButton content={content} shownText={() => body.current?.innerText ?? ''} />
          {openOnComputer !== null && (
            <button
              type="button"
              aria-label="Open"
              title="Open on this computer, in its own program"
              onClick={openOnComputer}
            >
              <OpenOnComputerIcon />
            </button>
          )}
          <button type="button" aria-label="Download" title="Download" onClick={download}>
            <DownloadIcon />
          </button>
          <button type="button" aria-label="Close" title="Close" onClick={onClose}>
            <CloseIcon />
          </button>
        </div>
      </header>
      <div ref={body} className={`file-preview-body file-preview-body-${shownStatus}`}>
        <PreviewBody content={content} name={file.name} showsSource={showsSource} />
      </div>
    </dialog>
  );
}
