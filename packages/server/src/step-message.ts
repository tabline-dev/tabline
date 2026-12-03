import type { PlanItem } from '@tracker/core';

export type StepsChoice = 'open-steps' | 'chosen-steps';

function numbered(steps: readonly PlanItem[]): string {
  return steps.map((step) => `${String(step.position)}. ${step.text}`).join('\n');
}

export function stepsMessage(
  cardId: number,
  steps: readonly PlanItem[],
  choice: StepsChoice,
): string {
  const card = `tracker card #${String(cardId)}`;
  const [onlyStep] = steps;
  if (choice === 'chosen-steps' && steps.length === 1 && onlyStep !== undefined) {
    return `Work on step ${String(onlyStep.position)} of ${card} and keep the card current: ${onlyStep.text}`;
  }
  const which = choice === 'open-steps' ? 'the open steps' : 'these steps';
  return `Work on ${which} of ${card}, in order, and keep the card current:\n${numbered(steps)}`;
}
