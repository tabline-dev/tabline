import { describe, expect, it } from 'vitest';
import { cardIdFromHash } from '../src/use-open-card.ts';

describe('cardIdFromHash', () => {
  it('reads the open card from the address', () => {
    expect(cardIdFromHash('#card/12')).toBe(12);
  });

  it.each(['', '#', '#card/', '#card/0', '#card/1x', '#cards/1'])('ignores %j', (hash) => {
    expect(cardIdFromHash(hash)).toBeNull();
  });
});
