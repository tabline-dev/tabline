import { describe, expect, it } from 'vitest';
import { readClaudePrompt, sendPastDraft } from '../src/claude-prompt.ts';
import { type Tmux, tmuxAvailable } from '../src/tmux.ts';
import { fakeClaude, privateTmux, waitFor } from './tmux-harness.ts';

const border = '─'.repeat(40);
const footer = '  auto mode on (shift+tab to cycle)';

function screenOf(
  rows: readonly string[],
  surroundings: { readonly notice?: string; readonly top?: string } = {},
): string {
  return [surroundings.notice ?? '', surroundings.top ?? border, ...rows, border, footer].join(
    '\n',
  );
}

describe('readClaudePrompt', () => {
  it('sees no draft at an empty prompt', () => {
    expect(readClaudePrompt(screenOf(['❯\u00a0\u001b[7m \u001b[0m']), 2)).toEqual({
      draft: 'none',
      stashed: false,
    });
  });

  it('does not take the dim hint of an empty prompt for a draft', () => {
    const hint = '❯\u00a0\u001b[7m\u001b[39mP\u001b[0;2mress up to edit queued messages\u001b[0m';
    expect(readClaudePrompt(screenOf([hint]), 2)?.draft).toBe('none');
  });

  it('does not take the grey hint of an empty prompt for a draft while a message waits in the queue', () => {
    const hint =
      '\u001b[38;5;248m❯\u00a0\u001b[39m\u001b[38;5;246mPress up to edit queued messages\u001b[39m';
    expect(readClaudePrompt(screenOf([hint]), 2)?.draft).toBe('none');
  });

  it('sees a draft typed after a grey prompt mark', () => {
    const draft = '\u001b[38;5;248m❯\u00a0\u001b[39mmy draft';
    expect(readClaudePrompt(screenOf([draft]), 2)?.draft).toBe('text');
  });

  it('sees a draft whose cursor stands at its start', () => {
    const draft = '\u001b[38;5;248m❯\u00a0\u001b[7m\u001b[39mm\u001b[0my draft';
    expect(readClaudePrompt(screenOf([draft]), 2)?.draft).toBe('text');
  });

  it('sees a draft of several lines from its last, empty line', () => {
    expect(readClaudePrompt(screenOf(['❯\u00a0line one', '  line two', '  ']), 4)?.draft).toBe(
      'text',
    );
  });

  it('sees a draft too tall for the prompt, whose first line is scrolled away', () => {
    const top = `─── ↑ 21 more ${border}`;
    expect(readClaudePrompt(screenOf(['  row 22', '  row 23'], { top }), 3)?.draft).toBe('text');
  });

  it('reads the prompt of a named session, whose name stands in the upper border', () => {
    const top = `${border} demo name ─`;
    expect(readClaudePrompt(screenOf(['❯\u00a0my draft'], { top }), 2)?.draft).toBe('text');
  });

  it.each(['!\u00a0ls -la', '❯\u00a0/model'])('tells the command %s from plain text', (row) => {
    expect(readClaudePrompt(screenOf([row]), 2)?.draft).toBe('command');
  });

  it('sees that another draft is already stashed', () => {
    const notice = '      draft restored · draft stashed';
    expect(readClaudePrompt(screenOf(['❯\u00a0second'], { notice }), 2)).toEqual({
      draft: 'text',
      stashed: true,
    });
  });

  it('finds no prompt in a question with options', () => {
    expect(readClaudePrompt(screenOf(['❯ 1. Yes', '  2. No']), 2)).toBeNull();
  });

  it('finds no prompt on the screen of another program', () => {
    expect(readClaudePrompt('$ ls\nfile', 1)).toBeNull();
  });
});

interface PromptStandIn {
  readonly draft?: string;
  readonly stash?: string;
  readonly ignoresStashKey?: boolean;
}

const standInSource = `
let [draft, stash, ignoresStashKey] = JSON.parse(process.env.PROMPT);
const sent = [];
const border = '─'.repeat(40);
const draw = () => process.stdout.write('\\u001b[2J\\u001b[H' + [
  ...sent.map((text) => 'SENT ' + text),
  stash === '' ? '' : 'draft stashed',
  border, (draft.startsWith('!') ? '!' : '❯') + '\\u00a0' + draft.replace(/^!/, ''), border,
].join('\\r\\n') + '\\u001b[1A');
const press = (key) => {
  if (key === '\\u0013') {
    if (ignoresStashKey) return;
    if (draft === '') [draft, stash] = [stash, ''];
    else [draft, stash] = ['', draft];
  } else if (key === '\\r') {
    sent.push(draft);
    draft = '';
    if (!/^[!/]/.test(stash)) [draft, stash] = [stash, ''];
  } else draft += key;
};
process.stdin.setRawMode(true);
process.stdin.on('data', (data) => {
  for (const key of data.toString().replace(/\\u001b\\[20[01]~/g, '')) press(key);
  draw();
});
process.stdout.write('\\u001b[?2004h');
draw();
`;

describe.skipIf(!tmuxAvailable())('sendPastDraft', () => {
  async function sessionWith(prompt: PromptStandIn) {
    const { tmux } = privateTmux();
    const state = JSON.stringify([
      prompt.draft ?? '',
      prompt.stash ?? '',
      prompt.ignoresStashKey ?? false,
    ]);
    const program = fakeClaude(
      `PROMPT='${state}' exec '${process.execPath}' -e "$(cat <<'SOURCE'\n${standInSource}\nSOURCE\n)"`,
    );
    tmux.run(['new-session', '-d', '-s', 'tabline-0a1b2c3d', '--', program]);
    await waitFor(() => screenIn(tmux).includes('───'));
    return tmux;
  }

  function screenIn(tmux: Tmux): string {
    return tmux.run(['capture-pane', '-p', '-t', '=tabline-0a1b2c3d:']);
  }

  it('sends only the message and leaves the draft at the prompt', async () => {
    const tmux = await sessionWith({ draft: 'my draft' });
    await sendPastDraft(tmux, 'tabline-0a1b2c3d', 'Work on step 2');
    await waitFor(() => screenIn(tmux).includes('❯\u00a0my draft'));
    expect(screenIn(tmux)).toMatch(/^SENT Work on step 2$/m);
  });

  it('brings back a shell command, which Claude Code keeps stashed', async () => {
    const tmux = await sessionWith({ draft: '!ls -la' });
    await sendPastDraft(tmux, 'tabline-0a1b2c3d', 'Work on step 2');
    await waitFor(() => screenIn(tmux).includes('!\u00a0ls -la'));
    expect(screenIn(tmux)).toMatch(/^SENT Work on step 2$/m);
  });

  it('does not pull a stashed draft into the message when the prompt is empty', async () => {
    const tmux = await sessionWith({ stash: 'kept for later' });
    await sendPastDraft(tmux, 'tabline-0a1b2c3d', 'Work on step 2');
    await waitFor(() => screenIn(tmux).includes('SENT'));
    expect(screenIn(tmux)).toMatch(/^SENT Work on step 2$/m);
  });

  it('sends nothing when stashing the draft would lose an earlier stashed one', async () => {
    const tmux = await sessionWith({ draft: 'second', stash: 'first' });
    await expect(sendPastDraft(tmux, 'tabline-0a1b2c3d', 'Work on step 2')).rejects.toThrow(
      'unsent text at its prompt',
    );
    expect(screenIn(tmux)).toContain('❯\u00a0second');
    expect(screenIn(tmux)).not.toContain('SENT');
  });

  it('sends nothing when the stash key does not clear the prompt', async () => {
    const tmux = await sessionWith({ draft: 'my draft', ignoresStashKey: true });
    await expect(sendPastDraft(tmux, 'tabline-0a1b2c3d', 'Work on step 2')).rejects.toThrow(
      'unsent text at its prompt',
    );
    expect(screenIn(tmux)).not.toContain('SENT');
  });
});
