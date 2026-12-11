import { basename, join } from 'node:path';

type ShellToken =
  | { readonly kind: 'word'; readonly text: string }
  | { readonly kind: 'redirect' }
  | { readonly kind: 'input' }
  | { readonly kind: 'separator' };

const separator: ShellToken = { kind: 'separator' };
const copyPrograms: ReadonlySet<string> = new Set(['cp', 'mv', 'install']);
const wrapperPrograms: ReadonlySet<string> = new Set(['sudo', 'command', 'nohup', 'time', 'env']);
const compilerOutput: readonly string[] = ['-o'];
const outputOptionsOfWriter: ReadonlyMap<string, readonly string[]> = new Map([
  ['curl', ['-o', '--output']],
  ['wget', ['-O', '--output-document']],
  ['pandoc', ['-o', '--output']],
  ['gcc', compilerOutput],
  ['g++', compilerOutput],
  ['cc', compilerOutput],
  ['clang', compilerOutput],
  ['ld', compilerOutput],
]);
const targetDirectoryOption = '--target-directory';
const assignment = /^[A-Za-z_][A-Za-z0-9_]*=/;
const notAFile = /^(\d+|-|)$/;

export function shellOutputPathsOf(command: string, home: string): string[] {
  return segmentsOf(tokensOf(command))
    .flatMap(outputPathsOfSegment)
    .map((path) => withHomeExpanded(path, home));
}

function withHomeExpanded(path: string, home: string): string {
  if (path === '~') return home;
  return path.startsWith('~/') ? join(home, path.slice(2)) : path;
}

function tokensOf(command: string): ShellToken[] {
  const tokens: ShellToken[] = [];
  let word = '';
  let inWord = false;
  const endWord = (): void => {
    if (inWord) tokens.push({ kind: 'word', text: word });
    word = '';
    inWord = false;
  };
  let index = 0;
  while (index < command.length) {
    const char = command.charAt(index);
    const next = command.charAt(index + 1);
    if (char === "'") {
      const end = command.indexOf("'", index + 1);
      const stop = end === -1 ? command.length : end;
      word += command.slice(index + 1, stop);
      inWord = true;
      index = stop + 1;
    } else if (char === '"') {
      index += 1;
      while (index < command.length && command.charAt(index) !== '"') {
        if (command.charAt(index) === '\\') index += 1;
        word += command.charAt(index);
        index += 1;
      }
      inWord = true;
      index += 1;
    } else if (char === '\\') {
      word += next;
      inWord = true;
      index += 2;
    } else if (char === '>' || (char === '&' && next === '>')) {
      if (inWord && /^\d+$/.test(word)) {
        word = '';
        inWord = false;
      }
      endWord();
      index += char === '&' ? 2 : 1;
      while ('>|&'.includes(command.charAt(index)) && command.charAt(index) !== '') index += 1;
      tokens.push({ kind: 'redirect' });
    } else if (char === '<') {
      endWord();
      while (command.charAt(index) === '<' || command.charAt(index) === '-') index += 1;
      tokens.push({ kind: 'input' });
    } else if ('|;&()`\n'.includes(char)) {
      endWord();
      tokens.push(separator);
      index += 1;
    } else if (/\s/.test(char)) {
      endWord();
      index += 1;
    } else {
      word += char;
      inWord = true;
      index += 1;
    }
  }
  endWord();
  return tokens;
}

function segmentsOf(tokens: readonly ShellToken[]): ShellToken[][] {
  const segments: ShellToken[][] = [[]];
  tokens.forEach((token) => {
    if (token.kind === 'separator') segments.push([]);
    else segments.at(-1)?.push(token);
  });
  return segments.filter((segment) => segment.length > 0);
}

function outputPathsOfSegment(segment: readonly ShellToken[]): string[] {
  const redirected: string[] = [];
  const words: string[] = [];
  segment.forEach((token, index) => {
    if (token.kind !== 'word') return;
    const previous = segment[index - 1];
    if (previous?.kind === 'redirect') redirected.push(token.text);
    else if (previous?.kind !== 'input') words.push(token.text);
  });
  return [...redirected, ...namedOutputsOf(words)].filter((path) => !notAFile.test(path));
}

function namedOutputsOf(words: readonly string[]): string[] {
  const programAt = words.findIndex(
    (word) => !assignment.test(word) && !wrapperPrograms.has(basename(word)),
  );
  if (programAt === -1) return [];
  const program = basename(words[programAt] ?? '');
  const args = words.slice(programAt + 1);
  if (copyPrograms.has(program)) return copyTargetsOf(args);
  if (program === 'tee') return args.filter((arg) => !arg.startsWith('-'));
  return optionValuesOf(args, outputOptionsOfWriter.get(program) ?? []);
}

function optionValuesOf(args: readonly string[], options: readonly string[]): string[] {
  return args.flatMap((arg, index) => {
    const value = args[index + 1];
    if (options.includes(arg)) return value === undefined ? [] : [value];
    const option = options.find((name) => name.startsWith('--') && arg.startsWith(`${name}=`));
    return option === undefined ? [] : [arg.slice(option.length + 1)];
  });
}

function copyTargetsOf(args: readonly string[]): string[] {
  const directoryOptions = ['-t', targetDirectoryOption];
  const directoryAt = args.findIndex((arg) => directoryOptions.includes(arg));
  const named = optionValuesOf(args, directoryOptions)[0];
  const operands = args.filter(
    (arg, index) => !arg.startsWith('-') && (directoryAt === -1 || index !== directoryAt + 1),
  );
  const target = named ?? operands.at(-1);
  if (target === undefined) return [];
  const sources = named === undefined ? operands.slice(0, -1) : operands;
  return [target, ...sources.map((source) => join(target, basename(source)))];
}
