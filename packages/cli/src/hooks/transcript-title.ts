import { closeSync, fstatSync, openSync, readSync, realpathSync } from 'node:fs';
import { join, sep } from 'node:path';
import { type SessionTitle, type SessionTitleKind, sessionTitleKinds } from '@tracker/core';

export const transcriptTailBytes = 256 * 1024;

const titleFieldOfKind: Readonly<Record<SessionTitleKind, string>> = {
  'ai-title': 'aiTitle',
  'agent-name': 'agentName',
  'custom-title': 'customTitle',
};

export function readTranscriptTitle(
  transcriptPath: string | null,
  home: string,
): SessionTitle | null {
  if (transcriptPath === null) return null;
  const tail = readTailInside(transcriptPath, join(home, '.claude', 'projects'));
  return tail === null ? null : latestTitleOf(tail);
}

function readTailInside(path: string, folder: string): string | null {
  let descriptor: number | null = null;
  try {
    const realPath = realpathSync(path);
    if (!realPath.startsWith(realpathSync(folder) + sep)) return null;
    descriptor = openSync(realPath, 'r');
    const { size } = fstatSync(descriptor);
    const start = Math.max(0, size - transcriptTailBytes - 1);
    const buffer = Buffer.alloc(size - start);
    const length = readSync(descriptor, buffer, 0, buffer.length, start);
    const text = buffer.subarray(0, length).toString('utf8');
    return start === 0 ? text : text.slice(text.indexOf('\n') + 1);
  } catch {
    return null;
  } finally {
    if (descriptor !== null) closeSync(descriptor);
  }
}

function latestTitleOf(tail: string): SessionTitle | null {
  const latest = new Map<SessionTitleKind, string>();
  for (const line of tail.split('\n')) {
    const title = titleOfLine(line);
    if (title !== null) latest.set(title.kind, title.text);
  }
  const kind = sessionTitleKinds.toReversed().find((candidate) => latest.has(candidate));
  const text = kind === undefined ? undefined : latest.get(kind);
  return kind === undefined || text === undefined ? null : { text, kind };
}

function titleOfLine(line: string): SessionTitle | null {
  if (!line.includes('"type"')) return null;
  const record = parseRecord(line);
  if (record === null) return null;
  const kind = sessionTitleKinds.find((candidate) => candidate === record['type']);
  if (kind === undefined) return null;
  const text = record[titleFieldOfKind[kind]];
  if (typeof text !== 'string' || text.trim() === '') return null;
  return { text: text.trim(), kind };
}

function parseRecord(line: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(line);
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
