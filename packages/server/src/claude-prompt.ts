import { setTimeout as waitMs } from 'node:timers/promises';
import { stripVTControlCharacters } from 'node:util';
import { HttpError } from './http-json.ts';
import {
  exactPaneTarget,
  type PasteOutcome,
  pasteIntoPane,
  sendKeyToPane,
  type Tmux,
} from './tmux.ts';

export interface ClaudePrompt {
  readonly draft: 'none' | 'text' | 'command';
  readonly stashed: boolean;
}

const promptPollMs = 50;
const promptWaitMs = 2000;
const borderStart = '───';
const escapeCode = '\u001b';
const fadedText = new RegExp(
  `${escapeCode}\\[(?:(?:0;)?2|90|38;5;(?:23[2-9]|24\\d|25[0-5]))m[^${escapeCode}]*`,
  'g',
);

function isLowerBorder(line: string): boolean {
  return /^─{3,}$/.test(line.trimEnd());
}

function firstRowOf(line: string): { readonly mark: string; readonly text: string } | null {
  const [, mark, text] = /^([❯!])\u00a0(.*?) *$/.exec(line) ?? [];
  return mark === undefined || text === undefined ? null : { mark, text };
}

function isPlaceholder(styledRow: string): boolean {
  const afterMark = styledRow.slice(styledRow.indexOf('\u00a0') + 1);
  const typed = afterMark.replace(fadedText, '');
  if (typed === afterMark) return false;
  return stripVTControlCharacters(typed).trim().length <= 1;
}

export function readClaudePrompt(styledScreen: string, cursorRow: number): ClaudePrompt | null {
  const styledRows = styledScreen.split('\n');
  const rows = styledRows.map((row) => stripVTControlCharacters(row));
  const top = rows.findLastIndex((row, index) => index < cursorRow && row.startsWith(borderStart));
  const bottom = rows.findIndex((row, index) => index > cursorRow && isLowerBorder(row));
  if (top === -1 || bottom === -1) return null;
  const stashed = /\bdraft stashed\s*$/.test(rows[top - 1] ?? '');
  const first = firstRowOf(rows[top + 1] ?? '');
  if (first === null) {
    return /^─+ ↑ \d+ more /.test(rows[top] ?? '') ? { draft: 'text', stashed } : null;
  }
  if (first.mark === '!') return { draft: 'command', stashed };
  if (bottom === top + 2 && (first.text === '' || isPlaceholder(styledRows[top + 1] ?? ''))) {
    return { draft: 'none', stashed };
  }
  return { draft: first.text.startsWith('/') ? 'command' : 'text', stashed };
}

async function claudePromptIn(tmux: Tmux, target: string): Promise<ClaudePrompt | null> {
  const pane = exactPaneTarget(target);
  const cursorRow = await tmux.runAsync(['display-message', '-p', '-t', pane, '#{cursor_y}']);
  const screen = await tmux.runAsync(['capture-pane', '-e', '-p', '-t', pane]);
  return readClaudePrompt(screen, Number(cursorRow.trim()));
}

async function promptBecomesEmptyWithStash(tmux: Tmux, target: string): Promise<boolean> {
  const deadline = Date.now() + promptWaitMs;
  while (Date.now() < deadline) {
    await waitMs(promptPollMs);
    const prompt = await claudePromptIn(tmux, target);
    if (prompt?.draft === 'none' && prompt.stashed) return true;
  }
  return false;
}

function refuseToMixWithDraft(): never {
  throw new HttpError(
    409,
    'The session has unsent text at its prompt that the board could not set aside; send it or clear it first',
    'unsent-draft',
  );
}

async function bringCommandBack(tmux: Tmux, target: string): Promise<void> {
  try {
    if (await promptBecomesEmptyWithStash(tmux, target)) await sendKeyToPane(tmux, target, 'C-s');
  } catch {
    return;
  }
}

export async function sendPastDraft(
  tmux: Tmux,
  target: string,
  message: string,
): Promise<PasteOutcome> {
  const prompt = await claudePromptIn(tmux, target);
  if (prompt === null || prompt.draft === 'none') return await pasteIntoPane(tmux, target, message);
  if (prompt.stashed) refuseToMixWithDraft();
  await sendKeyToPane(tmux, target, 'C-s');
  if (!(await promptBecomesEmptyWithStash(tmux, target))) refuseToMixWithDraft();
  const outcome = await pasteIntoPane(tmux, target, message);
  if (outcome === 'submitted' && prompt.draft === 'command') await bringCommandBack(tmux, target);
  return outcome;
}
