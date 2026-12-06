const eraseKey = '\u007f';

function sharedLength(before: readonly string[], after: readonly string[]): number {
  let length = 0;
  while (length < before.length && length < after.length && before[length] === after[length]) {
    length += 1;
  }
  return length;
}

export function keystrokesBetween(before: string, after: string): readonly string[] {
  const oldCharacters = Array.from(before);
  const newCharacters = Array.from(after);
  const kept = sharedLength(oldCharacters, newCharacters);
  const erased = Array.from({ length: oldCharacters.length - kept }, () => eraseKey);
  const typed = newCharacters.slice(kept).join('').replaceAll('\n', '\r');
  return typed === '' ? erased : [...erased, typed];
}

const keysAnInputMethodTakes: ReadonlySet<string> = new Set(['Unidentified', 'Process']);
const compositionEvents = ['compositionstart', 'compositionupdate', 'compositionend'] as const;

export function followImeTyping(
  host: HTMLElement,
  textarea: HTMLTextAreaElement,
  typeIn: (data: string) => void,
  isTouchTyping: () => boolean,
): () => void {
  let sentText = textarea.value;
  let textareaMayHaveBeenCleared = true;
  const takeFromXterm = (event: Event): boolean => {
    if (event.target !== textarea || !isTouchTyping()) return false;
    event.stopPropagation();
    return true;
  };
  const typeChanges = () => {
    const text = textarea.value;
    for (const keystrokes of keystrokesBetween(sentText, text)) typeIn(keystrokes);
    sentText = text;
  };
  const keyDown = (event: KeyboardEvent) => {
    if (event.target !== textarea) return;
    if (keysAnInputMethodTakes.has(event.key)) takeFromXterm(event);
    else textareaMayHaveBeenCleared = true;
  };
  const beforeInput = (event: Event) => {
    if (event.target !== textarea || !textareaMayHaveBeenCleared) return;
    sentText = textarea.value;
    textareaMayHaveBeenCleared = false;
  };
  const input = (event: Event) => {
    if (takeFromXterm(event)) typeChanges();
  };
  const composition = (event: Event) => {
    if (takeFromXterm(event) && event.type === 'compositionend') typeChanges();
  };
  const blur = (event: Event) => {
    if (event.target === textarea) textareaMayHaveBeenCleared = true;
  };
  host.addEventListener('keydown', keyDown, true);
  host.addEventListener('beforeinput', beforeInput, true);
  host.addEventListener('input', input, true);
  host.addEventListener('blur', blur, true);
  for (const type of compositionEvents) host.addEventListener(type, composition, true);
  return () => {
    host.removeEventListener('keydown', keyDown, true);
    host.removeEventListener('beforeinput', beforeInput, true);
    host.removeEventListener('input', input, true);
    host.removeEventListener('blur', blur, true);
    for (const type of compositionEvents) host.removeEventListener(type, composition, true);
  };
}
