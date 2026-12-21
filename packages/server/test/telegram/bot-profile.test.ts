import { readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  avatarHashOf,
  avatarPath,
  avatarTypeOf,
  desiredPart,
  hashOf,
  profileProblemsOf,
  removeAvatar,
  renderBotName,
  writeAvatar,
} from '../../src/telegram/bot-profile.ts';
import { tempFolder } from '../temp-folder.ts';

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]);

const profile = {
  nameTemplate: 'Claude: {session}',
  description: 'Works on your code.',
  about: 'A session',
  commands: [{ command: 'status', description: 'Say where you are' }],
  avatar: null,
};

describe('the bot name template', () => {
  it('puts the session name in place of {session} and cuts the result to 64 characters', () => {
    expect(renderBotName('Claude: {session}', 'tracker')).toBe('Claude: tracker');
    expect(renderBotName('{session}', 'x'.repeat(80))).toBe('x'.repeat(64));
    expect(renderBotName('Fixed', 'tracker')).toBe('Fixed');
  });
});

describe('profile validation', () => {
  it('accepts a profile within the limits', () => {
    expect(profileProblemsOf({ ...profile }).problems).toEqual({});
  });

  it('refuses each field with a message under it', () => {
    const { problems } = profileProblemsOf({
      nameTemplate: ' ',
      description: 'x'.repeat(513),
      about: 'x'.repeat(121),
      commands: [
        { command: 'Status', description: 'ok' },
        { command: 'help', description: '' },
        { command: 'help', description: 'x'.repeat(257) },
      ],
    });
    expect(problems).toEqual({
      nameTemplate: 'Write a name, such as {session}.',
      description: 'At most 512 characters.',
      about: 'At most 120 characters.',
      'commands.0.command': 'Use 1 to 32 lowercase letters, digits or underscores.',
      'commands.1.description': 'Write 1 to 256 characters.',
      'commands.2.command': 'This command is already in the menu.',
      'commands.2.description': 'Write 1 to 256 characters.',
    });
  });

  it('allows at most 20 commands', () => {
    const commands = Array.from({ length: 21 }, (_, index) => ({
      command: `c${String(index)}`,
      description: 'd',
    }));
    expect(profileProblemsOf({ ...profile, commands }).problems).toEqual({
      commands: 'At most 20 commands.',
    });
  });

  it('takes a command written with its slash', () => {
    const { fields } = profileProblemsOf({
      ...profile,
      commands: [{ command: '/status', description: ' Say where you are ' }],
    });
    expect(fields.commands).toEqual([{ command: 'status', description: 'Say where you are' }]);
  });
});

describe('the avatar file', () => {
  it('recognises PNG and JPEG only', () => {
    expect(avatarTypeOf(png)).toBe('png');
    expect(avatarTypeOf(jpeg)).toBe('jpeg');
    expect(avatarTypeOf(Buffer.from('GIF89a'))).toBeNull();
  });

  it('keeps one avatar readable only by its owner', () => {
    const home = tempFolder('tabline-avatar-');
    writeAvatar(home, png, 'png');
    expect(readFileSync(avatarPath(home, 'png'))).toEqual(png);
    expect(statSync(avatarPath(home, 'png')).mode & 0o777).toBe(0o600);
    writeAvatar(home, jpeg, 'jpeg');
    expect(avatarPath(home, 'jpeg').endsWith('telegram/avatar.jpg')).toBe(true);
    expect(() => statSync(avatarPath(home, 'png'))).toThrow();
    removeAvatar(home);
    expect(() => statSync(avatarPath(home, 'jpeg'))).toThrow();
  });
});

describe('the desired profile of a bot', () => {
  it('names a bot only when it serves a session', () => {
    const home = tempFolder('tabline-avatar-');
    expect(desiredPart(home, profile, 'name', null)).toBeNull();
    expect(desiredPart(home, profile, 'name', 'tracker')?.hash).toBe(hashOf('Claude: tracker'));
  });

  it('hashes each part from its value, and the avatar from its bytes', () => {
    const home = tempFolder('tabline-avatar-');
    expect(desiredPart(home, profile, 'about', null)?.hash).toBe(hashOf('A session'));
    expect(desiredPart(home, profile, 'userpic', null)).toBeNull();
    writeAvatar(home, png, 'png');
    expect(desiredPart(home, { ...profile, avatar: 'png' }, 'userpic', null)?.hash).toBe(
      hashOf(png),
    );
  });

  it('reads the avatar again only when its time or size changes', () => {
    const home = tempFolder('tabline-avatar-');
    writeAvatar(home, png, 'png');
    const path = avatarPath(home, 'png');
    const stamp = new Date('2026-12-01T10:00:00Z');
    utimesSync(path, stamp, stamp);
    const first = avatarHashOf(path);
    writeFileSync(path, Buffer.from([...png.subarray(0, 10), 9]));
    utimesSync(path, stamp, stamp);
    expect(avatarHashOf(path)).toBe(first);
    writeFileSync(path, Buffer.concat([png, Buffer.from([7])]));
    expect(avatarHashOf(path)).toBe(hashOf(Buffer.concat([png, Buffer.from([7])])));
  });
});
