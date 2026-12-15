import type { GroupName } from './groups.ts';

export interface StateLegendEntry {
  readonly name: string;
  readonly group: GroupName;
  readonly meaning: string;
}

export const stateLegendEntries: readonly StateLegendEntry[] = [
  {
    name: 'Asking',
    group: 'needs-you',
    meaning:
      'Claude needs your answer or a permission. Counts as needing you and sends a notification.',
  },
  {
    name: 'Working',
    group: 'working',
    meaning:
      'A prompt or a tool call is in progress, or the turn is done but agents still work in the background. The number says how many.',
  },
  {
    name: 'Paused',
    group: 'paused',
    meaning: 'Held at the usage limit or paused from the board until it is resumed.',
  },
  {
    name: 'Ready',
    group: 'ready',
    meaning: 'The turn is done and Claude asked nothing. No notification is sent.',
  },
  {
    name: 'Idle',
    group: 'idle',
    meaning: 'Claude Code reported the session idle after a finished turn.',
  },
  {
    name: 'Ended',
    group: 'idle',
    meaning: 'The session closed. Resume starts it again.',
  },
];
