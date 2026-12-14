import { isAbsolute, resolve } from 'node:path';
import {
  type CardStatus,
  cardStatuses,
  claudeArgumentsProblem,
  type ItemPlacement,
  isSettableStepStatus,
  type SettableStepStatus,
  settableStepStatuses,
} from '@tracker/core';
import { HttpError, type JsonObject } from './http-json.ts';

export function requiredText(body: JsonObject, field: string): string {
  const value = body[field];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new HttpError(400, `${field} must be a non-empty string`);
  }
  return value.trim();
}

export function requiredSecret(body: JsonObject, field: string): string {
  const value = body[field];
  if (typeof value !== 'string' || value === '') {
    throw new HttpError(400, `${field} must be a non-empty string`);
  }
  return value;
}

export function optionalText(body: JsonObject, field: string): string | undefined {
  const value = body[field];
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw new HttpError(400, `${field} must be a string`);
  return value;
}

export function optionalNonEmptyText(body: JsonObject, field: string): string | undefined {
  return body[field] === undefined ? undefined : requiredText(body, field);
}

export function optionalBoolean(body: JsonObject, field: string): boolean | undefined {
  const value = body[field];
  if (value === undefined) return undefined;
  if (typeof value !== 'boolean') throw new HttpError(400, `${field} must be true or false`);
  return value;
}

export const pauseThresholdRange = { lowest: 50, highest: 100 } as const;

export function optionalPauseThreshold(body: JsonObject, field: string): number | null | undefined {
  const value = body[field];
  if (value === undefined || value === null) return value;
  const { lowest, highest } = pauseThresholdRange;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < lowest || value > highest) {
    throw new HttpError(
      400,
      `${field} must be null or a whole number from ${String(lowest)} to ${String(highest)}`,
    );
  }
  return value;
}

export function requiredPositiveInteger(body: JsonObject, field: string): number {
  const value = body[field];
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new HttpError(400, `${field} must be a positive integer`);
  }
  return value;
}

export function optionalPositiveInteger(body: JsonObject, field: string): number | undefined {
  return body[field] === undefined ? undefined : requiredPositiveInteger(body, field);
}

export function optionalIdList(body: JsonObject, field: string): number[] | undefined {
  const value: unknown = body[field];
  if (value === undefined) return undefined;
  if (
    !Array.isArray(value) ||
    !value.every((item) => typeof item === 'number' && Number.isSafeInteger(item) && item > 0)
  ) {
    throw new HttpError(400, `${field} must be a list of positive integers`);
  }
  return value as number[];
}

export function itemPlacementOf(body: JsonObject): ItemPlacement {
  const given = (['to', 'before', 'after'] as const).filter((field) => body[field] !== undefined);
  const [field] = given;
  if (field === undefined || given.length > 1) {
    throw new HttpError(400, 'Give exactly one of to, before or after');
  }
  const value = requiredPositiveInteger(body, field);
  if (field === 'to') return { to: value };
  return field === 'before' ? { before: value } : { after: value };
}

export function optionalStatus(body: JsonObject, field: string): CardStatus | undefined {
  const value = body[field];
  if (value === undefined) return undefined;
  const status = cardStatuses.find((candidate) => candidate === value);
  if (status === undefined) {
    throw new HttpError(400, `${field} must be one of ${cardStatuses.join(', ')}`);
  }
  return status;
}

export function optionalStepStatus(
  body: JsonObject,
  field: string,
): SettableStepStatus | undefined {
  const value = body[field];
  if (value === undefined) return undefined;
  if (!isSettableStepStatus(value)) {
    throw new HttpError(400, `${field} must be one of ${settableStepStatuses.join(', ')}`);
  }
  return value;
}

export function optionalTextList(body: JsonObject, field: string): string[] | undefined {
  const value = body[field];
  if (value === undefined) return undefined;
  if (
    !Array.isArray(value) ||
    !value.every((item) => typeof item === 'string' && item.trim() !== '')
  ) {
    throw new HttpError(400, `${field} must be a list of non-empty strings`);
  }
  return value.map((item: string) => item.trim());
}

export function requiredClaudeArgs(body: JsonObject, field: string): string[] {
  const value = body[field];
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) {
    throw new HttpError(400, `${field} must be a list of strings`);
  }
  const problem = claudeArgumentsProblem(value);
  if (problem !== null) throw new HttpError(400, problem);
  return value;
}

export function optionalClaudeArgs(body: JsonObject, field: string): string[] | undefined {
  return body[field] === undefined ? undefined : requiredClaudeArgs(body, field);
}

const requestIdPattern = /^[A-Za-z0-9_-]{1,64}$/;

export function optionalRequestId(body: JsonObject, field: string): string | undefined {
  const value = body[field];
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !requestIdPattern.test(value)) {
    throw new HttpError(400, `${field} must be up to 64 letters, digits, - or _`);
  }
  return value;
}

const sessionIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function optionalSessionId(body: JsonObject, field: string): string | undefined {
  const value = body[field];
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !sessionIdPattern.test(value)) {
    throw new HttpError(400, `${field} must be a Claude session id`);
  }
  return value;
}

export function sessionIdParam(params: readonly string[], index: number, name: string): string {
  const raw = params[index];
  if (raw === undefined) throw new TypeError(`Route has no parameter ${String(index)}`);
  if (!sessionIdPattern.test(raw)) throw new HttpError(400, `${name} must be a Claude session id`);
  return raw;
}

export function absolutePath(body: JsonObject, field: string): string {
  const value = requiredText(body, field);
  // biome-ignore lint/suspicious/noControlCharactersInRegex: rejecting control characters is the point
  if (/[\u0000-\u001f\u007f]/.test(value)) {
    throw new HttpError(400, `${field} must not contain control characters`);
  }
  if (value.endsWith('\\;')) throw new HttpError(400, `${field} cannot end in \\;`);
  if (!isAbsolute(value)) throw new HttpError(400, `${field} must be an absolute path`);
  return resolve(value);
}

export function numberParam(params: readonly string[], index: number): number {
  const raw = params[index];
  if (raw === undefined) throw new TypeError(`Route has no parameter ${String(index)}`);
  return Number(raw);
}

function positiveIntegerQuery(query: URLSearchParams, name: string): number | undefined {
  const raw = query.get(name);
  if (raw === null) return undefined;
  if (!/^[1-9]\d{0,14}$/.test(raw)) throw new HttpError(400, `${name} must be a positive integer`);
  return Number(raw);
}

export function requiredQueryText(query: URLSearchParams, name: string): string {
  const value = query.get(name);
  if (value === null || value.trim() === '') {
    throw new HttpError(400, `${name} must be a non-empty string`);
  }
  return value;
}

export function projectFilterOf(query: URLSearchParams): { projectId?: number } {
  const projectId = positiveIntegerQuery(query, 'projectId');
  return projectId === undefined ? {} : { projectId };
}

export function spaceFilterOf(query: URLSearchParams): { spaceId?: number } {
  const spaceId = positiveIntegerQuery(query, 'space');
  return spaceId === undefined ? {} : { spaceId };
}

export function requiredFolderList(body: JsonObject, field: string): string[] {
  const folders = optionalTextList(body, field);
  if (folders === undefined) throw new HttpError(400, `${field} must be a list of folders`);
  return folders;
}

export function requireSomeChange(changes: object): void {
  if (Object.values(changes).every((value) => value === undefined)) {
    throw new HttpError(400, 'Nothing to change');
  }
}
