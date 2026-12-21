import { describe, expect, it } from 'vitest';
import { pasteIntoPane, type Tmux, tmuxAvailable, UnsafeTmuxArgument } from '../src/tmux.ts';
import { privateTmux, recordingProgram, waitFor } from './tmux-harness.ts';

const pasteStart = '\u001b[200~';
const pasteEnd = '\u001b[201~';

describe.skipIf(!tmuxAvailable())('pasteIntoPane', () => {
  async function sessionRunningRecorder() {
    const recorder = recordingProgram();
    const { tmux } = privateTmux();
    tmux.run(['new-session', '-d', '-s', 'tabline-0a1b2c3d', '--', recorder.program]);
    await waitFor(recorder.ready);
    return { tmux, recorder };
  }

  it('pastes the text as one bracketed paste followed by Enter', async () => {
    const { tmux, recorder } = await sessionRunningRecorder();
    await pasteIntoPane(tmux, 'tabline-0a1b2c3d', 'Work on step 2; then stop');
    await waitFor(() => recorder.received().endsWith('\r'));
    expect(recorder.received()).toBe(`${pasteStart}Work on step 2; then stop${pasteEnd}\r`);
  });

  it('keeps the lines of a message inside the one paste', async () => {
    const { tmux, recorder } = await sessionRunningRecorder();
    await pasteIntoPane(tmux, 'tabline-0a1b2c3d', 'Steps:\n1. Patch\n2. Ship');
    await waitFor(() => recorder.received().endsWith(`${pasteEnd}\r`));
    expect(recorder.received()).toBe(`${pasteStart}Steps:\r1. Patch\r2. Ship${pasteEnd}\r`);
  });

  it('reaches a pane named by its pane id', async () => {
    const { tmux, recorder } = await sessionRunningRecorder();
    const paneId = tmux
      .run(['display-message', '-p', '-t', '=tabline-0a1b2c3d:', '#{pane_id}'])
      .trim();
    await pasteIntoPane(tmux, paneId, 'Hello');
    await waitFor(() => recorder.received().endsWith('\r'));
    expect(recorder.received()).toBe(`${pasteStart}Hello${pasteEnd}\r`);
  });

  it('leaves no paste buffer behind', async () => {
    const { tmux } = await sessionRunningRecorder();
    await pasteIntoPane(tmux, 'tabline-0a1b2c3d', 'Hello');
    expect(tmux.run(['list-buffers']).trim()).toBe('');
  });

  it('leaves no paste buffer behind when the paste fails', async () => {
    const { tmux } = privateTmux();
    tmux.run(['new-session', '-d', '-s', 'work', '--', 'sleep', '30']);
    await expect(pasteIntoPane(tmux, 'tabline-0a1b2c3d', 'Hello')).rejects.toThrow();
    expect(tmux.run(['list-buffers']).trim()).toBe('');
  });

  it('pastes into the exact session, not one whose name merely starts the same', async () => {
    const { tmux } = privateTmux();
    tmux.run(['new-session', '-d', '-s', 'tabline-0a1b2c3d0', '--', 'sleep', '30']);
    await expect(pasteIntoPane(tmux, 'tabline-0a1b2c3d', 'Hello')).rejects.toThrow();
  });
});

describe('pasteIntoPane targets', () => {
  it('refuses a target that is not a board session or pane id', async () => {
    const { tmux } = privateTmux();
    await expect(pasteIntoPane(tmux, 'work', 'Hello')).rejects.toThrow(UnsafeTmuxArgument);
  });
});

describe('pasteIntoPane when Enter cannot be pressed', () => {
  it('reports the text as pasted but not submitted instead of failing', async () => {
    const commands: string[] = [];
    const tmux: Tmux = {
      baseArgs: [],
      socketPath: '/tmp/tabline-test-none',
      run: () => '',
      runAsync: (args) => {
        commands.push(args[0] ?? '');
        return args[0] === 'send-keys'
          ? Promise.reject(new Error('tmux send-keys failed'))
          : Promise.resolve('');
      },
    };
    expect(await pasteIntoPane(tmux, '%3', 'Hello')).toBe('pasted-without-enter');
    expect(commands).toEqual(['load-buffer', 'paste-buffer', 'send-keys']);
  });
});
