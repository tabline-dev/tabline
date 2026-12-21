import { existsSync } from 'node:fs';
import { basename, extname } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { remindToShare, type SessionFile, sessionFilesNotOffered } from '@tracker/core';
import { shellQuote } from '../shell-quote.ts';

const documentExtensions: ReadonlySet<string> = new Set(
  (
    '.md .txt .pdf .html .csv .tsv .xlsx .xls .docx .doc .pptx .odt .ods .rtf .epub ' +
    '.png .jpg .jpeg .gif .webp .svg .mp4 .webm .mp3 .wav .zip .tgz .gz .7z'
  ).split(' '),
);

const partOfLongerName = String.raw`[\p{L}\p{N}_-]`;

function names(message: string, fileName: string): boolean {
  const literal = fileName.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
  const wholeName = new RegExp(
    `(?<!${partOfLongerName}|\\.)${literal}(?!${partOfLongerName}|\\.${partOfLongerName})`,
    'u',
  );
  return wholeName.test(message);
}

function isDocument(file: SessionFile): boolean {
  return documentExtensions.has(extname(file.path).toLowerCase());
}

export function shareReminderFor(
  db: DatabaseSync,
  sessionId: string,
  closingReply: string,
): string | null {
  const files = sessionFilesNotOffered(db, sessionId).filter(
    (file) => isDocument(file) && names(closingReply, basename(file.path)) && existsSync(file.path),
  );
  if (files.length === 0) return null;
  files.forEach((file) => {
    remindToShare(db, file.id);
  });
  const commands = files
    .map((file) => `tabline share ${shellQuote(file.path)} "<title>"`)
    .join('\n');
  return (
    'Your reply names files that are not shared with the user on the Tabline board. ' +
    `For each one the user asked for or should take away, run:\n${commands}\n` +
    'Skip the ones that are only part of the work. Then finish with one short line; do not repeat your reply.'
  );
}
