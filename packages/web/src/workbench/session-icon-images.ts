import { useEffect, useState } from 'react';
import { fetchSessionIconImage } from '../api/client.ts';

const pendingImages = new Map<string, Promise<string>>();
const readyImages = new Map<string, string>();

export function loadSessionIconImage(contentHash: string): Promise<string> {
  const pending = pendingImages.get(contentHash);
  if (pending !== undefined) return pending;
  const loading = fetchSessionIconImage(contentHash).then(
    (image) => {
      const url = URL.createObjectURL(image);
      readyImages.set(contentHash, url);
      return url;
    },
    (error: unknown) => {
      pendingImages.delete(contentHash);
      throw error;
    },
  );
  pendingImages.set(contentHash, loading);
  return loading;
}

export function useSessionIconImage(contentHash: string): string | null {
  const [, setLoadedCount] = useState(0);
  useEffect(() => {
    if (readyImages.has(contentHash)) return;
    let current = true;
    loadSessionIconImage(contentHash).then(
      () => {
        if (current) setLoadedCount((count) => count + 1);
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [contentHash]);
  return readyImages.get(contentHash) ?? null;
}
