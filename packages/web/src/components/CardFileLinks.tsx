import type { CardFileEntry } from '@tracker/core/types';
import { type ReactNode, useMemo, useState } from 'react';
import { listCardFiles } from '../api/client.ts';
import { useLive } from '../api/use-live.ts';
import { type FileLinks, fileFinderOf, type LinkedFile } from '../workbench/file-links.ts';
import { FilePreview } from './FilePreview.tsx';

const noFiles: readonly CardFileEntry[] = [];

export interface CardFileLinks {
  readonly links: FileLinks;
  readonly preview: ReactNode;
}

export function useCardFileLinks(cardId: number, place: string, active: boolean): CardFileLinks {
  const files = useLive(`files:${place}:${String(cardId)}:${String(active)}`, () =>
    active ? listCardFiles(cardId) : Promise.resolve(noFiles),
  );
  const known = files.status === 'ready' ? files.value : noFiles;
  const [opened, setOpened] = useState<LinkedFile | null>(null);
  const links = useMemo(() => ({ find: fileFinderOf(known), open: setOpened }), [known]);
  const preview =
    opened === null ? null : (
      <FilePreview
        key={opened.id}
        file={opened}
        onClose={() => {
          setOpened(null);
        }}
      />
    );
  return { links, preview };
}
