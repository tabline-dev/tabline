import type { SessionFileEntry } from '@tracker/core/types';

export type LinkedFile = Pick<SessionFileEntry, 'id' | 'name' | 'dir' | 'path' | 'size' | 'exists'>;

export type FindFile = (mention: string) => LinkedFile | null;

export interface FileLinks {
  readonly find: FindFile;
  readonly open: (file: LinkedFile) => void;
}

const looksLikeFile = /\/|\.[\p{L}\p{N}]+$/u;

function nameIn(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

export function filePlaceOf({ dir, name }: LinkedFile): string {
  return dir === '' ? name : `${dir}/${name}`;
}

export function fileFinderOf(files: readonly LinkedFile[]): FindFile {
  const byName = new Map<string, LinkedFile[]>();
  for (const file of files) {
    if (!file.exists) continue;
    const namesakes = byName.get(file.name);
    if (namesakes === undefined) byName.set(file.name, [file]);
    else namesakes.push(file);
  }
  return (mention) => {
    if (!looksLikeFile.test(mention)) return null;
    const namesakes = byName.get(nameIn(mention));
    if (namesakes === undefined) return null;
    if (mention.startsWith('/')) return namesakes.find(({ path }) => path === mention) ?? null;
    const relative = mention.replace(/^(?:~|\.)\//u, '');
    return (
      namesakes.find((file) => filePlaceOf(file) === relative) ??
      namesakes.find(({ path }) => path.endsWith(`/${relative}`)) ??
      null
    );
  };
}
