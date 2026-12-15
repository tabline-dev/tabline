const partNumber = /^(?:\p{L}+\s+\d+(?:\.\d+)+\s*[:.)\-–—]|\d+(?:\.\d+)+[:.)]?\s)/u;

export function isNumberedPart(text: string): boolean {
  return partNumber.test(text.trim());
}

export const numberedPartAdvice =
  'Hint: this step is numbered by hand. If it is a part of another step n, make it a sub-step: ' +
  '`trk plan remove` it here and run `trk plan add "<text without the number>" --under n`. ' +
  'The board numbers sub-steps itself.';
