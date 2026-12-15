import type { StepQueueMark } from '@tracker/core/step-status';
import { agentsAwaitedBy, type PlanItem, type Session } from '@tracker/core/types';
import { clockTime, timeSince } from '../time.ts';

export interface WorkingStepList {
  readonly name: string;
  readonly steps: readonly PlanItem[];
}

export interface StepProgressFacts {
  readonly step: PlanItem;
  readonly session: Session | null;
  readonly openQuestion: boolean;
  readonly working: WorkingStepList | null;
  readonly queueMarks: ReadonlyMap<number, StepQueueMark>;
  readonly now: number;
}

export interface StepProgressLine {
  readonly label: string;
  readonly text: string;
}

const briefLength = 100;
const minuteMs = 60_000;
const hourMinutes = 60;
const dayMinutes = 24 * hourMinutes;

function brief(text: string): string {
  const firstLine = text.split('\n', 1)[0]?.trim() ?? '';
  const characters = Array.from(firstLine);
  if (characters.length <= briefLength) return firstLine;
  return `${characters.slice(0, briefLength - 1).join('')}…`;
}

function durationText(sinceIso: string, now: number): string {
  const minutes = Math.max(Math.floor((now - Date.parse(sinceIso)) / minuteMs), 0);
  if (minutes < 1) return 'under a minute';
  if (minutes < hourMinutes) return `${String(minutes)} min`;
  if (minutes < dayMinutes) {
    const rest = minutes % hourMinutes;
    const hours = `${String(Math.floor(minutes / hourMinutes))} h`;
    return rest === 0 ? hours : `${hours} ${String(rest)} min`;
  }
  return `${String(Math.floor(minutes / dayMinutes))} d`;
}

function pausedText(session: Session): string {
  if (session.pauseReason === 'manual') return 'paused by you';
  if (session.pauseReason === 'usage') {
    const until = session.pausedUntil === null ? '' : ` until ${clockTime(session.pausedUntil)}`;
    return `paused at the usage limit${until}`;
  }
  return 'paused';
}

const stateTexts: Readonly<Record<Session['state'], string>> = {
  working: 'working',
  asking: 'waiting for your answer',
  paused: 'paused',
  done: 'finished its turn',
  idle: 'idle',
  ended: 'ended',
};

function sessionText(session: Session | null, openQuestion: boolean): string {
  if (session === null) return 'not running';
  if (openQuestion || session.state === 'asking') {
    const question = session.askingMessage === null ? '' : brief(session.askingMessage);
    return question === '' ? stateTexts.asking : `${stateTexts.asking}: ${question}`;
  }
  if (session.state === 'paused') return pausedText(session);
  const agents = agentsAwaitedBy(session);
  if (agents > 0)
    return `waiting for ${String(agents)} ${agents === 1 ? 'agent' : 'agents'} at work`;
  return stateTexts[session.state];
}

function stoppedWorking(session: Session): boolean {
  return session.state === 'done' || session.state === 'idle';
}

function leftText(facts: StepProgressFacts): string {
  const queued = [...facts.queueMarks].filter(
    ([stepId, mark]) => stepId !== facts.step.id && mark.kind === 'queued',
  ).length;
  const open =
    facts.working?.steps.filter((other) => !other.done && other.id !== facts.step.id).length ?? 0;
  if (queued === 0 && open === 0) return 'nothing queued or open';
  const openPart = facts.working === null ? [] : [`${String(open)} open in ${facts.working.name}`];
  return [`${String(queued)} queued`, ...openPart].join(', ');
}

export function stepProgressLines(facts: StepProgressFacts): StepProgressLine[] {
  const { step, session, now } = facts;
  const lines: StepProgressLine[] = [];
  if (step.startedAt !== null && !Number.isNaN(Date.parse(step.startedAt))) {
    lines.push({
      label: 'In work',
      text: `${durationText(step.startedAt, now)}, since ${clockTime(step.startedAt)}`,
    });
  }
  lines.push({ label: 'Session', text: sessionText(session, facts.openQuestion) });
  if (session !== null) {
    lines.push({ label: 'Last activity', text: timeSince(session.lastActivityAt, now) });
    if (
      stoppedWorking(session) &&
      session.lastMessage !== null &&
      brief(session.lastMessage) !== ''
    ) {
      lines.push({ label: 'Last said', text: brief(session.lastMessage) });
    }
  }
  lines.push({ label: 'Left', text: leftText(facts) });
  return lines;
}
