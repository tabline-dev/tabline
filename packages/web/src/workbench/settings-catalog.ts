import type { SettingEntry } from './settings-search.ts';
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
    id: 'desktop-notifications',
    category: 'notifications',
    label: 'Desktop notifications',
    description: 'Show a desktop notification when a session needs you.',
  },
  {
    id: 'spaces',
    category: 'spaces',
    label: 'Spaces',
    description:
      'A space groups the cards and sessions of its folders and of every folder inside them.',
    fillsCategory: true,
  },
  {
    id: 'projects',
    category: 'projects',
    label: 'Projects',
    description: 'The folders the board tracks as projects.',
    fillsCategory: true,
  },
  {
    id: 'session-states',
    category: 'states',
    label: 'Session states',
    description: 'What each session indicator on the board means.',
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
    description: 'Keys that work anywhere on the board.',
    keywords: shortcutReference.flatMap((shortcut) => [shortcut.keys, shortcut.action]),
    fillsCategory: true,
  },
];
