import type { CardFileEntry } from '@tracker/core/types';
import { useMemo, useState } from 'react';
import { listCardFiles } from '../api/client.ts';
import { useLive } from '../api/use-live.ts';
import { fileFinderOf, type LinkedFile } from '../workbench/file-links.ts';
import { FilePreview } from './FilePreview.tsx';
import { TerminalView, type TerminalViewProps } from './TerminalView.tsx';

const noFiles: readonly CardFileEntry[] = [];

export function TerminalWithFiles({
  cardId,
  visible,
  ...terminal
}: Omit<TerminalViewProps, 'files'> & {
  readonly cardId: number;
  readonly visible: boolean;
}) {
  const files = useLive(`files:terminal:${String(cardId)}:${String(visible)}`, () =>
    visible ? listCardFiles(cardId) : Promise.resolve(noFiles),
  );
  const known = files.status === 'ready' ? files.value : noFiles;
  const [opened, setOpened] = useState<LinkedFile | null>(null);
  const links = useMemo(() => ({ find: fileFinderOf(known), open: setOpened }), [known]);
  return (
    <>
      <TerminalView {...terminal} files={links} />
      {opened !== null && (
        <FilePreview
          key={opened.id}
          file={opened}
          onClose={() => {
            setOpened(null);
          }}
        />
      )}
    </>
  );
}
