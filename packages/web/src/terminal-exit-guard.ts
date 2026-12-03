const enter = '\r';
const interrupt = '\u0003';
const erasers: ReadonlySet<string> = new Set(['\u007f', '\b']);
const escapeCharacter = '\u001b';
const bell = '\u0007';
const stringTerminator = `${escapeCharacter}\\`;
const replyParameterCharacters = '0123456789;?>=$';
const replyFinalCharacters = 'cnRyt';
const focusFinalCharacters = 'IO';
const exitLine = /^\s*\/(ex|exi|exit|qu|qui|quit)\s*$/;

export const exitHeldBackNote =
  'Closing the session from the board is off; use End session in the session settings';

export interface ExitGuard {
  readonly forwards: (data: string) => boolean;
}

function isTypedCharacter(data: string): boolean {
  const characters = Array.from(data);
  if (characters.length !== 1) return false;
  const code = data.codePointAt(0) ?? 0;
  return code >= 0x20 && code !== 0x7f;
}

function controlSequenceReplyLength(text: string): number {
  let end = 2;
  while (end < text.length && replyParameterCharacters.includes(text.charAt(end))) end += 1;
  const final = text.charAt(end);
  if (final === '') return 0;
  if (replyFinalCharacters.includes(final)) return end + 1;
  return end === 2 && focusFinalCharacters.includes(final) ? end + 1 : 0;
}

function terminatedStringLength(text: string, endsWithBell: boolean): number {
  const terminator = text.indexOf(stringTerminator, 2);
  const belled = endsWithBell ? text.indexOf(bell, 2) : -1;
  if (belled !== -1 && (terminator === -1 || belled < terminator)) return belled + 1;
  return terminator === -1 ? 0 : terminator + stringTerminator.length;
}

function replyLengthAt(text: string): number {
  if (text.charAt(0) !== escapeCharacter) return 0;
  const kind = text.charAt(1);
  if (kind === '[') return controlSequenceReplyLength(text);
  if (kind === ']') return terminatedStringLength(text, true);
  if (kind === 'P') return terminatedStringLength(text, false);
  return 0;
}

function isTerminalReply(data: string): boolean {
  let rest = data;
  while (rest !== '') {
    const length = replyLengthAt(rest);
    if (length === 0) return false;
    rest = rest.slice(length);
  }
  return data !== '';
}

function lineAfter(line: string | null, data: string): string | null {
  if (data === enter) return line?.endsWith('\\') === true ? null : '';
  if (data === escapeCharacter || isTerminalReply(data)) return line;
  if (data === interrupt) return '';
  if (line === null) return null;
  if (erasers.has(data)) return Array.from(line).slice(0, -1).join('');
  return isTypedCharacter(data) ? line + data : null;
}

export function createExitGuard(): ExitGuard {
  let line: string | null = '';
  return {
    forwards: (data) => {
      if (data === enter && line !== null && exitLine.test(line)) return false;
      line = lineAfter(line, data);
      return true;
    },
  };
}
