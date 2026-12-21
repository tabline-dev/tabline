const partNumber = /^(?:\p{L}+\s+\d+(?:\.\d+)+\s*[:.)\-–—]|\d+(?:\.\d+)+[:.)]?\s)/u;
const stageNumber =
  /^(этап|стадия|фаза|спринт|веха|stage|phase|sprint|milestone)\s+(\d+)(?:\.\d+)*\s*[:.,)\-–—]/iu;

const numberedPartAdvice =
  'Hint: this step is numbered by hand. If it is a part of another step n, make it a sub-step: ' +
  '`tabline plan remove` it here and run `tabline plan add "<text without the number>" --under n`. ' +
  'The board numbers sub-steps itself.';

const stageAdvice =
  'Hint: this step names its stage in its text. A stage of several steps is a list of its own: ' +
  '`tabline plan add-list "<stage>"`, then `tabline plan add "<text without the stage>" --list "<stage>"`. ' +
  'If the whole stage is one step n, add its parts with `--under n`.';

export function adviceOnNumbering(text: string): string | null {
  if (stageOf(text) !== null) return stageAdvice;
  return partNumber.test(text.trim()) ? numberedPartAdvice : null;
}

function stageOf(text: string): string | null {
  const match = stageNumber.exec(text.trim());
  return match === null ? null : `${match[1] ?? ''} ${match[2] ?? ''}`;
}

export function stageSharedWith(text: string, others: readonly string[]): string | null {
  const stage = stageOf(text);
  if (stage === null) return null;
  const isSame = (other: string) => stageOf(other)?.toLowerCase() === stage.toLowerCase();
  return others.some(isSame) ? stage : null;
}

export function stageNeedsList(stage: string): string {
  return (
    `Not added: another step already starts with "${stage}", and a stage of several steps is a list, not a prefix.\n` +
    `Run \`tabline plan add-list "${stage}: <name>"\`, then \`tabline plan add "<text without the stage>" --list "${stage}: <name>"\` for each step, ` +
    `and \`tabline plan work-on "${stage}: <name>"\` when you begin the stage.\n` +
    'If the whole stage is one step n of this list, add its parts with `--under n` instead.'
  );
}
