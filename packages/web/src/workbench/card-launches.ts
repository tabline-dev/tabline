import type { LaunchStage } from '@tracker/core/types';
import { getLaunchStages, startSession } from '../api/client.ts';
import { messageOf } from '../api/use-action.ts';
import { rememberCardLaunch } from './pending-launches.ts';

export interface LaunchRequest {
  readonly claudeArgs: readonly string[];
  readonly profileId: number | null;
}

export type CardLaunch =
  | { readonly kind: 'running'; readonly stages: readonly LaunchStage[] }
  | {
      readonly kind: 'failed';
      readonly stages: readonly LaunchStage[];
      readonly error: string;
    };

export type ShownStage = 'card' | LaunchStage;

export type StageState = 'done' | 'current' | 'failed' | 'waiting';

export interface StageRow {
  readonly stage: ShownStage;
  readonly state: StageState;
}

export const stageLabels: Readonly<Record<ShownStage, string>> = {
  card: 'Creating the card',
  telegram: 'Preparing a Telegram bot',
  'bot-father': 'Creating a new bot in BotFather',
  'bot-chat': 'Opening the bot chat',
  claude: 'Starting Claude Code',
};

type LaunchedListener = (cardId: number, target: string) => void;

const defaultPollMs = 300;
const launches = new Map<number, CardLaunch>();
const requests = new Map<number, LaunchRequest>();
const changeListeners = new Set<() => void>();
const launchedListeners = new Set<LaunchedListener>();

function publish(cardId: number, launch: CardLaunch | null): void {
  if (launch === null) launches.delete(cardId);
  else launches.set(cardId, launch);
  for (const listener of changeListeners) listener();
}

export function cardLaunchOf(cardId: number): CardLaunch | null {
  return launches.get(cardId) ?? null;
}

export function subscribeToCardLaunches(listener: () => void): () => void {
  changeListeners.add(listener);
  return () => {
    changeListeners.delete(listener);
  };
}

export function listenToCardLaunched(listener: LaunchedListener): () => void {
  launchedListeners.add(listener);
  return () => {
    launchedListeners.delete(listener);
  };
}

function followStages(cardId: number, pollMs: number): () => void {
  let following = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const poll = () => {
    getLaunchStages(cardId)
      .then(({ stages }) => {
        const shown = launches.get(cardId);
        if (!following || shown?.kind !== 'running' || stages.length <= shown.stages.length) {
          return;
        }
        publish(cardId, { kind: 'running', stages });
      })
      .catch(() => undefined)
      .finally(() => {
        if (following) timer = setTimeout(poll, pollMs);
      });
  };
  poll();
  return () => {
    following = false;
    clearTimeout(timer);
  };
}

export async function launchCardSession(
  cardId: number,
  request: LaunchRequest,
  pollMs = defaultPollMs,
): Promise<void> {
  if (launches.get(cardId)?.kind === 'running') return;
  requests.set(cardId, request);
  publish(cardId, { kind: 'running', stages: [] });
  const stopFollowing = followStages(cardId, pollMs);
  try {
    const { target } = await startSession(cardId, null, request.claudeArgs, request.profileId);
    stopFollowing();
    requests.delete(cardId);
    rememberCardLaunch(cardId, target);
    publish(cardId, null);
    for (const listener of launchedListeners) listener(cardId, target);
  } catch (error) {
    stopFollowing();
    publish(cardId, {
      kind: 'failed',
      stages: launches.get(cardId)?.stages ?? [],
      error: messageOf(error),
    });
  }
}

export function retryCardLaunch(cardId: number): void {
  const request = requests.get(cardId);
  if (request === undefined) return;
  void launchCardSession(cardId, request);
}

export function forgetCardLaunches(): void {
  launches.clear();
  requests.clear();
}

export function stageRowsOf(launch: CardLaunch): StageRow[] {
  const endState: StageState = launch.kind === 'failed' ? 'failed' : 'current';
  const reached: readonly ShownStage[] =
    launch.stages.length === 0 ? ['card', 'claude'] : ['card', ...launch.stages];
  const rows = reached.map(
    (stage, index): StageRow => ({
      stage,
      state: index < reached.length - 1 ? 'done' : endState,
    }),
  );
  return reached.includes('claude') ? rows : [...rows, { stage: 'claude', state: 'waiting' }];
}
