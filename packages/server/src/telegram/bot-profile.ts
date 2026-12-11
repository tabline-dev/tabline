import { createHash } from 'node:crypto';
import {
  chmodSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import {
  type BotAvatarType,
  type BotMenuCommand,
  type BotProfilePart,
  type TelegramBotProfile,
  telegramFolder,
} from '@tracker/core';
import type { BotFather } from './bot-father.ts';
import { botNameOf } from './bot-pool.ts';

export const sessionPlaceholder = '{session}';
export const nameTemplateLimit = 128;
export const descriptionLimit = 512;
export const aboutLimit = 120;
export const commandLimit = 20;
export const commandDescriptionLimit = 256;
export const avatarSizeLimit = 5 * 1024 * 1024;

const commandPattern = /^[a-z0-9_]{1,32}$/;

export type ProfileProblems = Readonly<Record<string, string>>;

export interface ProfileFields {
  readonly nameTemplate: string;
  readonly description: string;
  readonly about: string;
  readonly commands: readonly BotMenuCommand[];
}

export function renderBotName(template: string, sessionName: string): string {
  return botNameOf(template.replaceAll(sessionPlaceholder, sessionName));
}

function textField(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

export function profileProblemsOf(fields: Record<string, unknown>): {
  readonly problems: ProfileProblems;
  readonly fields: ProfileFields;
} {
  const problems: Record<string, string> = {};
  const nameTemplate = textField(fields['nameTemplate']) ?? '';
  const description = textField(fields['description']) ?? '';
  const about = textField(fields['about']) ?? '';
  if (nameTemplate.trim() === '') problems['nameTemplate'] = 'Write a name, such as {session}.';
  else if (nameTemplate.length > nameTemplateLimit) {
    problems['nameTemplate'] = `At most ${String(nameTemplateLimit)} characters.`;
  }
  if (description.length > descriptionLimit) {
    problems['description'] = `At most ${String(descriptionLimit)} characters.`;
  }
  if (about.length > aboutLimit) problems['about'] = `At most ${String(aboutLimit)} characters.`;
  const rawCommands = Array.isArray(fields['commands']) ? (fields['commands'] as unknown[]) : [];
  if (rawCommands.length > commandLimit) {
    problems['commands'] = `At most ${String(commandLimit)} commands.`;
  }
  const seen = new Set<string>();
  const commands = rawCommands.map((raw, index) => {
    const entry = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
    const command = (textField(entry['command']) ?? '').trim().replace(/^\//, '');
    const commandDescription = (textField(entry['description']) ?? '').trim();
    if (!commandPattern.test(command)) {
      problems[`commands.${String(index)}.command`] =
        'Use 1 to 32 lowercase letters, digits or underscores.';
    } else if (seen.has(command)) {
      problems[`commands.${String(index)}.command`] = 'This command is already in the menu.';
    }
    seen.add(command);
    if (commandDescription === '' || commandDescription.length > commandDescriptionLimit) {
      problems[`commands.${String(index)}.description`] =
        `Write 1 to ${String(commandDescriptionLimit)} characters.`;
    }
    return { command, description: commandDescription };
  });
  return { problems, fields: { nameTemplate: nameTemplate.trim(), description, about, commands } };
}

const avatarExtensions: Readonly<Record<BotAvatarType, string>> = { png: 'png', jpeg: 'jpg' };

export function avatarPath(home: string, type: BotAvatarType): string {
  return join(telegramFolder(home), `avatar.${avatarExtensions[type]}`);
}

export function avatarTypeOf(bytes: Buffer): BotAvatarType | null {
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'png';
  }
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpeg';
  }
  return null;
}

export function writeAvatar(home: string, bytes: Buffer, type: BotAvatarType): void {
  const folder = telegramFolder(home);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  removeAvatar(home);
  const path = avatarPath(home, type);
  const draft = `${path}.${String(process.pid)}.draft`;
  writeFileSync(draft, bytes, { mode: 0o600 });
  chmodSync(draft, 0o600);
  renameSync(draft, path);
}

export function removeAvatar(home: string): void {
  for (const type of ['png', 'jpeg'] as const) rmSync(avatarPath(home, type), { force: true });
}

export function readAvatar(home: string, type: BotAvatarType): Buffer | null {
  try {
    return readFileSync(avatarPath(home, type));
  } catch {
    return null;
  }
}

interface AvatarHash {
  readonly modifiedMs: number;
  readonly size: number;
  readonly hash: string;
}

const avatarHashes = new Map<string, AvatarHash>();

export function avatarHashOf(path: string): string | null {
  let modifiedMs: number;
  let size: number;
  try {
    ({ mtimeMs: modifiedMs, size } = statSync(path));
  } catch {
    avatarHashes.delete(path);
    return null;
  }
  const known = avatarHashes.get(path);
  if (known?.modifiedMs === modifiedMs && known.size === size) return known.hash;
  let bytes: Buffer;
  try {
    bytes = readFileSync(path);
  } catch {
    return null;
  }
  const hash = hashOf(bytes);
  avatarHashes.set(path, { modifiedMs, size, hash });
  return hash;
}

export function hashOf(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex');
}

export interface DesiredPart {
  readonly hash: string;
  readonly name?: string;
  readonly apply: (botFather: BotFather, username: string) => Promise<void>;
}

export function desiredPart(
  home: string,
  profile: TelegramBotProfile,
  part: BotProfilePart,
  sessionName: string | null,
): DesiredPart | null {
  switch (part) {
    case 'name': {
      if (sessionName === null) return null;
      const name = renderBotName(profile.nameTemplate, sessionName);
      return {
        hash: hashOf(name),
        name,
        apply: (botFather, username) => botFather.setName(username, name),
      };
    }
    case 'description':
      return {
        hash: hashOf(profile.description),
        apply: (botFather, username) => botFather.setDescription(username, profile.description),
      };
    case 'about':
      return {
        hash: hashOf(profile.about),
        apply: (botFather, username) => botFather.setAbout(username, profile.about),
      };
    case 'commands':
      return {
        hash: hashOf(JSON.stringify(profile.commands)),
        apply: (botFather, username) => botFather.setCommands(username, profile.commands),
      };
    case 'userpic': {
      if (profile.avatar === null) return null;
      const path = avatarPath(home, profile.avatar);
      const hash = avatarHashOf(path);
      if (hash === null) return null;
      return {
        hash,
        apply: (botFather, username) => botFather.setUserpic(username, path),
      };
    }
  }
}

export function hashesOfNewBot(name: string): Readonly<Partial<Record<BotProfilePart, string>>> {
  return {
    name: hashOf(name),
    description: hashOf(''),
    about: hashOf(''),
    commands: hashOf(JSON.stringify([])),
  };
}
