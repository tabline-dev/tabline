export function newRequestId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export interface SentDraft {
  readonly text: string;
  readonly attachmentIds: readonly number[];
  readonly requestId: string;
}

export function requestIdFor(
  text: string,
  attachmentIds: readonly number[],
  failed: SentDraft | null,
): string {
  if (
    failed !== null &&
    failed.text === text &&
    failed.attachmentIds.length === attachmentIds.length &&
    failed.attachmentIds.every((id, index) => attachmentIds[index] === id)
  ) {
    return failed.requestId;
  }
  return newRequestId();
}
