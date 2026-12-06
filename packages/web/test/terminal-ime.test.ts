import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { followImeTyping, keystrokesBetween } from '../src/terminal-ime.ts';
import {
  createGboard,
  pastedTextOf,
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
    expect(keystrokesBetween('я печатпю', 'я печатаю')).toEqual([erase, erase, 'а', 'ю']);
  });

  it('turns a space before a comma into the comma and a space', () => {
    expect(keystrokesBetween('текст ', 'текст, ')).toEqual([erase, ',', ' ']);
  });

  it('counts a character outside the basic plane as one key to erase', () => {
    expect(keystrokesBetween('ok 👍', 'ok ')).toEqual([erase]);
  });

  it('never splits a character outside the basic plane when two of them share a half', () => {
    expect(keystrokesBetween('👍', '👎')).toEqual([erase, '👎']);
  });

  it('erases an emoji with a skin tone as the one character a line editor sees', () => {
    expect(keystrokesBetween('ok 👍🏽', 'ok ')).toEqual([erase]);
  });

  it('types an emoji with a skin tone as one key', () => {
    expect(keystrokesBetween('ok ', 'ok 👍🏽!')).toEqual(['👍🏽', '!']);
  });

  it('types each added character as its own key, as if typed one at a time', () => {
    expect(keystrokesBetween('', '/exit')).toEqual(['/', 'e', 'x', 'i', 't']);
  });

  it('sends a typed line break as Enter', () => {
    expect(keystrokesBetween('ls', 'ls\n')).toEqual(['\r']);
  });
});

interface FakeXterm {
  readonly host: HTMLElement;
  readonly textarea: HTMLTextAreaElement;
  readonly seen: string[];
  readonly pasted: string[];
}

function fakeXterm(): FakeXterm {
  const host = document.createElement('section');
  const textarea = document.createElement('textarea');
  host.append(textarea);
  document.body.append(host);
  const seen: string[] = [];
  const pasted: string[] = [];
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
  textarea.addEventListener('paste', (event) => {
    pasted.push(pastedTextOf(event));
    textarea.value = '';
    event.stopPropagation();
  });
  textarea.addEventListener('contextmenu', () => {
    textarea.value = 'selected text';
    textarea.select();
  });
  return { host, textarea, seen, pasted };
}

describe('followImeTyping', () => {
  let xterm: FakeXterm;
  let typed: string[];
  let stop: () => void;

  beforeEach(() => {
    xterm = fakeXterm();
    typed = [];
    stop = followImeTyping(xterm.host, xterm.textarea, (data) => {
      typed.push(data);
    });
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
    expect(typed.slice(-3)).toEqual(['а', 'ю', ' ']);
  });

  it('moves the space after a word behind the comma Gboard puts there, without retyping the line', async () => {
    const gboard = createGboard(xterm.textarea);
    await gboard.type(typedWord('текст'));
    typed.length = 0;
    await gboard.type([['batch', [['deleteBack'], ['commit', ', ']]]]);
    expect(typed).toEqual(['\u007f', ',', ' ']);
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
    expect(typed.join('')).toBe('\u007f\u007f\u007f\u007f\u007fтекст ');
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

  it('leaves a desktop input method, whose keys read Process, to xterm', async () => {
    await createGboard(xterm.textarea).type([
      ['desktopIme', ['compose', 'n']],
      ['desktopIme', ['compose', 'ni']],
      ['desktopIme', ['commit', '你']],
    ]);
    expect(typed).toEqual([]);
    expect(xterm.seen).toContain('compositionend');
    expect(xterm.seen).toContain('input');
  });

  it('leaves text that comes without an Android keyboard key, as on iOS, to xterm', async () => {
    await createGboard(xterm.textarea).type([
      ['withoutKey', ['commit', 'helo']],
      ['withoutKey', ['replaceWord', 'helo', 'hello']],
    ]);
    expect(typed).toEqual([]);
    expect(xterm.seen.filter((type) => type === 'input')).toHaveLength(2);
  });

  it('keeps following Gboard edits that arrive without a key once Gboard has typed', async () => {
    const gboard = createGboard(xterm.textarea);
    await gboard.type(typedWord('helo'));
    await gboard.type([['withoutKey', ['replaceWord', 'helo', 'hello']]]);
    expect(screenLineOf(typed)).toBe('hello ');
  });

  it('erases and retypes a word Gboard replaces with insertReplacementText', async () => {
    const gboard = createGboard(xterm.textarea);
    await gboard.type(typedWord('тест'));
    typed.length = 0;
    await gboard.type([['replaceWord', 'тест', 'текст']]);
    expect(typed).toEqual(['\u007f', '\u007f', '\u007f', 'к', 'с', 'т', ' ']);
  });

  it('leaves a paste to xterm, which already sent it, instead of typing it again', async () => {
    const gboard = createGboard(xterm.textarea);
    await gboard.type(typedWord('echo'));
    typed.length = 0;
    await gboard.type([['paste', 'pasted words']]);
    expect(xterm.pasted).toEqual(['pasted words']);
    expect(typed).toEqual([]);
  });

  it('types only the next letter after a paste, from the text the paste left behind', async () => {
    const gboard = createGboard(xterm.textarea);
    await gboard.type(typedWord('echo'));
    await gboard.type([['paste', 'pasted words']]);
    typed.length = 0;
    await gboard.type([['compose', 'x']]);
    expect(typed).toEqual(['x']);
  });

  it('types only the next letter after a long press puts a selection in the textarea', async () => {
    const gboard = createGboard(xterm.textarea);
    await gboard.type(typedWord('git'));
    await gboard.type(typedWord('status'));
    await gboard.type([['longPress']]);
    typed.length = 0;
    await gboard.type([['compose', 'x']]);
    expect(typed).toEqual(['x']);
  });

  it('erases none of a long-press selection that Gboard types over, since it never reached the session', async () => {
    const gboard = createGboard(xterm.textarea);
    await gboard.type(typedWord('git'));
    await gboard.type([['longPress']]);
    typed.length = 0;
    await gboard.type([
      ['withoutKey', ['replaceWord', 'selected text', '']],
      ['compose', 'x'],
    ]);
    expect(typed).toEqual(['x']);
  });

  it('still erases what Gboard typed after a long press', async () => {
    const gboard = createGboard(xterm.textarea);
    await gboard.type([['longPress']]);
    await gboard.type(typedWord('ab'));
    typed.length = 0;
    await gboard.type([['deleteBack'], ['deleteBack'], ['deleteBack'], ['deleteBack']]);
    expect(typed).toEqual(['\u007f', '\u007f', '\u007f']);
  });

  it('stops following the textarea once stopped', async () => {
    stop();
    await createGboard(xterm.textarea).type(typedWord('на'));
    expect(typed).toEqual([]);
  });
});
