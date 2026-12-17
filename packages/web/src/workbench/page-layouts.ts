import { type PaneLayout, parseLayoutOf } from './pane-layout.ts';
import { createStoredSetting, type StoredSetting } from './stored-setting.ts';

export type PageBlockName =
  | 'connection'
  | 'server'
  | 'devices'
  | 'account'
  | 'session-bots'
  | 'reply-instructions'
  | 'bot-profile';

export interface PageLayout {
  readonly setting: StoredSetting<PaneLayout<PageBlockName>>;
  readonly defaults: PaneLayout<PageBlockName>;
}

function pageLayoutOf(key: string, defaults: PaneLayout<PageBlockName>): PageLayout {
  return {
    defaults,
    setting: createStoredSetting(
      key,
      (raw) => parseLayoutOf(raw, defaults),
      (layout) => JSON.stringify(layout),
    ),
  };
}

export const remoteAccessLayout = pageLayoutOf('tracker.remoteAccessLayout', {
  tree: {
    direction: 'row',
    firstPercent: 50,
    first: { direction: 'column', firstPercent: 24, first: 'connection', second: 'server' },
    second: 'devices',
  },
  maximized: null,
});

export const telegramLayout = pageLayoutOf('tracker.telegramLayout', {
  tree: {
    direction: 'row',
    firstPercent: 50,
    first: {
      direction: 'column',
      firstPercent: 24,
      first: 'account',
      second: {
        direction: 'row',
        firstPercent: 50,
        first: 'reply-instructions',
        second: 'bot-profile',
      },
    },
    second: 'session-bots',
  },
  maximized: null,
});

export function resetPageLayouts(): void {
  for (const { setting, defaults } of [remoteAccessLayout, telegramLayout]) setting.write(defaults);
}
