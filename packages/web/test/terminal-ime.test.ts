import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { followImeTyping, keystrokesBetween } from '../src/terminal-ime.ts';
import {
  createGboard,
  screenLineOf,
  typedWord,
  userSentence,
  userSentenceOnGboard,
} from './gboard.ts';

const erase = '\u007f';

describe('keystrokesBetween', () => {
  it('types what was added at the end', () => {
    expect(keystrokesBetween('на ', 'на т')).toEqual(['т']);
  });

  it('sends nothing when the text did not change', () => {
    expect(keystrokesBetween('текст', 'текст')).toEqual([]);
  });

  it('erases what was removed from the end, one key per character', () => {
    expect(keystrokesBetween('текст ', 'текс')).toEqual([erase, erase]);
  });

  it('erases back to where a replaced word differs, then types the rest of the new word', () => {
    expect(keystrokesBetween('я печатпю', 'я печатаю')).toEqual([erase, erase, 'аю']);
  });

  it('turns a space before a comma into the comma and a space', () => {
    expect(keystrokesBetween('текст ', 'текст, ')).toEqual([erase, ', ']);
  });

  it('counts a character outside the basic plane as one key to erase', () => {
    expect(keystrokesBetween('ok 👍', 'ok ')).toEqual([erase]);
  });

  it('never splits a character outside the basic plane when two of them share a half', () => {
    expect(keystrokesBetween('👍', '👎')).toEqual([erase, '👎']);
  });

  it('sends a typed line break as Enter', () => {
    expect(keystrokesBetween('ls', 'ls\n')).toEqual(['\r']);
  });
});

interface FakeXterm {
  readonly host: HTMLElement;
  readonly textarea: HTMLTextAreaElement;
  readonly seen: string[];
}

function fakeXterm(): FakeXterm {
  const host = document.createElement('section');
  const textarea = document.createElement('textarea');
  host.append(textarea);
  document.body.append(host);
  const seen: string[] = [];
  for (const type of [
    'keydown',
    'input',
    'compositionstart',
    'compositionupdate',
    'compositionend',
  ]) {
    textarea.addEventListener(
      type,
      (event) => {
        seen.push(type);
        if (event instanceof KeyboardEvent && event.key === 'Enter') textarea.value = '';
      },
      true,
    );
  }
  textarea.addEventListener('blur', () => {
    textarea.value = '';
  });
  return { host, textarea, seen };
}

describe('followImeTyping', () => {
  let xterm: FakeXterm;
  let typed: string[];
  let touchTyping: boolean;
  let stop: () => void;

  beforeEach(() => {
    xterm = fakeXterm();
    typed = [];
    touchTyping = true;
    stop = followImeTyping(
      xterm.host,
      xterm.textarea,
      (data) => {
        typed.push(data);
      },
      () => touchTyping,
    );
  });

  afterEach(() => {
    stop();
    xterm.host.remove();
  });

  it('types the user sentence exactly as Gboard composed and corrected it', async () => {
    await createGboard(xterm.textarea).type(userSentenceOnGboard);
    expect(screenLineOf(typed)).toBe(userSentence);
  });

  it('types the user sentence when the keyboard sends its key a task before the text', async () => {
    await createGboard(xterm.textarea).type(userSentenceOnGboard, { keyDownInItsOwnTask: true });
    expect(screenLineOf(typed)).toBe(userSentence);
  });

  it('types each letter as Gboard composes it and the space that commits the word', async () => {
    await createGboard(xterm.textarea).type(typedWord('на'));
    expect(typed).toEqual(['н', 'а', ' ']);
  });

  it('corrects a word Gboard autocorrects on the space by erasing only where it differs', async () => {
    await createGboard(xterm.textarea).type(typedWord('печатпю', 'печатаю'));
    expect(typed.join('')).toBe('печатпю\u007f\u007fаю ');
  });

  it('moves the space after a word behind the comma Gboard puts there, without retyping the line', async () => {
    const gboard = createGboard(xterm.textarea);
    await gboard.type(typedWord('текст'));
    typed.length = 0;
    await gboard.type([['batch', [['deleteBack'], ['commit', ', ']]]]);
    expect(typed).toEqual(['\u007f', ', ']);
  });

  it('replaces a committed word with the suggestion tapped after it', async () => {
    const gboard = createGboard(xterm.textarea);
    await gboard.type(typedWord('тест'));
    typed.length = 0;
    await gboard.type([
      [
        'batch',
        [
          ['deleteBack'],
          ['deleteBack'],
          ['deleteBack'],
          ['deleteBack'],
          ['deleteBack'],
          ['commit', 'текст '],
        ],
      ],
    ]);
    expect(typed).toEqual(['\u007f', '\u007f', '\u007f', '\u007f', '\u007f', 'текст ']);
  });

  it('erases a letter deleted inside the word being composed', async () => {
    await createGboard(xterm.textarea).type([
      ['compose', 'т'],
      ['compose', 'те'],
      ['compose', 'т'],
    ]);
    expect(typed).toEqual(['т', 'е', '\u007f']);
  });

  it('keeps every keyboard event of the typing away from xterm', async () => {
    await createGboard(xterm.textarea).type(userSentenceOnGboard);
    expect(xterm.seen).toEqual([]);
  });

  it('starts from an empty line after xterm sends Enter and clears its textarea', async () => {
    const gboard = createGboard(xterm.textarea);
    await gboard.type(typedWord('ls'));
    await gboard.type([['enter']]);
    typed.length = 0;
    await gboard.type(typedWord('pwd'));
    expect(typed).toEqual(['p', 'w', 'd', ' ']);
  });

  it('starts from an empty line after the terminal loses focus and xterm clears its textarea', async () => {
    const gboard = createGboard(xterm.textarea);
    await gboard.type(typedWord('ls'));
    xterm.textarea.focus();
    xterm.textarea.blur();
    typed.length = 0;
    await gboard.type(typedWord('pwd'));
    expect(typed).toEqual(['p', 'w', 'd', ' ']);
  });

  it('leaves every event to xterm and types nothing without a touch keyboard', async () => {
    touchTyping = false;
    await createGboard(xterm.textarea).type(typedWord('на'));
    expect(typed).toEqual([]);
    expect(xterm.seen).toContain('compositionend');
    expect(xterm.seen).toContain('input');
  });

  it('stops following the textarea once stopped', async () => {
    stop();
    await createGboard(xterm.textarea).type(typedWord('на'));
    expect(typed).toEqual([]);
  });
});
