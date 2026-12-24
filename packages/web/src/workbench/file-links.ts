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

export interface FileMention {
  readonly offset: number;
  readonly text: string;
}

export const pathPattern = /[^\s"'`«»“”()[\]{}<>|│,;=]+/gu;
const positionAndPunctuation = /(?::\d+(?:[:-]\d+)?)?[.:!?…]*$/u;

export function mentionIn(text: string): FileMention {
  const offset = text.startsWith('@') ? 1 : 0;
  return { offset, text: text.slice(offset).replace(positionAndPunctuation, '') };
}

export interface FileTextSegment {
  readonly text: string;
  readonly file: LinkedFile | null;
}

export function fileTextSegments(text: string, find: FindFile): FileTextSegment[] {
  const segments: FileTextSegment[] = [];
  let offset = 0;
  for (const match of text.matchAll(pathPattern)) {
    const mention = mentionIn(match[0]);
    const file = find(mention.text);
    if (file === null) continue;
    const start = match.index + mention.offset;
    if (start > offset) segments.push({ text: text.slice(offset, start), file: null });
    segments.push({ text: mention.text, file });
    offset = start + mention.text.length;
  }
  if (offset < text.length) segments.push({ text: text.slice(offset), file: null });
  return segments;
}
