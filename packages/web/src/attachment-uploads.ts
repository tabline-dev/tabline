import {
  type Attachment,
  attachmentSizeLimit,
  attachmentsPerEntryLimit,
} from '@tracker/core/types';
import { useEffect, useRef, useState } from 'react';
import type { RunningUpload } from './api/client.ts';

export type UploadFile = (file: File, onProgress: (fraction: number) => void) => RunningUpload;

export interface PendingUpload {
  readonly key: number;
  readonly name: string;
  readonly size: number;
  readonly progress: number;
  readonly attachment: Attachment | null;
  readonly error: string | null;
}

export interface PendingUploads {
  readonly uploads: readonly PendingUpload[];
  readonly notice: string | null;
  readonly attachmentIds: readonly number[];
  readonly canSave: (text: string) => boolean;
  readonly blockedReason: string | null;
  readonly add: (files: readonly File[]) => void;
  readonly remove: (key: number) => void;
  readonly take: () => readonly PendingUpload[];
  readonly restore: (taken: readonly PendingUpload[]) => void;
}

export const tooManyFilesNotice = `A note or step holds at most ${String(attachmentsPerEntryLimit)} files`;
export const tooLargeError = 'Larger than 25 MB';

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'The upload failed';
}

export function usePendingUploads(upload: UploadFile | undefined): PendingUploads {
  const [uploads, setUploads] = useState<readonly PendingUpload[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const shown = useRef<readonly PendingUpload[]>([]);
  const running = useRef(new Map<number, RunningUpload>());
  const nextKey = useRef(1);
  useEffect(() => {
    const started = running.current;
    return () => {
      for (const ongoing of started.values()) ongoing.abort();
      started.clear();
    };
  }, []);
  const change = (next: (list: readonly PendingUpload[]) => readonly PendingUpload[]) => {
    shown.current = next(shown.current);
    setUploads(shown.current);
  };
  const update = (key: number, changes: Partial<PendingUpload>) => {
    change((list) => list.map((entry) => (entry.key === key ? { ...entry, ...changes } : entry)));
  };
  const start = (file: File): PendingUpload => {
    const key = nextKey.current;
    nextKey.current += 1;
    const entry = { key, name: file.name, size: file.size, progress: 0, attachment: null };
    if (upload === undefined) return { ...entry, error: 'Uploads are not available here' };
    if (file.size > attachmentSizeLimit) return { ...entry, error: tooLargeError };
    const ongoing = upload(file, (progress) => {
      update(key, { progress });
    });
    running.current.set(key, ongoing);
    ongoing.done.then(
      (attachment) => {
        running.current.delete(key);
        update(key, { attachment, progress: 1 });
      },
      (error: unknown) => {
        running.current.delete(key);
        update(key, { error: messageOf(error) });
      },
    );
    return { ...entry, error: null };
  };
  const add = (files: readonly File[]) => {
    const room = attachmentsPerEntryLimit - shown.current.length;
    setNotice(files.length > room ? tooManyFilesNotice : null);
    const accepted = files.slice(0, Math.max(room, 0));
    if (accepted.length === 0) return;
    const started = accepted.map(start);
    change((list) => [...list, ...started]);
  };
  const remove = (key: number) => {
    running.current.get(key)?.abort();
    running.current.delete(key);
    setNotice(null);
    change((list) => list.filter((entry) => entry.key !== key));
  };
  const take = () => {
    const taken = shown.current;
    setNotice(null);
    change(() => []);
    return taken;
  };
  const restore = (taken: readonly PendingUpload[]) => {
    change((list) => [...taken, ...list].slice(0, attachmentsPerEntryLimit));
  };
  const allUploaded = uploads.every((entry) => entry.attachment !== null);
  const blockedReason = uploads.some((entry) => entry.error !== null)
    ? 'Remove the files that failed'
    : allUploaded
      ? null
      : 'Wait for the files to upload';
  return {
    uploads,
    notice,
    attachmentIds: uploads.flatMap((entry) =>
      entry.attachment === null ? [] : [entry.attachment.id],
    ),
    canSave: (text) => allUploaded && (text.trim() !== '' || uploads.length > 0),
    blockedReason,
    add,
    remove,
    take,
    restore,
  };
}

export function filesOf(list: FileList | null | undefined): File[] {
  return list === null || list === undefined ? [] : Array.from(list);
}
