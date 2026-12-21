import { attachmentLine, type PlanItem, type Substep, substepNumber } from '@tracker/core';
import type { QuestionExchange } from '@tracker/core/types';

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

function withDetails(line: string, step: PlanItem): string {
  return [
    line,
    ...step.attachments.map((attachment) => `  ${attachmentLine(attachment)}`),
    ...step.substeps.flatMap((substep) => [
      `  ${substepNumber(step, substep)}. ${pastableText(substep.text)}${substep.done ? ' (done)' : ''}`,
      ...substep.attachments.map((attachment) => `    ${attachmentLine(attachment)}`),
    ]),
  ].join('\n');
}

function withFiles(line: string, { attachments }: Pick<PlanItem, 'attachments'>): string {
  return [line, ...attachments.map((attachment) => `  ${attachmentLine(attachment)}`)].join('\n');
}

function numbered(steps: readonly PlanItem[]): string {
  return steps
    .map((step) => withDetails(`${String(step.position)}. ${pastableText(step.text)}`, step))
    .join('\n');
}

const shellSafeName = /^[\p{L}\p{N}_.-]+$/u;

function listOption(listName: string | null): string {
  if (listName === null) return '';
  const name = pastableText(listName);
  const quoted = shellSafeName.test(name) ? name : `'${name.replaceAll("'", "'\\''")}'`;
  return ` --list ${quoted}`;
}

function spokenListName(listName: string): string {
  const name = pastableText(listName);
  return shellSafeName.test(name) ? name : `"${name}"`;
}

function ofList(listName: string | null): string {
  return listName === null ? '' : ` of list ${spokenListName(listName)}`;
}

function progressRequest(steps: readonly PlanItem[], listName: string | null): string {
  const option = listOption(listName);
  const request = `Run \`tabline plan start <n>${option}\` when you begin a step and \`tabline plan check <n>${option}\` when it is done.`;
  return steps.some((step) => step.substeps.some((substep) => !substep.done))
    ? `${request} Check each sub-step with \`tabline plan check <n.m>${option}\` as soon as it is done, before its step.`
    : request;
}

function workRequest(
  cardId: number,
  steps: readonly PlanItem[],
  choice: StepsChoice,
  listName: string | null,
): string {
  const card = `tracker card #${String(cardId)}`;
  const list = ofList(listName);
  const [onlyStep] = steps;
  if (choice === 'chosen-steps' && steps.length === 1 && onlyStep !== undefined) {
    return withDetails(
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
  listName: string | null = null,
): string {
  return `${workRequest(cardId, steps, choice, listName)}\n${progressRequest(steps, listName)}`;
}

export function substepsMessage(
  cardId: number,
  step: PlanItem,
  substeps: readonly Substep[],
  listName: string | null = null,
): string {
  const place = `${ofList(listName)} of tracker card #${String(cardId)}`;
  const option = listOption(listName);
  const stepNumber = String(step.position);
  const [first] = substeps;
  const only = substeps.length === 1 ? first : undefined;
  const request =
    only === undefined
      ? [
          `Work on these sub-steps of step ${stepNumber}${place}, in order, and keep the card current:`,
          ...substeps.map((substep) =>
            withFiles(`${substepNumber(step, substep)}. ${pastableText(substep.text)}`, substep),
          ),
        ]
      : [
          withFiles(
            `Work on sub-step ${substepNumber(step, only)}${place} and keep the card current: ${pastableText(only.text)}`,
            only,
          ),
        ];
  const checked = only === undefined ? '<n.m>' : substepNumber(step, only);
  return [
    ...request,
    withFiles(`Step ${stepNumber}, which they belong to: ${pastableText(step.text)}`, step),
    `Do only what is listed here, not the rest of the step. Run \`tabline plan start ${stepNumber}${option}\` when you begin and \`tabline plan check ${checked}${option}\` as soon as a sub-step is done. Check step ${stepNumber} itself only when nothing of it is left.`,
  ].join('\n');
}

export function stepCancelledMessage(
  cardId: number,
  step: PlanItem,
  listName: string | null = null,
): string {
  return `The user cancelled step ${String(step.position)}${ofList(listName)} "${pastableText(step.text)}" on card #${String(cardId)}. Stop working on it and do not redo it.`;
}

export function sentStepRemovedMessage(
  cardId: number,
  step: PlanItem,
  listName: string | null = null,
): string {
  return `The user removed step ${String(step.position)}${ofList(listName)} "${pastableText(step.text)}" from card #${String(cardId)} after sending it to you. Do not start it, and stop if you already have; carry on with the rest of your work.`;
}

export type AskedSteps = readonly [PlanItem, ...PlanItem[]];

export interface AskedSubstep {
  readonly step: PlanItem;
  readonly substep: Substep;
}

export type AskedAbout = AskedSteps | AskedSubstep;

function askedText(about: AskedAbout, listName: string | null): string {
  if (!('substep' in about)) return askedStepsText(about, listName);
  const { step, substep } = about;
  return `${substep.done ? 'done sub-step' : 'sub-step'} ${substepNumber(step, substep)} "${pastableText(substep.text)}" of step ${String(step.position)}${ofList(listName)} "${pastableText(step.text)}"`;
}

function askedStepsText([first, ...others]: AskedSteps, listName: string | null): string {
  if (others.length === 0) {
    const about = first.done ? 'done step' : 'step';
    return `${about} ${String(first.position)}${ofList(listName)} "${pastableText(first.text)}"`;
  }
  const named = [first, ...others].map(
    (step) => `${String(step.position)} "${pastableText(step.text)}"${step.done ? ' (done)' : ''}`,
  );
  return `steps ${named.join(', ')}${ofList(listName)}`;
}

function answerOnly(about: AskedAbout): string {
  if ('substep' in about) {
    return about.substep.done
      ? 'Answer it; do not reopen or redo the sub-step.'
      : 'Answer it; do not start work on the sub-step.';
  }
  const [first, ...others] = about;
  if (others.length > 0) return 'Answer it; do not start, reopen or redo these steps.';
  return first.done
    ? 'Answer it; do not reopen or redo the step.'
    : 'Answer it; do not start work on the step.';
}

export function stepQuestionMessage(
  cardId: number,
  about: AskedAbout,
  question: string,
  listName: string | null = null,
): string {
  return `Question about ${askedText(about, listName)} on card #${String(cardId)}: ${withoutClosingPunctuation(pastableText(question))}. ${answerOnly(about)}`;
}

const quotedAnswerLimit = 300;

function quotedAnswer(answer: string | null): string {
  if (answer === null) return 'have not answered yet';
  const text = pastableText(answer);
  const shortened =
    text.length > quotedAnswerLimit ? `${text.slice(0, quotedAnswerLimit).trimEnd()}…` : text;
  return `answered "${shortened}"`;
}

export function stepFollowUpMessage(
  cardId: number,
  about: AskedAbout,
  earlier: QuestionExchange,
  question: string,
  listName: string | null = null,
): string {
  return `Follow-up about ${askedText(about, listName)} on card #${String(cardId)}. You were asked "${withoutClosingPunctuation(pastableText(earlier.question))}" and ${quotedAnswer(earlier.answer)} Now: ${withoutClosingPunctuation(pastableText(question))}. ${answerOnly(about)}`;
}

export function planRefreshMessage(cardId: number): string {
  return `Review our conversation so far against the plan of card #${String(cardId)} (\`tabline card show\`). Update the plan with tabline so it matches what we have agreed and done: add missing steps (\`tabline plan add\`), reword steps whose scope changed (\`tabline plan edit\`), check finished ones (\`tabline plan check\`), remove steps that were dropped (\`tabline plan remove\`), keep the order as the order of work (\`tabline plan move\`). Do not start new work; reply with one short line saying what you changed.`;
}

export function workingListChangedMessage(
  cardId: number,
  workingList: string,
  previousList: string | null,
): string {
  const previous =
    previousList === null
      ? 'The previous working list was deleted with its steps, so stop any work on them.'
      : `Steps you were given without a list are in list ${spokenListName(previousList)}, so pass \`${listOption(previousList).trim()}\` for them.`;
  return `The working list of card #${String(cardId)} is now ${spokenListName(workingList)}: \`tabline card show\` and \`tabline plan\` without \`--list\` now act on it. ${previous} Do not start new work because of this; reply with one short line.`;
}
