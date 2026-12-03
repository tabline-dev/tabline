import { closeSync, fstatSync, openSync, readSync, realpathSync } from 'node:fs';
import { join, sep } from 'node:path';
import { type SessionTitle, type SessionTitleKind, sessionTitleKinds } from './types.ts';

export const transcriptTailBytes = 256 * 1024;
export const transcriptHeadBytes = 64 * 1024;
export const transcriptFolderSearchBytes = 1024 * 1024;

const titleFieldOfKind: Readonly<Record<SessionTitleKind, string>> = {
  'ai-title': 'aiTitle',
  'agent-name': 'agentName',
  'custom-title': 'customTitle',
};

export function claudeProjectsFolder(env: NodeJS.ProcessEnv, home: string): string {
  const configFolder = env['CLAUDE_CONFIG_DIR'];
  return configFolder !== undefined && configFolder !== ''
    ? join(configFolder, 'projects')
    : join(home, '.claude', 'projects');
}

export function readTranscriptTitle(
  transcriptPath: string | null,
  projectsFolder: string,
): SessionTitle | null {
  if (transcriptPath === null) return null;
  const tail = readTailInside(transcriptPath, projectsFolder);
  return tail === null ? null : latestTitleIn(tail);
}

export function transcriptTailStart(size: number): number {
  return Math.max(0, size - transcriptTailBytes - 1);
}

export function wholeTailText(buffer: Buffer, start: number): string {
  const text = buffer.toString('utf8');
  return start === 0 ? text : text.slice(text.indexOf('\n') + 1);
}

export function wholeHeadText(buffer: Buffer, cut: boolean): string {
  const text = buffer.toString('utf8');
  return cut ? text.slice(0, text.lastIndexOf('\n') + 1) : text;
}

function readTailInside(path: string, folder: string): string | null {
  let descriptor: number | null = null;
  try {
    const realPath = realpathSync(path);
    if (!realPath.startsWith(realpathSync(folder) + sep)) return null;
    descriptor = openSync(realPath, 'r');
    const { size } = fstatSync(descriptor);
    const start = transcriptTailStart(size);
    const buffer = Buffer.alloc(size - start);
    const length = readSync(descriptor, buffer, 0, buffer.length, start);
    return wholeTailText(buffer.subarray(0, length), start);
  } catch {
    return null;
  } finally {
    if (descriptor !== null) closeSync(descriptor);
  }
}

export interface TranscriptSummary {
  readonly cwd: string | null;
  readonly title: SessionTitle | null;
  readonly firstPrompt: string | null;
}

export function summarizeTranscript(head: string, tail: string): TranscriptSummary {
  let cwd: string | null = null;
  let firstPrompt: string | null = null;
  for (const line of head.split('\n')) {
    if (cwd !== null && firstPrompt !== null) break;
    const record = parseRecord(line);
    if (record === null) continue;
    const recordCwd = record['cwd'];
    if (cwd === null && typeof recordCwd === 'string' && recordCwd !== '') cwd = recordCwd;
    firstPrompt ??= typedPromptOf(record);
  }
  return { cwd, title: latestTitleIn(tail), firstPrompt };
}

function typedPromptOf(record: Record<string, unknown>): string | null {
  if (record['type'] !== 'user' || record['isMeta'] === true) return null;
  const message = record['message'];
  if (typeof message !== 'object' || message === null) return null;
  const text = textOfContent((message as Record<string, unknown>)['content']);
  if (text === null || text.startsWith('<')) return null;
  const firstLine = text.split('\n', 1)[0]?.trim() ?? '';
  return firstLine === '' ? null : firstLine;
}

function textOfContent(content: unknown): string | null {
  if (typeof content === 'string') return content.trim();
  if (!Array.isArray(content)) return null;
  for (const part of content as unknown[]) {
    if (typeof part !== 'object' || part === null) continue;
    const fields = part as Record<string, unknown>;
    if (fields['type'] === 'text' && typeof fields['text'] === 'string')
      return fields['text'].trim();
  }
  return null;
}

function latestTitleIn(tail: string): SessionTitle | null {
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
  if (line.trim() === '') return null;
  try {
    const value: unknown = JSON.parse(line);
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
