import { createInterface } from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  databasePath,
  listPlanItems,
  openDatabase,
  setPlanItemDone,
  setSessionState,
  startPlanItem,
  trackerHome,
} from '@tracker/core';

const stepWorkMs = 3000;

const dim = (text: string) => `\u001b[2m${text}\u001b[22m`;
const accent = (text: string) => `\u001b[38;5;173m${text}\u001b[39m`;

const greeting = [
  accent('╭────────────────────────────────────────────────╮'),
  `${accent('│')} ${accent('✻')} Demo session                                 ${accent('│')}`,
  `${accent('│')}   ${dim('A stand-in for Claude Code on the tour.')}      ${accent('│')}`,
  `${accent('│')}   ${dim('It needs no login and spends no usage.')}       ${accent('│')}`,
  accent('╰────────────────────────────────────────────────╯'),
  '',
  'Send me a step from the plan and watch it get checked off.',
  '',
].join('\n');

const cannedReplies = [
  'I am a stand-in for Claude on this tour, so I only work on plan steps. Send one with its arrow in the Plan.',
  'A real session would answer here. In the demo, try the arrow next to a step in the Plan.',
  'Nothing to do with that in the demo. Real sessions read what you type here, just like Claude Code.',
] as const;

const singleStep = /^Work on step (\d+) of tracker card #\d+ and keep the card current: (.*)$/;
const stepListStart = /^Work on (?:the open steps|these steps) of tracker card #\d+/;
const listedStep = /^(\d+)\. (.*)$/;
const cancelledStep = /^The user cancelled step (\d+) /;

interface Step {
  readonly position: number;
  readonly text: string;
}

const [sessionId = ''] = process.argv.slice(2);
const cardId = Number(process.env['TRK_CARD_ID']);
const db = openDatabase(databasePath(trackerHome(process.env)));
const queue: Step[] = [];
let listing = false;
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

function currentStepAt(position: number): Step | null {
  const item = listPlanItems(db, cardId).find((candidate) => candidate.position === position);
  return item === undefined || item.done ? null : { position, text: item.text };
}

async function workOn(step: Step): Promise<void> {
  say(`${accent('●')} Working on: ${step.text}`);
  startPlanItem(db, cardId, step.position);
  await sleep(stepWorkMs);
  if (currentStepAt(step.position) === null) return;
  setPlanItemDone(db, cardId, step.position, true, sessionId);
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

function enqueue(position: number, text: string): void {
  queue.push({ position, text });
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
  const listed = listing ? listedStep.exec(line) : null;
  const cancelled = cancelledStep.exec(line);
  if (single !== null) enqueue(Number(single[1]), single[2] ?? '');
  else if (stepListStart.test(line)) listing = true;
  else if (listed !== null) enqueue(Number(listed[1]), listed[2] ?? '');
  else if (line.startsWith('Run `trk plan start')) listing = false;
  else if (cancelled !== null) {
    const position = Number(cancelled[1]);
    queue.splice(0, queue.length, ...queue.filter((step) => step.position !== position));
    say('Stopped that step.');
  } else if (line === '/exit') {
    say('Goodbye.');
    db.close();
    process.exit(0);
  } else if (line !== '' && !(listing && raw.startsWith('  '))) {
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
