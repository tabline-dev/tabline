import { parseTextSize, parseTheme } from './appearance.ts';
import { parseStoredPaneLayout } from './pane-layout.ts';
import { storedSetting } from './stored-setting.ts';

export const themeSetting = storedSetting('tracker.theme', parseTheme, (theme) => theme);

export const textSizeSetting = storedSetting('tracker.textSize', parseTextSize, (size) => size);

export const paneLayoutSetting = storedSetting(
  'tracker.paneLayout',
  parseStoredPaneLayout,
  (layout) => JSON.stringify(layout),
);
