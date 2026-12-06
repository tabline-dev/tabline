import type { CardStatus } from '@tracker/core/types';

export const cardStatusLabels: Readonly<Record<CardStatus, string>> = {
  backlog: 'Backlog',
  in_progress: 'In progress',
  done: 'Done',
};
