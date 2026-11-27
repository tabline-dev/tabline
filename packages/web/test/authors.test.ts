import { describe, expect, it } from 'vitest';
import { authorName } from '../src/authors.ts';

describe('authorName', () => {
  it('calls the board user you', () => {
    expect(authorName('user')).toBe('You');
  });

  it('shortens a session id', () => {
    expect(authorName('d0dc0497-3a45-4f31-894c-3240e2de2244')).toBe('Session d0dc0497');
  });
});
