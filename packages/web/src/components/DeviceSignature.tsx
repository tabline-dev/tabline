import type { PlanItem, Substep } from '@tracker/core/types';
import { type AuthorNames, authorName, isDevice, useAuthors } from '../authors.ts';

type Signed = Pick<PlanItem | Substep, 'addedBy' | 'editedBy' | 'doneBy'>;

export function deviceSignatureOf(signed: Signed, authors: AuthorNames): string | null {
  const deeds = [
    { deed: 'done by', by: signed.doneBy },
    { deed: 'edited by', by: signed.editedBy },
    { deed: 'added by', by: signed.addedBy },
  ];
  const shown = deeds.find(({ by }) => by !== null && isDevice(by) && by !== authors.viewer);
  if (shown === undefined || shown.by === null) return null;
  return `${shown.deed} ${authorName(shown.by, authors)}`;
}

export function DeviceSignature({ signed }: { readonly signed: Signed }) {
  const signature = deviceSignatureOf(signed, useAuthors());
  return signature === null ? null : <span className="device-signature">{signature}</span>;
}
