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

export interface PlanNumber {
  readonly step: number;
  readonly substep: number | null;
}

export function parsePlanNumber(value: string | undefined, usage: string): PlanNumber {
  const [step, substep, ...rest] = (value ?? '').split('.');
  if (substep === undefined || rest.length > 0) {
    return { step: parsePositiveInteger(value, 'a plan item number', usage), substep: null };
  }
  const numbers = [step, substep].map((part) => positiveIntegerOf(part ?? ''));
  const [stepNumber, substepNumber] = numbers;
  if (typeof stepNumber !== 'number' || typeof substepNumber !== 'number') {
    throw new UsageError(`Expected a plan item number, got ${String(value)}\nUsage: ${usage}`);
  }
  return { step: stepNumber, substep: substepNumber };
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
