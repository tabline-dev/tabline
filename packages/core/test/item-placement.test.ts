import { expect, it } from 'vitest';
import type { ItemPlacement } from '../src/types.ts';

type AcceptsBeforeAndAfter = { before: number; after: number } extends ItemPlacement ? true : false;

it('accepts exactly one of to, before or after', () => {
  const acceptsBoth: AcceptsBeforeAndAfter = false;
  const placements: ItemPlacement[] = [{ to: 1 }, { before: 2 }, { after: 3 }];
  expect(acceptsBoth).toBe(false);
  expect(placements).toHaveLength(3);
});
