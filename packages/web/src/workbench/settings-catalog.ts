import { type SettingEntry, settingsCategoryDescriptions } from './settings-search.ts';
import { shortcutReference } from './shortcuts.ts';
import { stateLegendEntries } from './state-legend.ts';

export const settingEntries: readonly SettingEntry[] = [
  {
    id: 'theme',
    category: 'appearance',
    label: 'Theme',
    description: 'Colours of the board. System follows the light or dark mode of your computer.',
  },
  {
    id: 'text-size',
    category: 'appearance',
    label: 'Text size',
    description: 'Size of the text across the board.',
  },
  {
    id: 'terminal-colors',
    category: 'appearance',
    label: 'Terminal colors',
    description:
      'Colours of the session terminals: your GNOME Terminal profile or the board’s own.',
  },
  {
    id: 'scroll-speed',
    category: 'appearance',
    label: 'Terminal scroll speed',
    description: 'How far one wheel turn or swipe scrolls a terminal.',
  },
  {
    id: 'dictation-language',
    category: 'appearance',
    label: 'Dictation language',
    description: 'Language the microphone button listens for.',
  },
  {
    id: 'tour',
    category: 'appearance',
    label: 'Guided tour',
    description:
      'Walk through sessions, the plan, Remote Access and Telegram bots on a demo space that runs no real Claude.',
    keywords: ['tour', 'demo', 'welcome', 'help', 'onboarding'],
  },
  {
    id: 'notifications',
    category: 'notifications',
    label: 'Notifications',
    description: settingsCategoryDescriptions.notifications,
    keywords: ['desktop', 'bell'],
    fillsCategory: true,
  },
  {
    id: 'launch-profiles',
    category: 'launch-profiles',
    label: 'Launch profiles',
    description: settingsCategoryDescriptions['launch-profiles'],
    keywords: ['profile', 'alias', 'launch', 'wrapper', 'command', 'environment', 'variables'],
    fillsCategory: true,
  },
  {
    id: 'proxy',
    category: 'network',
    label: 'Proxy',
    description:
      'The HTTP or HTTPS proxy Claude Code uses in sessions the board starts. A session reads it when it starts, and can choose its own in its settings. The board reaches Telegram through it too.',
    keywords: ['HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY', 'Telegram'],
  },
  {
    id: 'spaces',
    category: 'spaces',
    label: 'Spaces',
    description: settingsCategoryDescriptions.spaces,
    fillsCategory: true,
  },
  {
    id: 'session-states',
    category: 'states',
    label: 'Session states',
    description: settingsCategoryDescriptions.states,
    keywords: stateLegendEntries.flatMap((entry) => [entry.name, entry.meaning]),
    fillsCategory: true,
  },
  {
    id: 'pane-layout',
    category: 'layout',
    label: 'Pane layout',
    description: 'Put the card, notes and terminal panes back in their default places.',
  },
  {
    id: 'shortcuts',
    category: 'shortcuts',
    label: 'Keyboard shortcuts',
    description: settingsCategoryDescriptions.shortcuts,
    keywords: shortcutReference.flatMap((shortcut) => [shortcut.keys, shortcut.action]),
    fillsCategory: true,
  },
  {
    id: 'statistics',
    category: 'privacy',
    label: 'Usage statistics',
    description: 'Share which actions you use and whether they worked.',
    keywords: ['telemetry', 'analytics', 'metrics', 'tracking', 'PostHog'],
    fillsCategory: true,
  },
];
