import type { PlanItem } from '@tracker/core';

export type StepsChoice = 'open-steps' | 'chosen-steps';

const escapeSequence =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: terminal escape sequences are what it removes
  /\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)?|[ -/]*[0-~])?/g;
const lineBreaks = /[\r\n]+/g;
// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it removes
const controlCharacters = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g;

function pastableText(text: string): string {
  return text
    .replace(escapeSequence, '')
    .replace(lineBreaks, ' ')
    .replace(controlCharacters, '')
    .trim();
}

function numbered(steps: readonly PlanItem[]): string {
  return steps.map((step) => `${String(step.position)}. ${pastableText(step.text)}`).join('\n');
}

export function stepsMessage(
  cardId: number,
  steps: readonly PlanItem[],
  choice: StepsChoice,
): string {
  const card = `tracker card #${String(cardId)}`;
  const [onlyStep] = steps;
  if (choice === 'chosen-steps' && steps.length === 1 && onlyStep !== undefined) {
    return `Work on step ${String(onlyStep.position)} of ${card} and keep the card current: ${pastableText(onlyStep.text)}`;
  }
  const which = choice === 'open-steps' ? 'the open steps' : 'these steps';
  return `Work on ${which} of ${card}, in order, and keep the card current:\n${numbered(steps)}`;
}
