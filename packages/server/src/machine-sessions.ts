import type { Dirent } from 'node:fs';
import { constants } from 'node:fs';
import { type FileHandle, lstat, open, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import {
  type SessionTitle,
  summarizeTranscript,
  transcriptFolderSearchBytes,
  transcriptHeadBytes,
  transcriptTailStart,
  wholeHeadText,
  wholeTailText,
} from '@tracker/core';

export interface MachineTranscript {
  readonly id: string;
  readonly cwd: string;
  readonly title: SessionTitle | null;
  readonly firstPrompt: string | null;
  readonly modifiedAt: string;
}

export interface MachineScan {
  readonly transcripts: readonly MachineTranscript[];
  readonly complete: boolean;
}

export interface MachineSessionScanner {
  readonly scan: (waitMs: number) => Promise<MachineScan>;
  readonly find: (sessionId: string) => Promise<MachineTranscript | null>;
}

interface CachedTranscript {
  readonly modifiedMs: number;
  readonly size: number;
  readonly transcript: MachineTranscript | null;
}

const transcriptName = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/;
const defaultConcurrency = 16;

export function createMachineSessionScanner(
  projectsFolder: string,
  concurrency = defaultConcurrency,
): MachineSessionScanner {
  const cache = new Map<string, CachedTranscript>();
  let running: Promise<void> | null = null;

  const readCached = async (path: string, id: string): Promise<MachineTranscript | null> => {
    const facts = await lstat(path);
    if (!facts.isFile()) return null;
    const cached = cache.get(path);
    if (cached?.modifiedMs === facts.mtimeMs && cached.size === facts.size) {
      return cached.transcript;
    }
    const transcript = await readTranscript(path, id, facts.mtime);
    cache.set(path, { modifiedMs: facts.mtimeMs, size: facts.size, transcript });
    return transcript;
  };

  const scanAll = async () => {
    const paths = await listTranscriptPaths(projectsFolder);
    await eachWithLimit([...paths], concurrency, async ([path, id]) => {
      try {
        await readCached(path, id);
      } catch {
        cache.delete(path);
      }
    });
    for (const path of cache.keys()) if (!paths.has(path)) cache.delete(path);
  };

  const transcriptsInCache = () =>
    [...cache.values()]
      .map((entry) => entry.transcript)
      .filter((transcript) => transcript !== null);

  return {
    scan: async (waitMs) => {
      running ??= scanAll().finally(() => {
        running = null;
      });
      const complete = await finishesWithin(running, waitMs);
      return { transcripts: transcriptsInCache(), complete };
    },
    find: async (sessionId) => {
      for (const folder of await projectFolders(projectsFolder)) {
        const path = join(folder, `${sessionId}.jsonl`);
        try {
          return await readCached(path, sessionId);
        } catch {}
      }
      return null;
    },
  };
}

async function finishesWithin(work: Promise<void>, waitMs: number): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => {
      resolve(false);
    }, waitMs);
  });
  try {
    return await Promise.race([work.then(() => true), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function entriesOf(folder: string): Promise<Dirent[]> {
  try {
    return await readdir(folder, { withFileTypes: true });
  } catch {
    return [];
  }
}

async function projectFolders(projectsFolder: string): Promise<string[]> {
  return (await entriesOf(projectsFolder))
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(projectsFolder, entry.name));
}

async function listTranscriptPaths(projectsFolder: string): Promise<Map<string, string>> {
  const paths = new Map<string, string>();
  for (const folder of await projectFolders(projectsFolder)) {
    for (const entry of await entriesOf(folder)) {
      const id = entry.isFile() ? transcriptName.exec(entry.name)?.[1] : undefined;
      if (id !== undefined) paths.set(join(folder, entry.name), id);
    }
  }
  return paths;
}

async function eachWithLimit<T>(
  items: readonly T[],
  limit: number,
  work: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const item = items[next] as T;
      next += 1;
      await work(item);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

async function readPart(handle: FileHandle, start: number, length: number): Promise<Buffer> {
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await handle.read(buffer, 0, length, start);
  return buffer.subarray(0, bytesRead);
}

async function readTranscript(
  path: string,
  id: string,
  modified: Date,
): Promise<MachineTranscript | null> {
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const { size } = await handle.stat();
    const readHead = async (limit: number) => {
      const length = Math.min(size, limit);
      return wholeHeadText(await readPart(handle, 0, length), size > length);
    };
    const tailStart = transcriptTailStart(size);
    const tail = wholeTailText(await readPart(handle, tailStart, size - tailStart), tailStart);
    let summary = summarizeTranscript(await readHead(transcriptHeadBytes), tail);
    if (summary.cwd === null && size > transcriptHeadBytes) {
      summary = summarizeTranscript(await readHead(transcriptFolderSearchBytes), tail);
    }
    const { cwd, title, firstPrompt } = summary;
    if (cwd === null) return null;
    return { id, cwd, title, firstPrompt, modifiedAt: modified.toISOString() };
  } finally {
    await handle.close();
  }
}
