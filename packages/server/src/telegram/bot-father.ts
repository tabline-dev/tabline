import {
  BotFatherBusy,
  BotFatherRefused,
  BotFatherSilent,
  BotLimitReached,
  TelegramRequestFailed,
} from '@tracker/core';

export interface BotCommand {
  readonly command: string;
  readonly description: string;
}

export interface CreatedBot {
  readonly token: string;
  readonly botId: string;
}

export interface BotFather {
  readonly createBot: (name: string, username: string) => Promise<CreatedBot>;
  readonly deleteBot: (username: string) => Promise<void>;
  readonly setName: (username: string, name: string) => Promise<void>;
  readonly setDescription: (username: string, text: string) => Promise<void>;
  readonly setAbout: (username: string, text: string) => Promise<void>;
  readonly setUserpic: (username: string, imagePath: string) => Promise<void>;
  readonly setCommands: (username: string, commands: readonly BotCommand[]) => Promise<void>;
}

export interface OpenBotFather {
  readonly botFather: BotFather;
  readonly close: () => Promise<void>;
}

export interface BotFatherChat {
  readonly send: (text: string) => Promise<void>;
  readonly sendPhoto: (imagePath: string) => Promise<void>;
  readonly nextReply: (waitMs: number) => Promise<string>;
}

export interface ReplyWaits {
  readonly replyWaitMs: number;
  readonly cancelReplyWaitMs: number;
}

export const defaultReplyWaits: ReplyWaits = { replyWaitMs: 30_000, cancelReplyWaitMs: 5000 };

const tokenPattern = /\d+:[A-Za-z0-9_-]{35}/;
const busyPattern = /too many attempts.*?(\d+)\s*seconds?/is;
const refusalPattern = /^(sorry|invalid|unrecognized|that i cannot do|you have currently no bots)/i;
const successPattern = /^(success!|done!)/i;
const deleteConfirmation = 'Yes, I am totally sure.';
const emptyValue = '/empty';

export function tokenIn(reply: string): CreatedBot | null {
  const token = tokenPattern.exec(reply)?.[0];
  if (token === undefined) return null;
  return { token, botId: token.slice(0, token.indexOf(':')) };
}

export function busySecondsIn(reply: string): number | null {
  const seconds = busyPattern.exec(reply)?.[1];
  return seconds === undefined ? null : Number(seconds);
}

export function isBotLimitReply(reply: string): boolean {
  return /more than \d+ bots/i.test(reply);
}

type Outgoing = { readonly text: string } | { readonly photo: string };

export function conversationalBotFather(
  chat: BotFatherChat,
  waits: ReplyWaits = defaultReplyWaits,
): BotFather {
  let queue: Promise<unknown> = Promise.resolve();

  const inTurn = <T>(conversation: () => Promise<T>): Promise<T> => {
    const turn = queue.catch(() => undefined).then(conversation);
    queue = turn;
    return turn;
  };

  const ask = async (outgoing: Outgoing, waitMs = waits.replyWaitMs): Promise<string> => {
    try {
      if ('text' in outgoing) await chat.send(outgoing.text);
      else await chat.sendPhoto(outgoing.photo);
      return await chat.nextReply(waitMs);
    } catch (error) {
      if (error instanceof TelegramRequestFailed && error.waitSeconds !== null) {
        throw new BotFatherBusy(error.waitSeconds);
      }
      throw error;
    }
  };

  const cancelQuietly = async () => {
    try {
      await ask({ text: '/cancel' }, waits.cancelReplyWaitMs);
    } catch {
      return;
    }
  };

  const askAccepted = async (outgoing: Outgoing): Promise<string> => {
    const reply = await ask(outgoing);
    const busySeconds = busySecondsIn(reply);
    if (busySeconds !== null) throw new BotFatherBusy(busySeconds);
    if (isBotLimitReply(reply)) throw new BotLimitReached();
    if (refusalPattern.test(reply.trim())) throw new BotFatherRefused(reply);
    return reply;
  };

  const converse = <T>(steps: () => Promise<T>): Promise<T> =>
    inTurn(async () => {
      try {
        return await steps();
      } catch (error) {
        if (error instanceof BotFatherRefused || error instanceof BotFatherSilent) {
          await cancelQuietly();
        }
        throw error;
      }
    });

  const requireSuccess = (reply: string) => {
    if (!successPattern.test(reply.trim())) throw new BotFatherRefused(reply);
  };

  const editBot = (command: string, username: string, value: Outgoing) =>
    converse(async () => {
      await askAccepted({ text: command });
      await askAccepted({ text: `@${username}` });
      requireSuccess(await askAccepted(value));
    });

  const textOrEmpty = (text: string): Outgoing => ({ text: text === '' ? emptyValue : text });

  return {
    createBot: (name, username) =>
      converse(async () => {
        await askAccepted({ text: '/newbot' });
        await askAccepted({ text: name });
        const reply = await askAccepted({ text: username });
        const created = tokenIn(reply);
        if (created === null) throw new BotFatherRefused(reply);
        return created;
      }),
    deleteBot: (username) =>
      converse(async () => {
        await askAccepted({ text: '/deletebot' });
        await askAccepted({ text: `@${username}` });
        requireSuccess(await askAccepted({ text: deleteConfirmation }));
      }),
    setName: (username, name) => editBot('/setname', username, { text: name }),
    setDescription: (username, text) => editBot('/setdescription', username, textOrEmpty(text)),
    setAbout: (username, text) => editBot('/setabouttext', username, textOrEmpty(text)),
    setUserpic: (username, imagePath) => editBot('/setuserpic', username, { photo: imagePath }),
    setCommands: (username, commands) =>
      editBot('/setcommands', username, textOrEmpty(commandListOf(commands))),
  };
}

function commandListOf(commands: readonly BotCommand[]): string {
  return commands
    .map(({ command, description }) => `${command.replace(/^\//, '')} - ${description}`)
    .join('\n');
}
