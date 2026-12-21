import type { CardEvent, CardEventAction, CardEventSubject } from '@tracker/core/types';

const actionWords: Readonly<Record<CardEventAction, string>> = {
  added: 'added',
  edited: 'edited',
  checked: 'checked',
  unchecked: 'unchecked',
  moved: 'moved',
  deleted: 'deleted',
  restored: 'restored',
  started: 'started',
  paused: 'paused',
  resumed: 'resumed',
  returned: 'put back to waiting',
  sent: 'sent to the session',
  asked: 'asked the session about',
  ended: 'stopped',
};

const subjectWords: Readonly<Record<CardEventSubject, string>> = {
  card: 'the card',
  list: 'list',
  step: 'step',
  substep: 'sub-step',
  note: 'a note',
  session: 'a session',
};

const statusWords: Readonly<Record<string, string>> = {
  backlog: 'Backlog',
  in_progress: 'In progress',
  done: 'Done',
};

function listDeedOf({ action, text, before }: CardEvent): string {
  const deed = `${actionWords[action]} list ${text}`;
  if (before === null) return deed;
  if (action === 'edited') return `renamed list ${before} to ${text}`;
  return `${deed} with ${before} ${before === '1' ? 'step' : 'steps'}`;
}

function cardDeedOf({ action, text, before }: CardEvent): string {
  if (action === 'added') return 'created the card';
  if (action === 'edited') return 'renamed the card';
  return `moved the card from ${statusWords[before ?? ''] ?? ''} to ${statusWords[text] ?? text}`;
}

export function cardDeedText(event: CardEvent): string {
  const { action, subject, place, list, before } = event;
  if (subject === 'list') return listDeedOf(event);
  if (subject === 'card') return cardDeedOf(event);
  const number = place === null ? '' : ` ${place}`;
  const several = subject === 'step' && place?.includes(',') === true;
  const subjectWord = several ? 'steps' : subjectWords[subject];
  const ofList = list === null ? '' : ` of list ${list}`;
  const from = action === 'moved' && before !== null ? ` from ${before}` : '';
  return `${actionWords[action]} ${subjectWord}${number}${ofList}${from}`;
}

export interface CardEventDetail {
  readonly text: string | null;
  readonly before: string | null;
}

export function cardEventDetail({ action, subject, text, before }: CardEvent): CardEventDetail {
  if (subject === 'list') return { text: null, before: null };
  if (subject === 'card' && action === 'moved') return { text: null, before: null };
  if (subject === 'session') {
    return { text: text === '' ? null : text.slice(0, 8), before: null };
  }
  return { text, before: action === 'edited' ? before : null };
}
