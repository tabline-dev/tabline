import { UsageError } from './errors.ts';

export function parseOrExplain<T>(parse: () => T, usage: string): T {
  try {
    return parse();
  } catch (error) {
    if (isParseArgsError(error)) throw new UsageError(`${error.message}\nUsage: ${usage}`);
    throw error;
  }
}

export function parsePositiveInteger(
  value: string | undefined,
  what: string,
  usage: string,
): number {
  const parsed = value === undefined ? null : positiveIntegerOf(value);
  if (parsed === null) {
    throw new UsageError(`Expected ${what}, got ${value ?? 'nothing'}\nUsage: ${usage}`);
  }
  return parsed;
}

export function positiveIntegerOf(raw: string): number | null {
  return /^[1-9]\d{0,14}$/.test(raw) ? Number(raw) : null;
}

function isParseArgsError(error: unknown): error is Error {
  return (
    error instanceof Error &&
    'code' in error &&
    typeof error.code === 'string' &&
    error.code.startsWith('ERR_PARSE_ARGS')
  );
}
