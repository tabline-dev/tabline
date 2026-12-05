export interface OrderLocks {
  readonly withOrder: <T>(orderId: number, work: () => T | Promise<T>) => Promise<T>;
}

export function createOrderLocks(): OrderLocks {
  const tails = new Map<number, Promise<unknown>>();
  return {
    withOrder: <T>(orderId: number, work: () => T | Promise<T>): Promise<T> => {
      const previous = tails.get(orderId) ?? Promise.resolve();
      const result = previous.then(work, work);
      const tail = result.then(
        () => undefined,
        () => undefined,
      );
      tails.set(orderId, tail);
      void tail.then(() => {
        if (tails.get(orderId) === tail) tails.delete(orderId);
      });
      return result;
    },
  };
}
