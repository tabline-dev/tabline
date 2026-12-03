import { describe, expect, it } from 'vitest';
import { createExitGuard } from '../src/terminal-exit-guard.ts';

function forwardedAfter(typed: readonly string[], last = '\r'): boolean {
  const guard = createExitGuard();
  for (const data of typed) expect(guard.forwards(data)).toBe(true);
  return guard.forwards(last);
}

const typing = (text: string) => Array.from(text);

describe('the exit guard of the board terminal', () => {
  it.each([
    '/exit',
    '/quit',
    '  /exit',
    '/quit  ',
    ' /exit ',
    '/ex',
    '/exi',
    '/qu',
    '/qui',
    ' /exi ',
  ])('holds back the Enter that would submit %j', (line) => {
    expect(forwardedAfter(typing(line))).toBe(false);
  });

  it.each([
    '/e',
    '/q',
    '/exp',
    '/export',
    '/exits',
    '/quiet',
    'exit',
    '/exit now',
    'say /exit',
    '/Exit',
    '/help',
    '',
  ])('forwards the Enter that submits %j', (line) => {
    expect(forwardedAfter(typing(line))).toBe(true);
  });

  it('forwards every key of the line itself', () => {
    const guard = createExitGuard();
    expect(typing('/exit').map((key) => guard.forwards(key))).toEqual([
      true,
      true,
      true,
      true,
      true,
    ]);
  });

  it('follows Backspace while the line is typed', () => {
    expect(forwardedAfter([...typing('/exitx'), '\u007f'])).toBe(false);
    expect(forwardedAfter([...typing('/ex'), '\u007f'])).toBe(true);
    expect(forwardedAfter(['\u007f', ...typing('/quit')])).toBe(false);
  });

  it('keeps holding back Enter while the line still reads /exit', () => {
    const guard = createExitGuard();
    for (const key of typing('/exit')) guard.forwards(key);
    expect(guard.forwards('\r')).toBe(false);
    expect(guard.forwards('\r')).toBe(false);
  });

  it('starts a new line after an Enter it forwarded', () => {
    expect(forwardedAfter([...typing('hello'), '\r', ...typing('/exit')])).toBe(false);
  });

  it('does not take the line after a backslash and Enter, which continue the prompt, for a new one', () => {
    expect(forwardedAfter([...typing('hello\\'), '\r', ...typing('/exit')])).toBe(true);
  });

  it('keeps the line across Escape, so Escape and then Enter on /exit is still held back', () => {
    expect(forwardedAfter([...typing('/exit'), '\u001b'])).toBe(false);
    expect(forwardedAfter(['\u001b', ...typing('/quit')])).toBe(false);
    expect(forwardedAfter([...typing('hello'), '\u001b', ...typing('/exit')])).toBe(true);
  });

  it('takes the prompt to be empty when it attaches, so text already on it is not seen', () => {
    expect(forwardedAfter(typing('/exit'))).toBe(false);
  });

  it('keeps tracking through Shift+F3, which looks like a cursor position reply and changes no text', () => {
    expect(forwardedAfter([...typing('/ex'), '\u001b[1;2R', ...typing('it')])).toBe(false);
  });

  it('starts a new line after Ctrl+C, which clears the prompt', () => {
    expect(forwardedAfter([...typing('hello'), '\u0003', ...typing('/exit')])).toBe(false);
  });

  it.each([
    ['Left', '\u001b[D'],
    ['Up', '\u001b[A'],
    ['Home', '\u001b[H'],
    ['application-mode Up', '\u001bOA'],
    ['Tab', '\t'],
    ['Ctrl+D', '\u0004'],
    ['Alt+Enter', '\u001b\r'],
  ])('stops tracking after %s until the next submitted line', (_name, data) => {
    expect(forwardedAfter([...typing('/exit'), data])).toBe(true);
    expect(forwardedAfter([data, ...typing('/exit')])).toBe(true);
    expect(forwardedAfter([data, ...typing('/exit'), '\r', ...typing('/exit')])).toBe(false);
  });

  it.each([
    ['a plain paste', '/exit'],
    ['a bracketed paste', '\u001b[200~/exit\u001b[201~'],
    ['a pasted line with its Enter', '/exit\r'],
  ])('stops tracking after %s', (_name, data) => {
    expect(forwardedAfter([data])).toBe(true);
  });

  it('forwards a paste that contains /exit and an Enter as it is', () => {
    expect(createExitGuard().forwards('/exit\r')).toBe(true);
  });

  it.each([
    ['device attributes', '\u001b[?1;2c'],
    ['secondary device attributes', '\u001b[>0;276;0c'],
    ['a cursor position', '\u001b[24;80R'],
    ['a mode report', '\u001b[?2004;1$y'],
    ['a status report', '\u001b[0n'],
    ['a colour', '\u001b]10;rgb:ffff/ffff/ffff\u001b\\'],
    ['a colour ended by BEL', '\u001b]11;rgb:3030/0a0a/2424\u0007'],
    ['two replies at once', '\u001b[?1;2c\u001b[>0;276;0c'],
  ])('keeps tracking through the reply with %s that the terminal sends to tmux', (_name, data) => {
    expect(forwardedAfter([data, ...typing('/exit')])).toBe(false);
    expect(forwardedAfter([...typing('/ex'), data, ...typing('it')])).toBe(false);
  });

  it('keeps tracking through the focus reports the terminal sends', () => {
    expect(forwardedAfter(['\u001b[I', ...typing('/ex'), '\u001b[O', ...typing('it')])).toBe(false);
  });

  it('stops tracking after text typed through an input method', () => {
    expect(forwardedAfter(['日本', ...typing('/exit')])).toBe(true);
  });
});
