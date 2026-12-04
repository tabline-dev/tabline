import { useEffect, useState } from 'react';
import { checkSpaceFolder } from '../api/client.ts';

export const folderCheckDelayMs = 300;

export function useFolderWillBeCreated(typed: string): boolean {
  const folder = typed.trim();
  const [missingFolder, setMissingFolder] = useState<string | null>(null);
  useEffect(() => {
    if (folder === '') return;
    let cancelled = false;
    const timer = setTimeout(() => {
      checkSpaceFolder(folder).then(
        (check) => {
          if (!cancelled) setMissingFolder(check.exists ? null : folder);
        },
        () => {
          if (!cancelled) setMissingFolder(null);
        },
      );
    }, folderCheckDelayMs);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [folder]);
  return folder !== '' && missingFolder === folder;
}
