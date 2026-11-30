import { describe, expect, it } from 'vitest';
import { positiveIntegerOf } from '../src/args.ts';

describe('positiveIntegerOf', () => {
  it.each(['1', '7', '120'])('accepts %s', (raw) => {
    expect(positiveIntegerOf(raw)).toBe(Number(raw));
  });

  it.each(['999999999999999'])('accepts the large id %s', (raw) => {
    expect(positiveIntegerOf(raw)).toBe(Number(raw));
  });

  it.each(['1000000000000000', '99999999999999999999'])(
    'rejects %s because it is not a safe id',
    (raw) => {
      expect(positiveIntegerOf(raw)).toBeNull();
    },
  );

  it.each(['0x1', '1e0', ' 1', '0', '01', '-1', '1.5', ''])('rejects %j', (raw) => {
    expect(positiveIntegerOf(raw)).toBeNull();
  });
});
