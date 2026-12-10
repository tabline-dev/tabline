import { sharedFileLinksOf } from '@tracker/core/types';
import { type ReactNode, useState } from 'react';
import { downloadSessionFile } from '../api/client.ts';
import type { ReferenceLinks } from '../workbench/references.ts';
import { linkedText } from './ReferenceText.tsx';

export function NoteText({
  body,
  links,
}: {
  readonly body: string;
  readonly links: ReferenceLinks | undefined;
}): ReactNode {
  const plain = (text: string) => linkedText(text, links) ?? text;
  const shared = sharedFileLinksOf(body);
  if (shared.length === 0) return plain(body);
  const pieces: ReactNode[] = [];
  let offset = 0;
  for (const link of shared) {
    if (link.start > offset) {
      pieces.push(
        <span key={`text-${String(offset)}`}>{plain(body.slice(offset, link.start))}</span>,
      );
    }
    pieces.push(
      <SharedFileLink key={`file-${String(link.start)}`} title={link.title} fileId={link.fileId} />,
    );
    offset = link.end;
  }
  if (offset < body.length) {
    pieces.push(<span key={`text-${String(offset)}`}>{plain(body.slice(offset))}</span>);
  }
  return pieces;
}

function SharedFileLink({ title, fileId }: { readonly title: string; readonly fileId: number }) {
  const [failed, setFailed] = useState(false);
  return (
    <button
      type="button"
      className={`shared-file-link${failed ? ' shared-file-link-failed' : ''}`}
      aria-label={`Download ${title}`}
      title={failed ? 'The download failed; try again' : `Download ${title}`}
      onClick={(event) => {
        event.stopPropagation();
        setFailed(false);
        downloadSessionFile(fileId, title).catch(() => {
          setFailed(true);
        });
      }}
    >
      {title}
    </button>
  );
}
