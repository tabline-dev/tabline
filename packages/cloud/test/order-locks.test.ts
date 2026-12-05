import { describe, expect, it } from 'vitest';
import { createOrderLocks } from '../src/order-locks.ts';

describe('order locks', () => {
  it('run work for one order one after another, even when the first fails', async () => {
    const locks = createOrderLocks();
    const steps: string[] = [];
    let release: (() => void) | undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const first = locks.withOrder(1, async () => {
      steps.push('first starts');
      await held;
      steps.push('first ends');
      throw new Error('first failed');
    });
    const second = locks.withOrder(1, () => {
      steps.push('second');
      return 2;
    });
    const other = locks.withOrder(2, () => {
      steps.push('other order');
      return 3;
    });
    expect(await other).toBe(3);
    release?.();
    await expect(first).rejects.toThrow('first failed');
    expect(await second).toBe(2);
    expect(steps).toEqual(['first starts', 'other order', 'first ends', 'second']);
  });
});
