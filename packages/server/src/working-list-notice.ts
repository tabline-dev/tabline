import { getPlanList, workingListIdOf } from '@tracker/core';
import { currentSessionOfCard, deliverMessage, type StepSender } from './send-steps.ts';
import { workingListChangedMessage } from './step-message.ts';

export async function tellSessionWorkingListChanged(
  sender: StepSender,
  cardId: number,
  previousList: string | null,
): Promise<void> {
  const session = currentSessionOfCard(sender.db, cardId);
  if (session === undefined || session.state === 'paused') return;
  const workingList = getPlanList(sender.db, cardId, workingListIdOf(sender.db, cardId)).name;
  const message = workingListChangedMessage(cardId, workingList, previousList);
  await sender.sends.hold(session.id, async () => {
    const current = currentSessionOfCard(sender.db, cardId);
    if (current === undefined || current.state === 'paused') return;
    try {
      await deliverMessage(sender, current, message);
    } catch {
      return;
    }
  });
}
