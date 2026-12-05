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

const progressRequest =
  'Run `trk plan start <n>` when you begin a step and `trk plan check <n>` when it is done.';

function workRequest(cardId: number, steps: readonly PlanItem[], choice: StepsChoice): string {
  const card = `tracker card #${String(cardId)}`;
  const [onlyStep] = steps;
  if (choice === 'chosen-steps' && steps.length === 1 && onlyStep !== undefined) {
    return withAttachments(
      `Work on step ${String(onlyStep.position)} of ${card} and keep the card current: ${pastableText(onlyStep.text)}`,
      onlyStep,
    );
  }
  const which = choice === 'open-steps' ? 'the open steps' : 'these steps';
  return `Work on ${which} of ${card}, in order, and keep the card current:\n${numbered(steps)}`;
}

export function stepsMessage(
  cardId: number,
  steps: readonly PlanItem[],
  choice: StepsChoice,
): string {
  return `${workRequest(cardId, steps, choice)}\n${progressRequest}`;
}

export function stepCancelledMessage(cardId: number, step: PlanItem): string {
  return `The user cancelled step ${String(step.position)} "${pastableText(step.text)}" on card #${String(cardId)}. Stop working on it and do not redo it.`;
}

export function stepQuestionMessage(cardId: number, step: PlanItem, question: string): string {
  return `Question about step ${String(step.position)} "${pastableText(step.text)}" on card #${String(cardId)}: ${withoutClosingPunctuation(pastableText(question))}. Answer it; do not start work on the step.`;
}

export function planRefreshMessage(cardId: number): string {
  return `Review our conversation so far against the plan of card #${String(cardId)} (\`trk card show\`). Update the plan with trk so it matches what we have agreed and done: add missing steps (\`trk plan add\`), reword steps whose scope changed (\`trk plan edit\`), check finished ones (\`trk plan check\`), remove steps that were dropped (\`trk plan remove\`), keep the order as the order of work (\`trk plan move\`). Do not start new work; reply with one short line saying what you changed.`;
}
