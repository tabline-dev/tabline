export type GboardEdit =
  | readonly ['compose', string]
  | readonly ['commit', string]
  | readonly ['recompose', string]
  | readonly ['deleteBack'];

export type GboardStep =
  | GboardEdit
  | readonly ['batch', readonly GboardEdit[]]
  | readonly ['enter'];

export interface GboardTiming {
  readonly keyDownInItsOwnTask: boolean;
}

const imeKeyCode = 229;
const enterKeyCode = 13;

function nextTask(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

function keyEvent(type: string, key: string, keyCode: number): KeyboardEvent {
  const event = new KeyboardEvent(type, { key, bubbles: true, cancelable: true, composed: true });
  Object.defineProperty(event, 'keyCode', { get: () => keyCode });
  return event;
}

export function createGboard(textarea: HTMLTextAreaElement) {
  let composition: { start: number; end: number } | null = null;
  const compositionEvent = (type: string, data: string) => {
    textarea.dispatchEvent(new CompositionEvent(type, { data, bubbles: true, composed: true }));
  };
  const caret = () => textarea.selectionEnd;
  const change = (
    inputType: string,
    data: string | null,
    start: number,
    end: number,
    text: string,
  ) => {
    const isComposing = composition !== null;
    textarea.dispatchEvent(
      new InputEvent('beforeinput', {
        inputType,
        data,
        isComposing,
        bubbles: true,
        cancelable: true,
        composed: true,
      }),
    );
    textarea.value = textarea.value.slice(0, start) + text + textarea.value.slice(end);
    textarea.selectionStart = textarea.selectionEnd = start + text.length;
    textarea.dispatchEvent(
      new InputEvent('input', { inputType, data, isComposing, bubbles: true, composed: true }),
    );
  };
  const updateComposition = (text: string) => {
    if (composition === null) return;
    compositionEvent('compositionupdate', text);
    change('insertCompositionText', text, composition.start, composition.end, text);
    composition.end = composition.start + text.length;
  };
  const edit = ([kind, text]: GboardEdit) => {
    if (kind === 'compose') {
      if (composition === null) {
        composition = { start: caret(), end: caret() };
        compositionEvent('compositionstart', '');
      }
      updateComposition(text);
    } else if (kind === 'recompose') {
      composition = { start: caret() - text.length, end: caret() };
      compositionEvent('compositionstart', text);
    } else if (kind === 'commit') {
      if (composition === null) {
        change('insertText', text, caret(), caret(), text);
        return;
      }
      updateComposition(text);
      composition = null;
      compositionEvent('compositionend', text);
    } else {
      change('deleteContentBackward', null, caret() - 1, caret(), '');
    }
  };
  const step = async (gboardStep: GboardStep, timing: GboardTiming) => {
    if (gboardStep[0] === 'enter') {
      textarea.dispatchEvent(keyEvent('keydown', 'Enter', enterKeyCode));
      textarea.dispatchEvent(keyEvent('keyup', 'Enter', enterKeyCode));
      return;
    }
    textarea.dispatchEvent(keyEvent('keydown', 'Unidentified', imeKeyCode));
    if (timing.keyDownInItsOwnTask) await nextTask();
    if (gboardStep[0] === 'batch') for (const inner of gboardStep[1]) edit(inner);
    else edit(gboardStep);
    textarea.dispatchEvent(keyEvent('keyup', 'Unidentified', imeKeyCode));
  };
  return {
    type: async (
      steps: readonly GboardStep[],
      timing: GboardTiming = { keyDownInItsOwnTask: false },
    ) => {
      for (const gboardStep of steps) {
        await step(gboardStep, timing);
        await nextTask();
      }
    },
  };
}

export function typedWord(typed: string, committed: string = typed): readonly GboardStep[] {
  const letters = Array.from(typed);
  return [
    ...letters.map((_, index): GboardStep => ['compose', letters.slice(0, index + 1).join('')]),
    ['commit', committed],
    ['commit', ' '],
  ];
}

export const userSentence =
  'на телефоне когда я печатаю текст, в терминале текст неправильно отображается ';

export const userSentenceOnGboard: readonly GboardStep[] = [
  ...typedWord('на'),
  ...typedWord('телефоне'),
  ...typedWord('когда'),
  ...typedWord('я'),
  ...typedWord('печатпю', 'печатаю'),
  ...typedWord('текст'),
  ['batch', [['deleteBack'], ['commit', ', ']]],
  ...typedWord('в'),
  ...typedWord('терминале'),
  ...typedWord('тест'),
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
  ...typedWord('неправильно'),
  ...typedWord('отображаетс'),
  ['deleteBack'],
  ['recompose', 'отображаетс'],
  ['compose', 'отображается'],
  ['commit', 'отображается'],
  ['commit', ' '],
];

export function screenLineOf(keystrokes: readonly string[]): string {
  let line: string[] = [];
  for (const keys of keystrokes) {
    for (const character of keys) {
      if (character === '\u007f') line = line.slice(0, -1);
      else line.push(character);
    }
  }
  return line.join('');
}
