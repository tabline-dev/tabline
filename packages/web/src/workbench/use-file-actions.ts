import { useContext, useState } from 'react';
import { ApiError, downloadSessionFile, openSessionFile } from '../api/client.ts';
import { OpensFilesContext } from './device-access.ts';

export interface FileActions {
  readonly failure: string | null;
  readonly download: () => void;
  readonly openOnComputer: (() => void) | null;
}

export function useFileActions(fileId: number): FileActions {
  const opensFiles = useContext(OpensFilesContext);
  const [failure, setFailure] = useState<string | null>(null);
  return {
    failure,
    download: () => {
      setFailure(null);
      downloadSessionFile(fileId).catch(() => {
        setFailure('The download failed');
      });
    },
    openOnComputer: opensFiles
      ? () => {
          setFailure(null);
          openSessionFile(fileId).catch((error: unknown) => {
            setFailure(error instanceof ApiError ? error.message : 'Could not open the file');
          });
        }
      : null,
  };
}
