export type Row = Record<string, unknown>;

export function requireRow(row: Row | undefined, whenMissing: () => Error): Row {
  if (row === undefined) throw whenMissing();
  return row;
}

export function text(row: Row, column: string): string {
  const value = row[column];
  if (typeof value !== 'string') {
    throw new TypeError(`Column ${column} holds ${typeof value}, expected text`);
  }
  return value;
}

export function nullableText(row: Row, column: string): string | null {
  return row[column] === null ? null : text(row, column);
}

export function nullableTextList(row: Row, column: string): string[] | null {
  const stored = nullableText(row, column);
  if (stored === null) return null;
  const value: unknown = JSON.parse(stored);
  if (!Array.isArray(value) || !value.every((entry) => typeof entry === 'string')) {
    throw new TypeError(`Column ${column} holds ${stored}, expected a JSON list of text`);
  }
  return value;
}

export function integer(row: Row, column: string): number {
  const value = row[column];
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new TypeError(`Column ${column} holds ${typeof value}, expected an integer`);
  }
  return value;
}

export function nullableInteger(row: Row, column: string): number | null {
  return row[column] === null ? null : integer(row, column);
}

export function nullableNumber(row: Row, column: string): number | null {
  const value = row[column];
  if (value === null) return null;
  if (typeof value !== 'number') {
    throw new TypeError(`Column ${column} holds ${typeof value}, expected a number`);
  }
  return value;
}

export function oneOf<T extends string>(row: Row, column: string, allowed: readonly T[]): T {
  const value = text(row, column);
  const match = allowed.find((candidate) => candidate === value);
  if (match === undefined) throw new TypeError(`Column ${column} holds unexpected value ${value}`);
  return match;
}

export function nullableOneOf<T extends string>(
  row: Row,
  column: string,
  allowed: readonly T[],
): T | null {
  return row[column] === null ? null : oneOf(row, column, allowed);
}
