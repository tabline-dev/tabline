import type { DatabaseSync } from 'node:sqlite';
import { type CardView, getCardView } from '@tracker/core';

const namesItsCard = /\bcard #\d+/;
const harnessMessage = /^\s*<task-notification>/;

const onlyForWork = 'A question or small talk that needs no work gets a plain answer and no step.';

const partsAsSubsteps =
  'Parts of one step are its sub-steps, `tabline plan add "<part>" --under <n>`, never separate steps numbered 1.1, 1.2 by hand. ' +
  'A stage of several steps is a list of its own, `tabline plan add-list "<stage>"`, never a "Stage 2: " prefix on each step.';

const severalStepsAtOnce =
  'If it asks for several steps, first run `tabline plan queue <n> <n>` with all their numbers: ' +
  'only then does the board show the ones you have not begun as queued.';

export const sharingRequestedFiles =
  'When the user asks for a file (a reply, a report, an export), run `tabline share <path> "<title>"` once it is written: ' +
  'only then does the board show it as shared, and naming its path in your reply is not enough. ' +
  'Do not share source code or your working files. ' +
  'Whenever a reply mentions a file the user may want to open, above all one you ask them to read or check, ' +
  'shared earlier or not, write its file name or path there, like `report.md`: the board turns it into a link that opens the file. ' +
  'A title or "on the card" alone gives the user nothing to click.';

export const askingTheUser =
  'A decision or an answer you need from the user goes through the AskUserQuestion tool, after `tabline plan start <n>` for the step it is about, ' +
  'never only as questions in the text of a reply: the board shows such a question on the card, and the user answers it there.';

export const namingSteps =
  'When a reply mentions work on the card, name it by its number there and its list, `step 20.6 of list Landing` ' +
  '(in Russian, `шаг 20.6 списка Landing`), with a list name of several words in quotes, `step 3 of list "Stage 4"`: ' +
  'the board turns that into a link to the step. ' +
  'Never refer to work by the numbering of your own message, like "items 2 and 3" (`пункты 2 и 3`): ' +
  'the board links those to unrelated steps 2 and 3. Work that is not on the card yet goes there first, or is named in words.';

const standingRules = `${sharingRequestedFiles} ${askingTheUser} ${namingSteps}`;

export const guidanceWithoutCard =
  'The user follows this session on the Tabline board, and it has no card yet. If this message asks for work, ' +
  'before starting it run `tabline card new "<title>" --item "<step>" --item "<step>"` with the steps you are going to take, ' +
  'or `tabline card take <id>` to continue an existing card; then `tabline plan start <n>` when you begin a step and ' +
  `\`tabline plan check <n>\` as soon as it is done. ${partsAsSubsteps} ${onlyForWork} ${standingRules}`;

function guidanceWithoutSteps(cardId: number): string {
  return (
    `The user follows this session on the Tabline board through card #${String(cardId)}, whose plan is still empty. ` +
    'If this message asks for work, before starting it write the steps you are going to take with ' +
    '`tabline plan add "<step>"`, one command per step; then `tabline plan start <n>` when you begin a step and ' +
    `\`tabline plan check <n>\` as soon as it is done. ${partsAsSubsteps} ${onlyForWork} ${standingRules}`
  );
}

function guidanceWithSteps(cardId: number, openCount: number): string {
  const open = openCount === 1 ? '1 open step' : `${String(openCount)} open steps`;
  return (
    `The user follows this session on the Tabline board through card #${String(cardId)} (${open}). ` +
    'If this message asks for work, before starting it find the step that covers it (`tabline card show`) or add what is missing ' +
    'with `tabline plan add "<step>"`; then `tabline plan start <n>` when you begin a step and ' +
    `\`tabline plan check <n>\` as soon as it is done. ${severalStepsAtOnce} ${partsAsSubsteps} ${onlyForWork} ${standingRules}`
  );
}

function guidanceForCard(view: CardView): string {
  const { items } = view;
  return items.length === 0
    ? guidanceWithoutSteps(view.card.id)
    : guidanceWithSteps(view.card.id, items.filter((item) => !item.done).length);
}

export function promptGuidanceOf(
  db: DatabaseSync,
  cardId: number | null,
  prompt: string | null,
): string | null {
  if (prompt !== null && harnessMessage.test(prompt)) return null;
  if (prompt !== null && namesItsCard.test(prompt)) return standingRules;
  return cardId === null ? guidanceWithoutCard : guidanceForCard(getCardView(db, cardId));
}
