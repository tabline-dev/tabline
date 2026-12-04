import type { DatabaseSync } from 'node:sqlite';
import * as column from './columns.ts';
import {
  type BotAvatarType,
  type BotMenuCommand,
  type BotProfilePart,
  botProfileParts,
  type TelegramBotProfile,
} from './types.ts';

const profileKey = 'telegram_bot_profile';

export const defaultBotProfile: TelegramBotProfile = {
  nameTemplate: '{session}',
  description: '',
  about: '',
  commands: [],
  avatar: null,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function commandOf(value: unknown): BotMenuCommand | null {
  if (!isRecord(value)) return null;
  const { command, description } = value;
  return typeof command === 'string' && typeof description === 'string'
    ? { command, description }
    : null;
}

function avatarOf(value: unknown): BotAvatarType | null {
  return value === 'png' || value === 'jpeg' ? value : null;
}

function profileOf(value: unknown): TelegramBotProfile {
  if (!isRecord(value)) return defaultBotProfile;
  const text = (field: string, fallback: string) => {
    const found = value[field];
    return typeof found === 'string' ? found : fallback;
  };
  const commands = Array.isArray(value['commands'])
    ? value['commands'].map(commandOf).filter((command) => command !== null)
    : [];
  return {
    nameTemplate: text('nameTemplate', defaultBotProfile.nameTemplate),
    description: text('description', ''),
    about: text('about', ''),
    commands,
    avatar: avatarOf(value['avatar']),
  };
}

export function telegramBotProfile(db: DatabaseSync): TelegramBotProfile {
  const row = db.prepare('SELECT value FROM setting WHERE key = ?').get(profileKey);
  if (row === undefined) return defaultBotProfile;
  try {
    return profileOf(JSON.parse(column.text(row, 'value')));
  } catch {
    return defaultBotProfile;
  }
}

export function saveTelegramBotProfile(db: DatabaseSync, profile: TelegramBotProfile): void {
  db.prepare(
    'INSERT INTO setting (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
  ).run(profileKey, JSON.stringify(profile));
}

export type AppliedProfileHashes = Readonly<Record<BotProfilePart, string | null>>;

const appliedColumn = (part: BotProfilePart) => `applied_${part}`;

export function appliedProfileHashes(db: DatabaseSync, botId: number): AppliedProfileHashes {
  const row = column.requireRow(
    db.prepare('SELECT * FROM telegram_bot WHERE id = ?').get(botId),
    () => new Error(`Bot ${String(botId)} is not stored`),
  );
  return {
    name: column.nullableText(row, appliedColumn('name')),
    description: column.nullableText(row, appliedColumn('description')),
    about: column.nullableText(row, appliedColumn('about')),
    userpic: column.nullableText(row, appliedColumn('userpic')),
    commands: column.nullableText(row, appliedColumn('commands')),
  };
}

export function recordAppliedProfileHash(
  db: DatabaseSync,
  botId: number,
  part: BotProfilePart,
  hash: string,
): void {
  if (!botProfileParts.includes(part)) throw new Error(`Unknown profile part ${part}`);
  db.prepare(`UPDATE telegram_bot SET ${appliedColumn(part)} = ? WHERE id = ?`).run(hash, botId);
}
