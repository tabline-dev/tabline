import { parseScrollSpeed, parseTerminalLook, parseTextSize, parseTheme } from './appearance.ts';
import { parseDictationLanguage } from './dictation.ts';
import { parsePhonePanes, parseStoredPaneLayout } from './pane-layout.ts';
import { parseStepOrder } from './step-order.ts';
import { createStoredSetting } from './stored-setting.ts';

export const themeSetting = createStoredSetting('tracker.theme', parseTheme, (theme) => theme);

export const textSizeSetting = createStoredSetting(
  'tracker.textSize',
  parseTextSize,
  (size) => size,
);

export const terminalLookSetting = createStoredSetting(
  'tracker.terminalTheme',
  parseTerminalLook,
  (look) => look,
);

export const scrollSpeedSetting = createStoredSetting(
  'tracker.scrollSpeed',
  parseScrollSpeed,
  (speed) => speed,
);

export const paneLayoutSetting = createStoredSetting(
  'tracker.paneLayout',
  parseStoredPaneLayout,
  (layout) => JSON.stringify(layout),
);

export const notifySetting = createStoredSetting(
  'tracker.notify',
  (raw) => raw === 'on',
  (enabled) => (enabled ? 'on' : 'off'),
);

export const allSessionsSetting = createStoredSetting(
  'tracker.allSessions',
  (raw) => raw === 'on',
  (enabled) => (enabled ? 'on' : 'off'),
);

export const allSessionFilesSetting = createStoredSetting(
  'tracker.allSessionFiles',
  (raw) => raw === 'on',
  (enabled) => (enabled ? 'on' : 'off'),
);

export const terminalKeysSetting = createStoredSetting(
  'tracker.terminalKeys',
  (raw) => raw === 'shown',
  (shown) => (shown ? 'shown' : 'hidden'),
);

export const phonePanesSetting = createStoredSetting(
  'tracker.phonePanes',
  parsePhonePanes,
  (panes) => JSON.stringify(panes),
);

export const stepOrderSetting = createStoredSetting(
  'tracker.stepOrder',
  parseStepOrder,
  (order) => order,
);

export const dictationLanguageSetting = createStoredSetting(
  'tracker.dictationLanguage',
  parseDictationLanguage,
  (language) => language,
);
