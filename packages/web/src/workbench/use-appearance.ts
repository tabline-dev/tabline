import { useEffect } from 'react';
import { textSizePixels } from './appearance.ts';
import { textSizeSetting, themeSetting } from './settings.ts';
import { useStoredSetting } from './stored-setting.ts';

export function useAppearanceOnDocument(): void {
  const theme = useStoredSetting(themeSetting);
  const textSize = useStoredSetting(textSizeSetting);
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'system') delete root.dataset['theme'];
    else root.dataset['theme'] = theme;
  }, [theme]);
  useEffect(() => {
    document.documentElement.style.setProperty(
      '--text-base',
      `${String(textSizePixels[textSize])}px`,
    );
  }, [textSize]);
}
