import { attachmentLine, type PlanItem } from '@tracker/core';

export type StepsChoice = 'open-steps' | 'chosen-steps';

const escapeSequence =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: terminal escape sequences are what it removes
  /\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)?|[ -/]*[0-~])?/g;
const lineBreaks = /[\r\n]+/g;
// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it removes
const controlCharacters = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g;

function withoutClosingPunctuation(text: string): string {
  return text.replace(/[.?!]+$/, '');
}

function pastableText(text: string): string {
  return text
    .replace(escapeSequence, '')
    .replace(lineBreaks, ' ')
    .replace(controlCharacters, '')
    .trim();
}

function withAttachments(line: string, step: PlanItem): string {
  return [line, ...step.attachments.map((attachment) => `  ${attachmentLine(attachment)}`)].join(
    '\n',
  );
}

function numbered(steps: readonly PlanItem[]): string {
  return steps
    .map((step) => withAttachments(`${String(step.position)}. ${pastableText(step.text)}`, step))
    .join('\n');
}

const shellSafeName = /^[\p{L}\p{N}_.-]+$/u;

function listOption(otherList: string | null): string {
  if (otherList === null) return '';
  const name = pastableText(otherList);
  const quoted = shellSafeName.test(name) ? name : `'${name.replaceAll("'", "'\\''")}'`;
  return ` --list ${quoted}`;
}

function ofList(otherList: string | null): string {
  return otherList === null ? '' : ` of list ${pastableText(otherList)}`;
}

function progressRequest(otherList: string | null): string {
  const option = listOption(otherList);
  return `Run \`trk plan start <n>${option}\` when you begin a step and \`trk plan check <n>${option}\` when it is done.`;
}

function workRequest(
  cardId: number,
  steps: readonly PlanItem[],
  choice: StepsChoice,
  otherList: string | null,
): string {
  const card = `tracker card #${String(cardId)}`;
  const list = ofList(otherList);
  const [onlyStep] = steps;
  if (choice === 'chosen-steps' && steps.length === 1 && onlyStep !== undefined) {
    return withAttachments(
      `Work on step ${String(onlyStep.position)}${list} of ${card} and keep the card current: ${pastableText(onlyStep.text)}`,
      onlyStep,
    );
  }
  const which = choice === 'open-steps' ? 'the open steps' : 'these steps';
  return `Work on ${which}${list} of ${card}, in order, and keep the card current:\n${numbered(steps)}`;
}

export function stepsMessage(
  cardId: number,
  steps: readonly PlanItem[],
  choice: StepsChoice,
  otherList: string | null = null,
): string {
  return `${workRequest(cardId, steps, choice, otherList)}\n${progressRequest(otherList)}`;
}

export function stepCancelledMessage(
  cardId: number,
  step: PlanItem,
  otherList: string | null = null,
): string {
  return `The user cancelled step ${String(step.position)}${ofList(otherList)} "${pastableText(step.text)}" on card #${String(cardId)}. Stop working on it and do not redo it.`;
}

export function stepQuestionMessage(
  cardId: number,
  step: PlanItem,
  question: string,
  otherList: string | null = null,
): string {
  return `Question about step ${String(step.position)}${ofList(otherList)} "${pastableText(step.text)}" on card #${String(cardId)}: ${withoutClosingPunctuation(pastableText(question))}. Answer it; do not start work on the step.`;
}

export function planRefreshMessage(cardId: number): string {
  return `Review our conversation so far against the plan of card #${String(cardId)} (\`trk card show\`). Update the plan with trk so it matches what we have agreed and done: add missing steps (\`trk plan add\`), reword steps whose scope changed (\`trk plan edit\`), check finished ones (\`trk plan check\`), remove steps that were dropped (\`trk plan remove\`), keep the order as the order of work (\`trk plan move\`). Do not start new work; reply with one short line saying what you changed.`;
}
