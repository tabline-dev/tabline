import { describe, expect, it } from 'vitest';
import { createChallengeBook } from '../src/challenges.ts';

describe('the challenge book', () => {
  it('redeems a nonce it issued once, and only with a proof that holds', () => {
    const book = createChallengeBook(60_000);
    const nonce = book.issue(1000);
    expect(book.redeem(nonce, () => false, 1001)).toBe('bad-proof');
    expect(book.redeem(nonce, () => true, 1002)).toBe('redeemed');
    expect(book.redeem(nonce, () => true, 1003)).toBe('unknown');
  });

  it('refuses a nonce past its lifetime', () => {
    const book = createChallengeBook(60_000);
    const nonce = book.issue(1000);
    expect(book.redeem(nonce, () => true, 61_001)).toBe('unknown');
  });

  it('refuses a nonce it did not issue or whose parts were changed', () => {
    const book = createChallengeBook(60_000);
    const nonce = book.issue(1000);
    const [, random, mac] = nonce.split('.');
    expect(book.redeem(`2000.${random ?? ''}.${mac ?? ''}`, () => true, 2000)).toBe('unknown');
    expect(book.redeem(createChallengeBook(60_000).issue(1000), () => true, 1000)).toBe('unknown');
    expect(book.redeem('made-up', () => true, 1000)).toBe('unknown');
  });

  it('keeps every issued nonce valid however many others are issued', () => {
    const book = createChallengeBook(60_000);
    const first = book.issue(1000);
    for (let index = 0; index < 10_000; index += 1) book.issue(1000);
    expect(book.redeem(first, () => true, 1001)).toBe('redeemed');
  });
});
