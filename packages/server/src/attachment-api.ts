import { createHash } from 'node:crypto';
import { rmSync, statSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import {
  type Attachment,
  attachmentsFolderOf,
  getAttachment,
  getCard,
  pendingAttachmentsOf,
  recordPendingAttachment,
  userAuthor,
} from '@tracker/core';
import {
  displayFileName,
  mimeOfUpload,
  safeFileName,
  sniffImage,
  storeUpload,
} from './attachment-files.ts';
import { numberParam, optionalIdList, optionalText, requiredText } from './fields.ts';
import { HttpError, type JsonObject } from './http-json.ts';
import { created, type Route, type RouteContext, type RouteResult } from './routes.ts';

export const attachmentPolicy = "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'";

export const attachmentRoutes: readonly Route[] = [
  {
    method: 'POST',
    pattern: /^\/api\/cards\/([1-9][0-9]{0,14})\/attachments$/,
    changesData: false,
    access: { cardWrite: 0 },
    streamsBody: true,
    handle: receiveAttachment,
  },
  {
    method: 'GET',
    pattern: /^\/api\/attachments\/([1-9][0-9]{0,14})$/,
    changesData: false,
    access: { attachment: 0 },
    handle: serveAttachment,
  },
];

async function receiveAttachment(context: RouteContext): Promise<RouteResult> {
  const { db, params, query, request } = context;
  const cardId = numberParam(params, 0);
  getCard(db, cardId);
  if (mediaTypeOf(request.headers['content-type']) !== 'application/octet-stream') {
    throw new HttpError(415, 'Send the file as application/octet-stream');
  }
  const name = displayFileName(query.get('name'));
  const stored = await storeUpload(attachmentsFolderOf(db), cardId, name, request);
  try {
    const image = await sniffImage(stored.path);
    return created(
      recordPendingAttachment(db, {
        cardId,
        name,
        mime: mimeOfUpload(image, query.get('type')),
        size: stored.size,
        storedName: stored.storedName,
        createdBy: userAuthor,
      }),
    );
  } catch (error) {
    rmSync(stored.path, { force: true });
    throw error;
  }
}

function entityTagOf(attachment: Attachment): string {
  return `"${createHash('sha256').update(attachment.storedName).digest('hex').slice(0, 32)}"`;
}

function isAlreadyHeld(ifNoneMatch: string | undefined, entityTag: string): boolean {
  return (ifNoneMatch ?? '')
    .split(',')
    .map((tag) => tag.trim().replace(/^W\//, ''))
    .some((tag) => tag === entityTag || tag === '*');
}

async function serveAttachment({ db, params, request }: RouteContext): Promise<RouteResult> {
  const attachment = getAttachment(db, numberParam(params, 0));
  const entityTag = entityTagOf(attachment);
  const revalidation = { etag: entityTag, 'cache-control': 'private, no-cache' };
  let image: string | null;
  let size: number;
  try {
    size = statSync(attachment.path).size;
    image = await sniffImage(attachment.path);
  } catch {
    throw new HttpError(404, `The file of attachment ${String(attachment.id)} is gone`);
  }
  if (isAlreadyHeld(request.headers['if-none-match'], entityTag)) {
    return { status: 304, body: null, notModified: { headers: revalidation } };
  }
  return {
    status: 200,
    body: null,
    servedFile: {
      path: attachment.path,
      size,
      headers: {
        'content-type': image ?? 'application/octet-stream',
        'content-disposition': contentDisposition(
          image === null ? 'attachment' : 'inline',
          attachment,
        ),
        'x-content-type-options': 'nosniff',
        'content-security-policy': attachmentPolicy,
        ...revalidation,
      },
    },
  };
}

function mediaTypeOf(contentType: string | undefined): string {
  return (contentType ?? '').split(';', 1)[0]?.trim().toLowerCase() ?? '';
}

function contentDisposition(kind: 'inline' | 'attachment', attachment: Attachment): string {
  const encoded = encodeURIComponent(attachment.name).replace(
    /['()*!]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${kind}; filename="${safeFileName(attachment.name)}"; filename*=UTF-8''${encoded}`;
}

export function attachmentIdsOf(body: JsonObject): number[] {
  return optionalIdList(body, 'attachmentIds') ?? [];
}

export function noteBodyOf(body: JsonObject, attachmentIds: readonly number[]): string {
  if (attachmentIds.length === 0) return requiredText(body, 'body');
  return optionalText(body, 'body')?.trim() ?? '';
}

export function stepTextOf(
  db: DatabaseSync,
  cardId: number,
  body: JsonObject,
  attachmentIds: readonly number[],
): string {
  const text = optionalText(body, 'text')?.trim() ?? '';
  if (text !== '' || attachmentIds.length === 0) return requiredText(body, 'text');
  return pendingAttachmentsOf(db, cardId, attachmentIds)
    .map((attachment) => attachment.name)
    .join(', ');
}
