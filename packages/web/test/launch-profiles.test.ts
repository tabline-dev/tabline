import { beforeEach, describe, expect, it } from 'vitest';
import {
  argumentsOfText,
  draftOfProfile,
  emptyProfileDraft,
  launchProfileStorageKey,
  looksSecret,
  profileRequestOf,
  rememberedProfileIdOf,
  rememberProfileId,
  textOfArguments,
} from '../src/workbench/launch-profiles.ts';

describe('the arguments of a launch profile', () => {
  it('takes one argument per line, keeping spaces inside a line', () => {
    expect(
      argumentsOfText('--channels\n plugin:telegram@official \n\n--append-system-prompt\nBe brief'),
    ).toEqual(['--channels', 'plugin:telegram@official', '--append-system-prompt', 'Be brief']);
    expect(textOfArguments(['--channels', 'Be brief'])).toBe('--channels\nBe brief');
  });
});

describe('the request a launch profile draft makes', () => {
  it('sends hidden values as null so the board keeps them, and drops empty rows', () => {
    const draft = draftOfProfile({
      id: 3,
      name: 'Issue',
      command: 'claude-issue',
      args: ['--channels', 'x'],
      environment: [
        { name: 'GITHUB_TOKEN', value: null },
        { name: 'MODE', value: 'work' },
      ],
      sessionCount: 0,
    });
    expect(draft.variables).toEqual([
      { name: 'GITHUB_TOKEN', value: '', hidden: true },
      { name: 'MODE', value: 'work', hidden: false },
    ]);
    expect(
      profileRequestOf({
        ...draft,
        name: ' Issue ',
        variables: [...draft.variables, { name: ' ', value: '', hidden: false }],
      }),
    ).toEqual({
      name: 'Issue',
      command: 'claude-issue',
      args: ['--channels', 'x'],
      environment: [
        { name: 'GITHUB_TOKEN', value: null },
        { name: 'MODE', value: 'work' },
      ],
    });
  });

  it('sends a typed replacement of a hidden value', () => {
    expect(
      profileRequestOf({
        ...emptyProfileDraft,
        name: 'x',
        command: ' claude ',
        variables: [{ name: 'API_KEY', value: 'new', hidden: true }],
      }),
    ).toEqual({
      name: 'x',
      command: 'claude',
      args: [],
      environment: [{ name: 'API_KEY', value: 'new' }],
    });
  });

  it('treats names with token, key, secret, password or auth as secret', () => {
    expect(
      ['GITHUB_TOKEN', 'api_key', 'Secret', 'DB_PASSWORD', 'AUTH_HEADER'].map(looksSecret),
    ).toEqual([true, true, true, true, true]);
    expect(looksSecret('TELEGRAM_STATE_DIR')).toBe(false);
  });
});

describe('the launch profile remembered per folder', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('gives Default for a folder never started with a profile', () => {
    expect(rememberedProfileIdOf('/work/alpha')).toBeNull();
  });

  it('gives back the profile last used in the same folder, and forgets it for Default', () => {
    rememberProfileId('/work/alpha', 3);
    rememberProfileId('/work/beta/', 4);
    expect(rememberedProfileIdOf('/work/alpha/')).toBe(3);
    expect(rememberedProfileIdOf('/work/beta')).toBe(4);
    rememberProfileId('/work/alpha', null);
    expect(rememberedProfileIdOf('/work/alpha')).toBeNull();
  });

  it('ignores stored text that is not a map of folders to profile ids', () => {
    localStorage.setItem(launchProfileStorageKey, '{"/work/alpha":"3"}');
    expect(rememberedProfileIdOf('/work/alpha')).toBeNull();
    localStorage.setItem(launchProfileStorageKey, 'not json');
    expect(rememberedProfileIdOf('/work/alpha')).toBeNull();
  });
});
