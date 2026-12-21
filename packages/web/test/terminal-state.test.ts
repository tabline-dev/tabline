import { describe, expect, it } from 'vitest';
import {
  initialTerminalState,
  type TerminalEvent,
  type TerminalState,
  terminalReducer,
} from '../src/terminal-state.ts';

const run = (events: readonly TerminalEvent[], from: TerminalState = initialTerminalState) =>
  events.reduce(terminalReducer, from);

const open = (sessionId: string) => ({ kind: 'open', sessionId }) as const;

describe('terminalReducer', () => {
  it('counts every attach, so a repeated click on the same session remounts the view', () => {
    const attach: TerminalEvent = { type: 'attach', source: { sessionId: 's1' }, launched: false };
    const state = run([attach, attach]);
    expect(state.attempt).toBe(2);
    expect(state.source).toEqual({ sessionId: 's1' });
  });

  it('keeps a launched terminal and the disabled controls until the new session shows up', () => {
    const launched = run([{ type: 'attach', source: { target: 'tabline-1' }, launched: true }]);
    expect(run([{ type: 'action-changed', action: { kind: 'start' } }], launched)).toEqual(
      launched,
    );
    const shown = run([{ type: 'action-changed', action: open('s9') }], launched);
    expect(shown.launching).toBe(false);
    expect(shown.source).toEqual({ target: 'tabline-1' });
  });

  it('enables the controls again when the launched terminal closes', () => {
    const launched = run([{ type: 'attach', source: { target: 'tabline-1' }, launched: true }]);
    expect(run([{ type: 'closed' }], launched).launching).toBe(false);
  });

  it('keeps the source when the current session ends, so its last output stays visible', () => {
    const state = run([
      { type: 'attach', source: { sessionId: 's1' }, launched: false },
      { type: 'action-changed', action: { kind: 'resume', sessionId: 's1' } },
    ]);
    expect(state.source).toEqual({ sessionId: 's1' });
  });

  it('keeps the source when another session becomes current until the user picks it', () => {
    const state = run([
      { type: 'attach', source: { sessionId: 's1' }, launched: false },
      { type: 'action-changed', action: open('s2') },
    ]);
    expect(state.source).toEqual({ sessionId: 's1' });
  });

  it('replaces the kept source when the user attaches the next one', () => {
    const state = run([
      { type: 'attach', source: { sessionId: 's1' }, launched: false },
      { type: 'action-changed', action: { kind: 'resume', sessionId: 's1' } },
      { type: 'attach', source: { target: 'tabline-2' }, launched: true },
    ]);
    expect(state.source).toEqual({ target: 'tabline-2' });
  });

  it('keeps the source while the same session stays current', () => {
    const state = run([
      { type: 'attach', source: { sessionId: 's1' }, launched: false },
      { type: 'action-changed', action: open('s1') },
    ]);
    expect(state.source).toEqual({ sessionId: 's1' });
  });

  it('asks for focus after an attach and stops asking once it was focused', () => {
    const attached = run([{ type: 'attach', source: { sessionId: 's1' }, launched: false }]);
    expect(attached.focusPending).toBe(true);
    expect(run([{ type: 'focused' }], attached).focusPending).toBe(false);
  });
});
