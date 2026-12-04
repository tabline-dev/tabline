export const telegramPluginName = 'telegram@claude-plugins-official';
export const telegramChannel = `plugin:${telegramPluginName}`;

const channelsFlag = '--channels';
const inlineChannel = `${channelsFlag}=${telegramChannel}`;

function channelLengthAt(args: readonly string[], index: number): number {
  if (args[index] === inlineChannel) return 1;
  if (args[index] === channelsFlag && args[index + 1] === telegramChannel) return 2;
  return 0;
}

export function hasTelegramChannel(args: readonly string[]): boolean {
  return args.some((_argument, index) => channelLengthAt(args, index) > 0);
}

export function withTelegramChannel(args: readonly string[]): string[] {
  return hasTelegramChannel(args) ? [...args] : [...args, channelsFlag, telegramChannel];
}

export function withoutTelegramChannel(args: readonly string[]): string[] {
  const kept: string[] = [];
  let index = 0;
  while (index < args.length) {
    const length = channelLengthAt(args, index);
    if (length === 0) kept.push(args[index] ?? '');
    index += Math.max(length, 1);
  }
  return kept;
}
