import type { SettingsCategory } from './view.ts';
import { settingsCategories } from './view.ts';

export const settingsCategoryTitles: Readonly<Record<SettingsCategory, string>> = {
  appearance: 'Appearance',
  notifications: 'Notifications',
  'launch-profiles': 'Launch profiles',
  network: 'Network',
  spaces: 'Spaces',
  states: 'Session states',
  layout: 'Layout',
  shortcuts: 'Keyboard shortcuts',
  privacy: 'Privacy',
};

export const settingsCategoryDescriptions: Readonly<Record<SettingsCategory, string>> = {
  appearance: 'Change how the board and its terminals look, and the language you dictate in.',
  notifications: 'Choose which events the board tells you about, and how.',
  'launch-profiles':
    'Start sessions through your own wrapper of claude, with its environment and extra arguments. New sessions and session settings choose a profile; Default runs plain claude.',
  network: 'How Claude Code and the board reach the internet.',
  spaces: 'A space groups the cards and sessions of its folders and of every folder inside them.',
  states: 'What each session indicator on the board means.',
  layout: 'Arrange the card, notes and terminal panes.',
  shortcuts: 'Keys that work anywhere on the board.',
  privacy: 'What Tabline may learn about how you use it.',
};

export const settingsCategoryBadges: Readonly<Partial<Record<SettingsCategory, string>>> = {
  notifications: 'Planned',
};

export interface SettingEntry {
  readonly id: string;
  readonly category: SettingsCategory;
  readonly label: string;
  readonly description: string;
  readonly keywords?: readonly string[];
  readonly fillsCategory?: boolean;
}

export interface SettingsGroup {
  readonly category: SettingsCategory;
  readonly entries: readonly SettingEntry[];
}

export interface TextPart {
  readonly start: number;
  readonly text: string;
  readonly matched: boolean;
}

function wordsOf(query: string): readonly string[] {
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word !== '');
}

function searchableTextOf(entry: SettingEntry): string {
  return [
    entry.label,
    entry.description,
    settingsCategoryTitles[entry.category],
    settingsCategoryDescriptions[entry.category],
    ...(entry.keywords ?? []),
  ]
    .join('\n')
    .toLowerCase();
}

export function matchingSettings(
  entries: readonly SettingEntry[],
  query: string,
): readonly SettingsGroup[] {
  const words = wordsOf(query);
  const matching = entries.filter((entry) => {
    const text = searchableTextOf(entry);
    return words.every((word) => text.includes(word));
  });
  return settingsCategories
    .map((category) => ({
      category,
      entries: matching.filter((entry) => entry.category === category),
    }))
    .filter((group) => group.entries.length > 0);
}

function matchedFlagsOf(text: string, words: readonly string[]): readonly boolean[] {
  const lower = text.toLowerCase();
  const flags = Array.from({ length: text.length }, () => false);
  for (const word of words) {
    for (let at = lower.indexOf(word); at !== -1; at = lower.indexOf(word, at + 1)) {
      flags.fill(true, at, at + word.length);
    }
  }
  return flags;
}

export function highlightedParts(text: string, query: string): readonly TextPart[] {
  const flags = matchedFlagsOf(text, wordsOf(query));
  const parts: TextPart[] = [];
  let start = 0;
  for (let index = 1; index <= text.length; index += 1) {
    if (index < text.length && flags[index] === flags[start]) continue;
    parts.push({ start, text: text.slice(start, index), matched: flags[start] ?? false });
    start = index;
  }
  return parts.length === 0 ? [{ start: 0, text, matched: false }] : parts;
}
