import { useCallback, useEffect, useState } from 'react';
import {
  hashAfterChange,
  replaceAddressHash,
  type SettingsCategory,
  settingsCategoryFromHash,
  settingsHashOf,
} from './view.ts';

const firstCategory: SettingsCategory = 'appearance';

export function useSettingsCategory(): readonly [
  SettingsCategory,
  (category: SettingsCategory) => void,
] {
  const [category, setCategory] = useState(
    () => settingsCategoryFromHash(window.location.hash) ?? firstCategory,
  );
  useEffect(() => {
    if (settingsCategoryFromHash(window.location.hash) === null) {
      replaceAddressHash(settingsHashOf(category));
    }
  }, [category]);
  useEffect(() => {
    const follow = (event: HashChangeEvent) => {
      const named = settingsCategoryFromHash(hashAfterChange(event));
      if (named !== null) setCategory(named);
    };
    window.addEventListener('hashchange', follow);
    return () => {
      window.removeEventListener('hashchange', follow);
    };
  }, []);
  const choose = useCallback((next: SettingsCategory) => {
    setCategory(next);
    replaceAddressHash(settingsHashOf(next));
  }, []);
  return [category, choose];
}
