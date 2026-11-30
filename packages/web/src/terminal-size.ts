export interface TerminalSize {
  readonly cols: number;
  readonly rows: number;
}

export const colsRange = { min: 2, max: 500 } as const;
export const rowsRange = { min: 2, max: 200 } as const;

function clamp(value: number, range: { readonly min: number; readonly max: number }): number {
  if (!Number.isFinite(value)) return range.min;
  return Math.min(range.max, Math.max(range.min, Math.floor(value)));
}

export function clampSize(size: TerminalSize): TerminalSize {
  return { cols: clamp(size.cols, colsRange), rows: clamp(size.rows, rowsRange) };
}

export function sameSize(left: TerminalSize | null, right: TerminalSize): boolean {
  return left !== null && left.cols === right.cols && left.rows === right.rows;
}
