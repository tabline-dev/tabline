import { comparablePath } from './spaces.ts';
import { readStored, writeStored } from './stored.ts';

export const claudeArgumentsStorageKey = 'tracker.claudeArgumentsByFolder';

function storedArgumentsByFolder(): Record<string, string> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readStored(claudeArgumentsStorageKey) ?? '{}');
  } catch {
    return {};
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
  return Object.fromEntries(
    Object.entries(parsed).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  );
}

export function rememberedClaudeArgumentsOf(folder: string): string {
  return storedArgumentsByFolder()[comparablePath(folder)] ?? '';
}

export function rememberClaudeArguments(folder: string, text: string): void {
  const key = comparablePath(folder);
  const others = Object.entries(storedArgumentsByFolder()).filter(([stored]) => stored !== key);
  const kept = text.trim() === '' ? others : [...others, [key, text.trim()]];
  writeStored(claudeArgumentsStorageKey, JSON.stringify(Object.fromEntries(kept)));
}
