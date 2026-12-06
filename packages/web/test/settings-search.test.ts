import { describe, expect, it } from 'vitest';
import { settingEntries } from '../src/workbench/settings-catalog.ts';
import {
  highlightedParts,
  matchingSettings,
  type SettingEntry,
} from '../src/workbench/settings-search.ts';

const entries: readonly SettingEntry[] = [
  {
    id: 'theme',
    category: 'appearance',
    label: 'Theme',
    description: 'Colours of the board.',
  },
  {
    id: 'text-size',
    category: 'appearance',
    label: 'Text size',
    description: 'Size of the text across the board.',
  },
  {
    id: 'desktop-notifications',
    category: 'notifications',
    label: 'Desktop notifications',
    description: 'Tell you when a session needs you.',
  },
  {
    id: 'shortcuts',
    category: 'shortcuts',
    label: 'Keyboard shortcuts',
    description: 'Keys that work anywhere.',
    keywords: ['Close tab'],
  },
];

const idsOf = (query: string) =>
  matchingSettings(entries, query).map((group) => ({
    category: group.category,
    ids: group.entries.map((entry) => entry.id),
  }));

describe('matchingSettings', () => {
  it('finds settings by their label, whatever the case', () => {
    expect(idsOf('THEME')).toEqual([{ category: 'appearance', ids: ['theme'] }]);
  });

  it('finds settings by their description', () => {
    expect(idsOf('across')).toEqual([{ category: 'appearance', ids: ['text-size'] }]);
  });

  it('finds every setting of a category by the category name', () => {
    expect(idsOf('appearance')).toEqual([{ category: 'appearance', ids: ['theme', 'text-size'] }]);
  });

  it('finds every setting of a category by the description of the category', () => {
    expect(idsOf('dictate')).toEqual([{ category: 'appearance', ids: ['theme', 'text-size'] }]);
  });

  it('finds a setting by its keywords', () => {
    expect(idsOf('close')).toEqual([{ category: 'shortcuts', ids: ['shortcuts'] }]);
  });

  it('groups the matches under their categories in category order', () => {
    expect(idsOf('of the')).toEqual([{ category: 'appearance', ids: ['theme', 'text-size'] }]);
    expect(idsOf('session')).toEqual([
      { category: 'notifications', ids: ['desktop-notifications'] },
    ]);
    expect(idsOf('t')).toEqual([
      { category: 'appearance', ids: ['theme', 'text-size'] },
      { category: 'notifications', ids: ['desktop-notifications'] },
      { category: 'shortcuts', ids: ['shortcuts'] },
    ]);
  });

  it('needs every word of the query to match somewhere in the setting', () => {
    expect(idsOf('size board')).toEqual([{ category: 'appearance', ids: ['text-size'] }]);
    expect(idsOf('size notifications')).toEqual([]);
  });

  it('keeps every setting for a blank query', () => {
    expect(idsOf('   ')).toHaveLength(3);
  });
});

describe('highlightedParts', () => {
  it('marks every place a word of the query appears, whatever the case', () => {
    expect(highlightedParts('Text size', 'T')).toEqual([
      { start: 0, text: 'T', matched: true },
      { start: 1, text: 'ex', matched: false },
      { start: 3, text: 't', matched: true },
      { start: 4, text: ' size', matched: false },
    ]);
  });

  it('joins overlapping matches of several words into one mark', () => {
    expect(highlightedParts('Desktop notifications', 'desk top')).toEqual([
      { start: 0, text: 'Desktop', matched: true },
      { start: 7, text: ' notifications', matched: false },
    ]);
  });

  it('leaves the text whole when nothing matches or the query is blank', () => {
    expect(highlightedParts('Theme', 'zzz')).toEqual([{ start: 0, text: 'Theme', matched: false }]);
    expect(highlightedParts('Theme', ' ')).toEqual([{ start: 0, text: 'Theme', matched: false }]);
  });
});

describe('settingEntries', () => {
  it('gives every setting a unique id and a description', () => {
    expect(new Set(settingEntries.map((entry) => entry.id)).size).toBe(settingEntries.length);
    for (const entry of settingEntries) expect(entry.description).not.toBe('');
  });

  it('finds the session states and shortcuts by what they list', () => {
    expect(matchingSettings(settingEntries, 'asking')[0]?.category).toBe('states');
    expect(matchingSettings(settingEntries, 'close tab')[0]?.category).toBe('shortcuts');
  });
});
