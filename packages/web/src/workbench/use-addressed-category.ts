import { useCallback, useEffect, useState } from 'react';
import {
  type CategoryAddress,
  categoryFromHash,
  categoryHashOf,
  hashAfterChange,
  replaceAddressHash,
} from './view.ts';

export function useAddressedCategory<Category extends string>(
  address: CategoryAddress<Category>,
  firstCategory: Category,
): readonly [Category, (category: Category) => void] {
  const [category, setCategory] = useState(
    () => categoryFromHash(address, window.location.hash) ?? firstCategory,
  );
  useEffect(() => {
    if (categoryFromHash(address, window.location.hash) === null) {
      replaceAddressHash(categoryHashOf(address, category));
    }
  }, [address, category]);
  useEffect(() => {
    const follow = (event: HashChangeEvent) => {
      const named = categoryFromHash(address, hashAfterChange(event));
      if (named !== null) setCategory(named);
    };
    window.addEventListener('hashchange', follow);
    return () => {
      window.removeEventListener('hashchange', follow);
    };
  }, [address]);
  const choose = useCallback(
    (next: Category) => {
      setCategory(next);
      replaceAddressHash(categoryHashOf(address, next));
    },
    [address],
  );
  return [category, choose];
}
