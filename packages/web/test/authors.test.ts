import { describe, expect, it } from 'vitest';
import { authorName, authorsOfCard, localAuthors } from '../src/authors.ts';

describe('authorName', () => {
  it('calls the board user you', () => {
    expect(authorName('user', localAuthors)).toBe('You');
  });

  it('shortens a session id', () => {
    expect(authorName('d0dc0497-3a45-4f31-894c-3240e2de2244', localAuthors)).toBe(
      'Session d0dc0497',
    );
  });

  it('names a device as the board knows it now', () => {
    const authors = authorsOfCard({ deviceNames: { 'device:3': "Anna's Pixel" } });
    expect(authorName('device:3', authors)).toBe("Anna's Pixel");
    expect(authorName('device:4', authors)).toBe('A removed device');
  });

  it('calls the device that looks you and the board user its computer', () => {
    const authors = authorsOfCard({
      deviceNames: { 'device:3': "Anna's Pixel" },
      viewedBy: 'device:3',
    });
    expect(authorName('device:3', authors)).toBe('You');
    expect(authorName('user', authors)).toBe('Board computer');
  });
});
