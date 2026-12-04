export const telegramPluginName = 'telegram@claude-plugins-official';
export const telegramChannel = `plugin:${telegramPluginName}`;

const channelsFlag = '--channels';
const inlineChannel = `${channelsFlag}=${telegramChannel}`;

function isFlag(argument: string): boolean {
  return argument.startsWith('-');
}

function channelValuesAfter(args: readonly string[], flagIndex: number): number {
  let end = flagIndex + 1;
  while (end < args.length && !isFlag(args[end] ?? '-')) end += 1;
  return end;
}

export function hasTelegramChannel(args: readonly string[]): boolean {
  return withoutTelegramChannel(args).length !== args.length;
}

export function withTelegramChannel(args: readonly string[]): string[] {
  return hasTelegramChannel(args) ? [...args] : [...args, channelsFlag, telegramChannel];
}

export function withoutTelegramChannel(args: readonly string[]): string[] {
  const kept: string[] = [];
  let index = 0;
  while (index < args.length) {
    const argument = args[index] ?? '';
    if (argument === channelsFlag) {
      const end = channelValuesAfter(args, index);
      const values = args.slice(index + 1, end);
      const others = values.filter((value) => value !== telegramChannel);
      if (others.length === values.length || others.length > 0) kept.push(argument, ...others);
      index = end;
    } else {
      if (argument !== inlineChannel) kept.push(argument);
      index += 1;
    }
  }
  return kept;
}
