import { randomBytes } from 'node:crypto';
import { chmodSync, createWriteStream, mkdirSync, rmSync } from 'node:fs';
import { open } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import { join } from 'node:path';
import { Transform, type TransformCallback } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { attachmentSizeLimit } from '@tracker/core';
import { HttpError } from './http-json.ts';

const storedNameLength = 80;
const longestExtension = 16;
const displayNameLength = 200;
const unnamed = 'file';
const genericMime = 'application/octet-stream';

export const attachmentTooLarge = (): HttpError =>
  new HttpError(413, 'A file can be at most 25 MB');

export function safeFileName(name: string): string {
  const replaced = name.replace(/[^A-Za-z0-9._-]/g, '_');
  if (replaced.length <= storedNameLength) return replaced === '' ? unnamed : replaced;
  const dot = replaced.lastIndexOf('.');
  const extension = dot > 0 && replaced.length - dot <= longestExtension ? replaced.slice(dot) : '';
  return `${replaced.slice(0, storedNameLength - extension.length)}${extension}`;
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it removes
const unshownCharacters = /[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

export function displayFileName(name: string | null): string {
  const lastPart = (name ?? '').split(/[/\\]/).at(-1) ?? '';
  const shown = lastPart.replace(unshownCharacters, '').trim();
  return shown === '' || shown === '.' || shown === '..'
    ? unnamed
    : Array.from(new Intl.Segmenter().segment(shown), ({ segment }) => segment)
        .slice(0, displayNameLength)
        .join('');
}

export function recordedMime(given: string | null): string {
  const mime = (given ?? '').trim().toLowerCase();
  return /^[a-z0-9][a-z0-9!#$&^_.+-]{0,63}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,63}$/.test(mime)
    ? mime
    : genericMime;
}

export type ImageMime = 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp';

const imageMimes: ReadonlySet<string> = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
]);

export function mimeOfUpload(sniffed: ImageMime | null, given: string | null): string {
  if (sniffed !== null) return sniffed;
  const recorded = recordedMime(given);
  return imageMimes.has(recorded) ? genericMime : recorded;
}

export function imageMimeOf(head: Buffer): ImageMime | null {
  const startsWith = (bytes: readonly number[], offset = 0) =>
    bytes.every((byte, index) => head[offset + index] === byte);
  if (startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith([0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (
    head
      .subarray(0, 6)
      .toString('latin1')
      .match(/^GIF8[79]a$/)
  )
    return 'image/gif';
  if (
    head.subarray(0, 4).toString('latin1') === 'RIFF' &&
    head.subarray(8, 12).toString('latin1') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

export async function sniffImage(path: string): Promise<ImageMime | null> {
  const file = await open(path, 'r');
  try {
    const head = Buffer.alloc(12);
    const { bytesRead } = await file.read(head, 0, head.length, 0);
    return imageMimeOf(head.subarray(0, bytesRead));
  } finally {
    await file.close();
  }
}

function privateFolder(path: string): void {
  mkdirSync(path, { recursive: true, mode: 0o700 });
  chmodSync(path, 0o700);
}

function sizeLimit(limit: number, counted: (size: number) => void): Transform {
  let size = 0;
  return new Transform({
    transform(chunk: Buffer, _encoding, done: TransformCallback) {
      size += chunk.length;
      if (size > limit) {
        done(attachmentTooLarge());
        return;
      }
      counted(size);
      done(null, chunk);
    },
  });
}

export interface StoredFile {
  readonly path: string;
  readonly storedName: string;
  readonly size: number;
}

export async function storeUpload(
  attachmentsRoot: string,
  cardId: number,
  name: string,
  request: IncomingMessage,
): Promise<StoredFile> {
  const declared = Number(request.headers['content-length']);
  if (declared > attachmentSizeLimit) throw attachmentTooLarge();
  privateFolder(attachmentsRoot);
  const folder = join(attachmentsRoot, String(cardId));
  privateFolder(folder);
  const fileName = `${randomBytes(8).toString('hex')}-${safeFileName(name)}`;
  const path = join(folder, fileName);
  let size = 0;
  const limiter = sizeLimit(attachmentSizeLimit, (counted) => {
    size = counted;
  });
  const written = pipeline(limiter, createWriteStream(path, { flags: 'wx', mode: 0o600 }));
  const stopOnAbort = () => {
    if (!request.complete) limiter.destroy(new HttpError(400, 'The upload did not finish'));
  };
  request.on('close', stopOnAbort);
  request.pipe(limiter);
  try {
    await written;
  } catch (error) {
    request.unpipe(limiter);
    rmSync(path, { force: true });
    throw error instanceof HttpError ? error : new HttpError(400, 'The upload did not finish');
  } finally {
    request.off('close', stopOnAbort);
  }
  return { path, storedName: `${String(cardId)}/${fileName}`, size };
}

export function contentDisposition(kind: 'inline' | 'attachment', name: string): string {
  const encoded = encodeURIComponent(name).replace(
    /['()*!]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${kind}; filename="${safeFileName(name)}"; filename*=UTF-8''${encoded}`;
}
