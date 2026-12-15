import { type CardView, deviceAuthorPrefix, userAuthor } from '@tracker/core/types';
import { createContext, useContext } from 'react';

export interface AuthorNames {
  readonly viewer: string;
  readonly devices: Readonly<Record<string, string>>;
}

export const localAuthors: AuthorNames = { viewer: userAuthor, devices: {} };
export const AuthorsContext = createContext<AuthorNames>(localAuthors);

export function useAuthors(): AuthorNames {
  return useContext(AuthorsContext);
}

export function authorsOfCard({
  deviceNames = localAuthors.devices,
  viewedBy = userAuthor,
}: Pick<CardView, 'deviceNames' | 'viewedBy'>): AuthorNames {
  return { viewer: viewedBy, devices: deviceNames };
}

export function isDevice(author: string): boolean {
  return author.startsWith(deviceAuthorPrefix);
}

export function authorName(author: string, { viewer, devices }: AuthorNames): string {
  if (author === viewer) return 'You';
  if (author === userAuthor) return 'Board computer';
  if (isDevice(author)) return devices[author] ?? 'A removed device';
  return `Session ${author.slice(0, 8)}`;
}
