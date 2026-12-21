import { createInterface } from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  databasePath,
  openDatabase,
  planListNamed,
  setPlanItemDone,
  setSessionState,
  startPlanItem,
  stepsOfList,
  trackerHome,
  workingListIdOf,
} from '@tracker/core';

const stepWorkMs = 3000;

const dim = (text: string) => `\u001b[2m${text}\u001b[22m`;
const accent = (text: string) => `\u001b[38;5;173m${text}\u001b[39m`;

const greeting = [
  `${accent('✻')} Demo session`,
  dim('  A stand-in for Claude Code on the tour.'),
  dim('  It needs no login and spends no usage.'),
  '',
  'Send me a step from the plan and watch it',
  'get checked off.',
  '',
].join('\n');

const cannedReplies = [
  'I am a stand-in for Claude on this tour, so I only work on plan steps. Send one with its arrow in the Plan.',
  'A real session would answer here. In the demo, try the arrow next to a step in the Plan.',
  'Nothing to do with that in the demo. Real sessions read what you type here, just like Claude Code.',
] as const;

const ofList = '(?: of list (?:"(?<quoted>[^"]+)"|(?<bare>\\S+)))?';
const singleStep = new RegExp(
  `^Work on step (\\d+)${ofList} of tracker card #\\d+ and keep the card current: (.*)$`,
);
const stepListStart = new RegExp(
  `^Work on (?:the open steps|these steps)${ofList} of tracker card #\\d+`,
);
const listedStep = /^(\d+)\. (.*)$/;
const cancelledStep = new RegExp(`^The user cancelled step (\\d+)${ofList} "`);

interface Step {
  readonly listId: number;
  readonly position: number;
  readonly text: string;
}

const [sessionId = ''] = process.argv.slice(2);
const cardId = Number(process.env['TABLINE_CARD_ID']);
const db = openDatabase(databasePath(trackerHome(process.env)));
const queue: Step[] = [];
let listing: number | null = null;
let working = false;
let repliesGiven = 0;

const terminal = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
terminal.setPrompt(`${accent('❯')} `);

function say(line: string): void {
  process.stdout.write(`\r\u001b[2K${line}\n`);
  terminal.prompt(true);
}

function setState(state: 'working' | 'done'): void {
  try {
    setSessionState(db, sessionId, state);
  } catch {
    return;
  }
}

function listIdNamed(match: RegExpExecArray): number | null {
  const name = match.groups?.['quoted'] ?? match.groups?.['bare'];
  try {
    return name === undefined ? workingListIdOf(db, cardId) : planListNamed(db, cardId, name).id;
  } catch {
    return null;
  }
}

function stillOpen(step: Step): boolean {
  const item = stepsOfList(db, cardId, step.listId).find(
    (candidate) => candidate.position === step.position,
  );
  return item !== undefined && !item.done;
}

async function workOn(step: Step): Promise<void> {
  say(`${accent('●')} Working on: ${step.text}`);
  startPlanItem(db, cardId, step.position, 'only-this', step.listId);
  await sleep(stepWorkMs);
  if (!stillOpen(step)) return;
  setPlanItemDone(db, cardId, step.position, true, sessionId, step.listId);
  say(`${accent('✓')} Done: ${step.text}`);
}

async function workThroughQueue(): Promise<void> {
  if (working) return;
  working = true;
  setState('working');
  for (let step = queue.shift(); step !== undefined; step = queue.shift()) {
    try {
      await workOn(step);
    } catch (error) {
      say(`Could not update the card: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  working = false;
  setState('done');
  say(dim('Waiting for the next step.'));
}

function enqueue(listId: number | null, position: number, text: string): void {
  if (listId === null) return;
  queue.push({ listId, position, text });
  void workThroughQueue();
}

function reply(line: string): void {
  const canned = cannedReplies[repliesGiven % cannedReplies.length] ?? '';
  repliesGiven += 1;
  say(dim(`› ${line}`));
  say(canned);
}

function readLine(raw: string): void {
  const line = raw.trim();
  const single = singleStep.exec(line);
  const listStart = stepListStart.exec(line);
  const listed = listing === null ? null : listedStep.exec(line);
  const cancelled = cancelledStep.exec(line);
  if (single !== null) enqueue(listIdNamed(single), Number(single[1]), single[4] ?? '');
  else if (listStart !== null) listing = listIdNamed(listStart);
  else if (listed !== null) enqueue(listing, Number(listed[1]), listed[2] ?? '');
  else if (line.startsWith('Run `tabline plan start')) listing = null;
  else if (cancelled !== null) {
    const position = Number(cancelled[1]);
    const listId = listIdNamed(cancelled);
    queue.splice(
      0,
      queue.length,
      ...queue.filter((step) => step.position !== position || step.listId !== listId),
    );
    say('Stopped that step.');
  } else if (line === '/exit') {
    say('Goodbye.');
    db.close();
    process.exit(0);
  } else if (line !== '' && !(listing !== null && raw.startsWith('  '))) {
    reply(line);
  } else {
    terminal.prompt(true);
  }
}

process.stdout.write(`${greeting}\n`);
terminal.prompt();
terminal.on('line', readLine);
terminal.on('SIGINT', () => {
  terminal.write('', { ctrl: true, name: 'u' });
  terminal.prompt(true);
});
terminal.on('close', () => {
  db.close();
  process.exit(0);
});
