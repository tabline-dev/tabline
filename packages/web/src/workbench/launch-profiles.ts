import type { LaunchProfileView } from '@tracker/core/types';
import { comparablePath } from './spaces.ts';
import { readStored, writeStored } from './stored.ts';

export const launchProfileStorageKey = 'tracker.launchProfileByFolder';

export interface VariableDraft {
  readonly name: string;
  readonly value: string;
  readonly hidden: boolean;
}

export interface ProfileDraft {
  readonly name: string;
  readonly command: string;
  readonly argumentsText: string;
  readonly variables: readonly VariableDraft[];
}

export interface LaunchProfileRequest {
  readonly name: string;
  readonly command: string;
  readonly args: readonly string[];
  readonly environment: readonly { readonly name: string; readonly value: string | null }[];
}

export const emptyProfileDraft: ProfileDraft = {
  name: '',
  command: '',
  argumentsText: '',
  variables: [],
};

const secretName = /TOKEN|KEY|SECRET|PASSWORD|AUTH/i;

export function looksSecret(name: string): boolean {
  return secretName.test(name);
}

export function argumentsOfText(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

export function textOfArguments(args: readonly string[]): string {
  return args.join('\n');
}

export function draftOfProfile(profile: LaunchProfileView): ProfileDraft {
  return {
    name: profile.name,
    command: profile.command,
    argumentsText: textOfArguments(profile.args),
    variables: profile.environment.map((variable) => ({
      name: variable.name,
      value: variable.value ?? '',
      hidden: variable.value === null,
    })),
  };
}

export function profileRequestOf(draft: ProfileDraft): LaunchProfileRequest {
  return {
    name: draft.name.trim(),
    command: draft.command.trim(),
    args: argumentsOfText(draft.argumentsText),
    environment: draft.variables
      .filter((variable) => variable.name.trim() !== '' || variable.value !== '')
      .map((variable) => ({
        name: variable.name.trim(),
        value: variable.hidden && variable.value === '' ? null : variable.value,
      })),
  };
}

function storedProfileIdsByFolder(): Record<string, number> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readStored(launchProfileStorageKey) ?? '{}');
  } catch {
    return {};
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
  return Object.fromEntries(
    Object.entries(parsed).filter(
      (entry): entry is [string, number] => typeof entry[1] === 'number',
    ),
  );
}

export function rememberedProfileIdOf(folder: string): number | null {
  return storedProfileIdsByFolder()[comparablePath(folder)] ?? null;
}

export function rememberProfileId(folder: string, profileId: number | null): void {
  const key = comparablePath(folder);
  const others = Object.entries(storedProfileIdsByFolder()).filter(([stored]) => stored !== key);
  const kept = profileId === null ? others : [...others, [key, profileId]];
  writeStored(launchProfileStorageKey, JSON.stringify(Object.fromEntries(kept)));
}
