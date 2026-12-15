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
  readonly file: File;
  readonly name: string;
  readonly size: number;
  readonly preview: string | null;
  readonly progress: number;
  readonly attachment: Attachment | null;
  readonly error: string | null;
  readonly retryable: boolean;
}

export interface PendingUploads {
  readonly uploads: readonly PendingUpload[];
  readonly notice: string | null;
  readonly attachmentIds: readonly number[];
  readonly canSave: (text: string) => boolean;
  readonly blockedReason: string | null;
  readonly add: (files: readonly File[]) => void;
  readonly remove: (key: number) => void;
  readonly retry: (key: number) => void;
  readonly take: () => readonly PendingUpload[];
  readonly restore: (taken: readonly PendingUpload[]) => void;
  readonly release: (taken: readonly PendingUpload[]) => void;
}

export const tooManyFilesNotice = `A note or step holds at most ${String(attachmentsPerEntryLimit)} files`;
export const tooLargeError = 'Larger than 25 MB';

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'The upload failed';
}

export function isPreviewable(file: File): boolean {
  return file.type.startsWith('image/');
}

export function usePendingUploads(
  upload: UploadFile | undefined,
  heldFileCount = 0,
): PendingUploads {
  const [uploads, setUploads] = useState<readonly PendingUpload[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const shown = useRef<readonly PendingUpload[]>([]);
  const running = useRef(new Map<number, RunningUpload>());
  const previews = useRef(new Set<string>());
  const nextKey = useRef(1);
  useEffect(() => {
    const started = running.current;
    const made = previews.current;
    return () => {
      for (const ongoing of started.values()) ongoing.abort();
      started.clear();
      for (const url of made) URL.revokeObjectURL(url);
      made.clear();
    };
  }, []);
  const change = (next: (list: readonly PendingUpload[]) => readonly PendingUpload[]) => {
    shown.current = next(shown.current);
    setUploads(shown.current);
  };
  const update = (key: number, changes: Partial<PendingUpload>) => {
    change((list) => list.map((entry) => (entry.key === key ? { ...entry, ...changes } : entry)));
  };
  const letGo = (entries: readonly PendingUpload[]) => {
    for (const { preview } of entries) {
      if (preview === null || !previews.current.delete(preview)) continue;
      URL.revokeObjectURL(preview);
    }
  };
  const send = (key: number, file: File, sendFile: UploadFile) => {
    const ongoing = sendFile(file, (progress) => {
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
        update(key, { error: messageOf(error), retryable: true });
      },
    );
  };
  const previewOf = (file: File): string | null => {
    if (!isPreviewable(file)) return null;
    const url = URL.createObjectURL(file);
    previews.current.add(url);
    return url;
  };
  const start = (file: File): PendingUpload => {
    const key = nextKey.current;
    nextKey.current += 1;
    const entry = {
      key,
      file,
      name: file.name,
      size: file.size,
      preview: previewOf(file),
      progress: 0,
      attachment: null,
      retryable: false,
    };
    if (upload === undefined) return { ...entry, error: 'Uploads are not available here' };
    if (file.size > attachmentSizeLimit) return { ...entry, error: tooLargeError };
    send(key, file, upload);
    return { ...entry, error: null };
  };
  const add = (files: readonly File[]) => {
    const room = attachmentsPerEntryLimit - heldFileCount - shown.current.length;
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
    letGo(shown.current.filter((entry) => entry.key === key));
    change((list) => list.filter((entry) => entry.key !== key));
  };
  const retry = (key: number) => {
    const failed = shown.current.find((entry) => entry.key === key);
    if (upload === undefined || failed === undefined || !failed.retryable) return;
    update(key, { error: null, retryable: false, progress: 0 });
    send(key, failed.file, upload);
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
    retry,
    take,
    restore,
    release: letGo,
  };
}

export function filesOf(list: FileList | null | undefined): File[] {
  return list === null || list === undefined ? [] : Array.from(list);
}
