const eraseKey = '\u007f';
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export interface TextEdit {
  readonly kept: number;
  readonly erased: number;
  readonly typed: readonly string[];
}

function graphemesOf(text: string): readonly string[] {
  return Array.from(graphemes.segment(text), (part) => part.segment);
}

function sharedLength(before: readonly string[], after: readonly string[]): number {
  let length = 0;
  while (length < before.length && length < after.length && before[length] === after[length]) {
    length += 1;
  }
  return length;
}

export function textEdit(before: string, after: string): TextEdit {
  const oldCharacters = graphemesOf(before);
  const newCharacters = graphemesOf(after);
  const kept = sharedLength(oldCharacters, newCharacters);
  return {
    kept,
    erased: oldCharacters.length - kept,
    typed: newCharacters.slice(kept).map((character) => character.replaceAll('\n', '\r')),
  };
}

export function keystrokesOf(edit: TextEdit, unsentLength = 0): readonly string[] {
  const unsentErased = Math.max(0, unsentLength - edit.kept);
  const erasing = Array.from({ length: edit.erased - unsentErased }, () => eraseKey);
  return [...erasing, ...edit.typed];
}

export function keystrokesBetween(before: string, after: string): readonly string[] {
  return keystrokesOf(textEdit(before, after));
}

const androidImeKeyCode = 229;
const androidImeKey = 'Unidentified';
const typedElsewhere: ReadonlySet<string> = new Set(['insertFromPaste', 'insertFromDrop']);
const compositionEvents = ['compositionstart', 'compositionupdate', 'compositionend'] as const;

function isAndroidImeKey(event: KeyboardEvent): boolean {
  // eslint-disable-next-line @typescript-eslint/no-deprecated
  return event.key === androidImeKey && event.keyCode === androidImeKeyCode;
}

function inputTypeOf(event: Event): string {
  return event instanceof InputEvent ? event.inputType : '';
}

export function followImeTyping(
  host: HTMLElement,
  textarea: HTMLTextAreaElement,
  typeIn: (data: string) => void,
): () => void {
  let sentText = textarea.value;
  let unsentLength = graphemesOf(sentText).length;
  let androidIme = false;
  const takeFromXterm = (event: Event): boolean => {
    if (event.target !== textarea || !androidIme) return false;
    event.stopPropagation();
    return true;
  };
  const typeChanges = () => {
    const text = textarea.value;
    const edit = textEdit(sentText, text);
    for (const keystroke of keystrokesOf(edit, unsentLength)) typeIn(keystroke);
    unsentLength = Math.min(unsentLength, edit.kept);
    sentText = text;
  };
  const keyDown = (event: KeyboardEvent) => {
    if (event.target !== textarea || !isAndroidImeKey(event)) return;
    androidIme = true;
    takeFromXterm(event);
  };
  const beforeInput = (event: Event) => {
    if (event.target !== textarea || textarea.value === sentText) return;
    sentText = textarea.value;
    unsentLength = graphemesOf(sentText).length;
  };
  const input = (event: Event) => {
    if (event.target !== textarea) return;
    if (typedElsewhere.has(inputTypeOf(event))) {
      sentText = textarea.value;
      return;
    }
    if (takeFromXterm(event)) typeChanges();
  };
  const composition = (event: Event) => {
    if (takeFromXterm(event) && event.type === 'compositionend') typeChanges();
  };
  host.addEventListener('keydown', keyDown, true);
  host.addEventListener('beforeinput', beforeInput, true);
  host.addEventListener('input', input, true);
  for (const type of compositionEvents) host.addEventListener(type, composition, true);
  return () => {
    host.removeEventListener('keydown', keyDown, true);
    host.removeEventListener('beforeinput', beforeInput, true);
    host.removeEventListener('input', input, true);
    for (const type of compositionEvents) host.removeEventListener(type, composition, true);
  };
}
