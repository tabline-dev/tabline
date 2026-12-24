import type { SettableStepStatus } from '@tracker/core/step-status';
import type {
  AccessView,
  AccountView,
  Attachment,
  BoardProxy,
  BoardScreen,
  BotMenuCommand,
  BotProfileQueue,
  CardFileEntry,
  CardHistoryPage,
  CardStatus,
  CardSummary,
  CardView,
  DevicePermissions,
  FolderListing,
  HostKeyOffer,
  HostKeyView,
  ItemPlacement,
  LaunchProfileView,
  LaunchStages,
  ListedDevice,
  MachineSessionList,
  PairingLink,
  Project,
  ProxyCheck,
  QuestionAnswers,
  RelayJob,
  RelayServerSettings,
  RelayServerView,
  ReleaseView,
  RemoteView,
  ServerCheck,
  Session,
  SessionLaunchProfile,
  SessionProxy,
  SessionSummary,
  SessionTelegram,
  SessionTelegramBots,
  Space,
  SpaceFolderCheck,
  SshKeyList,
  StaleSessionsRestart,
  StatisticsState,
  TelegramBotChoice,
  TelegramBotProfile,
  TelegramStatus,
  TourState,
  UsageSnapshot,
  WaitlistPlan,
  WaitlistSignUp,
} from '@tracker/core/types';
import { announceLaunchNotice, announceRelaunch } from '../launch-notices.ts';
import type { LaunchProfileRequest } from '../workbench/launch-profiles.ts';
import type { ProxyRequest } from '../workbench/proxy-field.ts';
import { currentToken, rejectToken } from './token.ts';

export class ApiError extends Error {
  readonly status: number;
  readonly reason: string | null;
  readonly payload: unknown;

  constructor(
    status: number,
    message: string,
    reason: string | null = null,
    payload: unknown = null,
  ) {
    super(message);
    this.name = new.target.name;
    this.status = status;
    this.reason = reason;
    this.payload = payload;
  }
}

export interface CardChanges {
  readonly title?: string;
  readonly description?: string;
  readonly status?: CardStatus;
  readonly autoSend?: boolean;
  readonly pauseAtPercent?: number | null;
}

export interface ItemChanges {
  readonly text?: string;
  readonly done?: boolean;
  readonly status?: SettableStepStatus;
  readonly attachmentIds?: readonly number[];
}

export interface TerminalColors {
  readonly foreground: string;
  readonly background: string;
}

export interface GnomeTerminalTheme extends TerminalColors {
  readonly source: 'gnome-terminal';
  readonly bold: string | null;
  readonly cursor: TerminalColors | null;
  readonly palette: readonly string[];
  readonly font: { readonly family: string; readonly points: number } | null;
  readonly cursorShape: 'block' | 'ibeam' | 'underline';
  readonly cursorBlink: boolean;
}

export type SystemTerminalTheme = GnomeTerminalTheme | { readonly source: 'none' };

interface Answer {
  readonly status: number;
  readonly payload: unknown;
}

async function request(method: string, path: string, body?: unknown): Promise<unknown> {
  return payloadOf(await send(method, path, body));
}

function payloadOf({ status, payload }: Answer): unknown {
  if (status < 200 || status > 299) {
    throw new ApiError(status, errorMessageOf(payload, status), errorReasonOf(payload), payload);
  }
  return payload;
}

async function send(method: string, path: string, body?: unknown): Promise<Answer> {
  const token = currentToken();
  const response = await fetch(path, {
    method,
    headers: {
      ...(token === '' ? {} : { authorization: `Bearer ${token}` }),
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    body: body === undefined ? null : JSON.stringify(body),
  });
  const payload: unknown = await response.json().catch(() => null);
  if (response.status === 401) rejectToken(token, errorReasonOf(payload));
  return { status: response.status, payload };
}

function errorReasonOf(payload: unknown): string | null {
  if (typeof payload === 'object' && payload !== null && 'reason' in payload) {
    const { reason } = payload;
    if (typeof reason === 'string') return reason;
  }
  return null;
}

function errorMessageOf(payload: unknown, status: number): string {
  if (typeof payload === 'object' && payload !== null && 'error' in payload) {
    const { error } = payload;
    if (typeof error === 'string') return error;
  }
  return `The server answered ${String(status)}`;
}

const cardPath = (cardId: number) => `/api/cards/${String(cardId)}`;

export type ClientErrorSource = 'dictation';

export async function reportClientError(source: ClientErrorSource, code: string): Promise<void> {
  await request('POST', '/api/client-errors', { source, code });
}

export function listProjects(): Promise<readonly Project[]> {
  return request('GET', '/api/projects') as Promise<readonly Project[]>;
}

export interface SpaceChanges {
  readonly name?: string;
  readonly folders?: readonly string[];
}

const spacePath = (spaceId: number) => `/api/spaces/${String(spaceId)}`;

export function getStatistics(): Promise<StatisticsState> {
  return request('GET', '/api/statistics') as Promise<StatisticsState>;
}

export function saveStatisticsAllowed(allowed: boolean): Promise<StatisticsState> {
  return request('PUT', '/api/statistics', { allowed }) as Promise<StatisticsState>;
}

export async function reportScreen(screen: BoardScreen): Promise<void> {
  await request('POST', '/api/statistics/screens', { screen });
}

export function getTour(): Promise<TourState> {
  return request('GET', '/api/tour') as Promise<TourState>;
}

export function saveWelcomeDismissed(dismissed: boolean): Promise<TourState> {
  return request('PUT', '/api/tour/welcome', { dismissed }) as Promise<TourState>;
}

export function startTourDemo(): Promise<TourState> {
  return request('POST', '/api/tour/demo') as Promise<TourState>;
}

export function removeTourDemo(): Promise<TourState> {
  return request('DELETE', '/api/tour/demo') as Promise<TourState>;
}

export function listSpaces(): Promise<readonly Space[]> {
  return request('GET', '/api/spaces') as Promise<readonly Space[]>;
}

export function createSpace(name: string, folders: readonly string[]): Promise<Space> {
  return request('POST', '/api/spaces', { name, folders }) as Promise<Space>;
}

export function updateSpace(spaceId: number, changes: SpaceChanges): Promise<Space> {
  return request('PATCH', spacePath(spaceId), changes) as Promise<Space>;
}

export function checkSpaceFolder(path: string): Promise<SpaceFolderCheck> {
  return request(
    'GET',
    `/api/space-folder?path=${encodeURIComponent(path)}`,
  ) as Promise<SpaceFolderCheck>;
}

export async function listFolders(
  path: string,
  includeHidden: boolean,
): Promise<FolderListing | null> {
  const hidden = includeHidden ? '&hidden=1' : '';
  const answer = await send('GET', `/api/folders?path=${encodeURIComponent(path)}${hidden}`);
  if (answer.status === 404) return null;
  return payloadOf(answer) as FolderListing;
}

export function createFolder(path: string): Promise<FolderListing> {
  return request('POST', '/api/folders', { path }) as Promise<FolderListing>;
}

export function listRecentFolders(): Promise<readonly string[]> {
  return request('GET', '/api/recent-folders') as Promise<readonly string[]>;
}

export async function deleteSpace(spaceId: number): Promise<void> {
  await request('DELETE', spacePath(spaceId));
}

export function setTelegramEnabled(enabled: boolean): Promise<TelegramStatus> {
  return request('POST', '/api/telegram', { enabled }) as Promise<TelegramStatus>;
}

export interface TelegramSignIn {
  readonly apiId: number;
  readonly apiHash: string;
  readonly phone: string;
}

export function getTelegramStatus(): Promise<TelegramStatus> {
  return request('GET', '/api/telegram') as Promise<TelegramStatus>;
}

export function signInToTelegram(signIn: TelegramSignIn): Promise<TelegramStatus> {
  return request('POST', '/api/telegram/sign-in', signIn) as Promise<TelegramStatus>;
}

export function sendTelegramCode(code: string): Promise<TelegramStatus> {
  return request('POST', '/api/telegram/code', { code }) as Promise<TelegramStatus>;
}

export function sendTelegramPassword(password: string): Promise<TelegramStatus> {
  return request('POST', '/api/telegram/password', { password }) as Promise<TelegramStatus>;
}

export function cancelTelegramSignIn(): Promise<TelegramStatus> {
  return request('POST', '/api/telegram/cancel') as Promise<TelegramStatus>;
}

export function disconnectTelegram(): Promise<TelegramStatus> {
  return request('DELETE', '/api/telegram') as Promise<TelegramStatus>;
}

export interface BotProfileState {
  readonly profile: TelegramBotProfile;
  readonly queue: BotProfileQueue;
}

export interface BotProfileFields {
  readonly nameTemplate: string;
  readonly description: string;
  readonly about: string;
  readonly commands: readonly BotMenuCommand[];
}

export type BotProfileSave =
  | { readonly kind: 'saved'; readonly state: BotProfileState }
  | { readonly kind: 'refused'; readonly problems: Readonly<Record<string, string>> };

const botProfilePath = '/api/telegram/profile';

export function getBotProfile(): Promise<BotProfileState> {
  return request('GET', botProfilePath) as Promise<BotProfileState>;
}

function problemsOf(payload: unknown): Readonly<Record<string, string>> | null {
  if (typeof payload !== 'object' || payload === null || !('problems' in payload)) return null;
  const { problems } = payload;
  if (typeof problems !== 'object' || problems === null) return null;
  return Object.fromEntries(
    Object.entries(problems).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  );
}

export async function saveBotProfile(fields: BotProfileFields): Promise<BotProfileSave> {
  const { status, payload } = await send('PUT', botProfilePath, fields);
  const problems = status === 400 ? problemsOf(payload) : null;
  if (problems !== null) return { kind: 'refused', problems };
  if (status < 200 || status > 299) {
    throw new ApiError(status, errorMessageOf(payload, status), errorReasonOf(payload), payload);
  }
  return { kind: 'saved', state: payload as BotProfileState };
}

export async function uploadBotAvatar(image: Blob): Promise<BotProfileState> {
  const token = currentToken();
  const response = await fetch(`${botProfilePath}/avatar`, {
    method: 'PUT',
    headers: {
      ...(token === '' ? {} : { authorization: `Bearer ${token}` }),
      'content-type': image.type,
    },
    body: image,
  });
  const payload: unknown = await response.json().catch(() => null);
  if (response.status === 401) rejectToken(token);
  if (!response.ok) {
    throw new ApiError(response.status, errorMessageOf(payload, response.status));
  }
  return payload as BotProfileState;
}

export function removeBotAvatar(): Promise<BotProfileState> {
  return request('DELETE', `${botProfilePath}/avatar`) as Promise<BotProfileState>;
}

export async function fetchBotAvatar(): Promise<Blob | null> {
  const token = currentToken();
  const response = await fetch(`${botProfilePath}/avatar`, {
    headers: token === '' ? {} : { authorization: `Bearer ${token}` },
  });
  return response.ok ? await response.blob() : null;
}

interface ReplyInstructions {
  readonly instructions: string;
}

export async function getTelegramInstructions(): Promise<string> {
  return ((await request('GET', '/api/telegram/instructions')) as ReplyInstructions).instructions;
}

export async function saveTelegramInstructions(instructions: string): Promise<string> {
  const saved = await request('PUT', '/api/telegram/instructions', { instructions });
  return (saved as ReplyInstructions).instructions;
}

function sessionTelegramPath(sessionId: string): string {
  return `/api/sessions/${encodeURIComponent(sessionId)}/telegram`;
}

export function getSessionTelegram(sessionId: string): Promise<SessionTelegram> {
  return request('GET', sessionTelegramPath(sessionId)) as Promise<SessionTelegram>;
}

export function saveSessionTelegramInstructions(
  sessionId: string,
  instructions: string | null,
): Promise<SessionTelegram> {
  return request('PUT', `${sessionTelegramPath(sessionId)}/instructions`, {
    instructions,
  }) as Promise<SessionTelegram>;
}

async function restartForTelegram(sessionId: string, change: string): Promise<Launched> {
  const launched = await launch(`${sessionTelegramPath(sessionId)}/${change}`, {});
  announceRelaunch(sessionId);
  return launched;
}

export function disconnectSessionTelegram(sessionId: string): Promise<Launched> {
  return restartForTelegram(sessionId, 'disconnect');
}

export function restartToApplyTelegramInstructions(sessionId: string): Promise<Launched> {
  return restartForTelegram(sessionId, 'restart');
}

export function listSessionTelegramBots(sessionId: string): Promise<SessionTelegramBots> {
  return request('GET', `${sessionTelegramPath(sessionId)}/bots`) as Promise<SessionTelegramBots>;
}

export async function createSessionTelegramBot(sessionId: string): Promise<TelegramBotChoice> {
  const { bot } = (await request('POST', `${sessionTelegramPath(sessionId)}/bots`, {})) as {
    readonly bot: TelegramBotChoice;
  };
  return bot;
}

export type ChosenTelegramBot = Launched | { readonly sessionId: string; readonly unchanged: true };

export async function chooseSessionTelegramBot(
  sessionId: string,
  username: string,
  holderSessionId: string | null,
): Promise<ChosenTelegramBot> {
  const chosen = (await request('POST', `${sessionTelegramPath(sessionId)}/bot`, {
    username,
    holderSessionId,
  })) as ChosenTelegramBot;
  if ('unchanged' in chosen) return chosen;
  if (chosen.telegramNotice !== undefined) announceLaunchNotice(chosen.telegramNotice);
  announceRelaunch(sessionId);
  return chosen;
}

export function getBoardProxy(): Promise<BoardProxy> {
  return request('GET', '/api/proxy') as Promise<BoardProxy>;
}

export function saveBoardProxy(proxy: ProxyRequest): Promise<BoardProxy> {
  return request('PUT', '/api/proxy', proxy) as Promise<BoardProxy>;
}

export function clearBoardProxy(): Promise<BoardProxy> {
  return request('DELETE', '/api/proxy') as Promise<BoardProxy>;
}

export type ProxyCheckRequest = ProxyRequest & { readonly sessionId?: string };

export function checkProxy(proxy: ProxyCheckRequest): Promise<ProxyCheck> {
  return request('POST', '/api/proxy/check', proxy) as Promise<ProxyCheck>;
}

export async function restartStaleSessions(): Promise<StaleSessionsRestart> {
  const restart = (await request(
    'POST',
    '/api/proxy/restart-sessions',
    {},
  )) as StaleSessionsRestart;
  for (const session of restart.sessions) {
    if (session.error === null) announceRelaunch(session.id);
  }
  return restart;
}

export type SessionProxyRequest =
  | { readonly kind: 'board-default' }
  | { readonly kind: 'off' }
  | ({ readonly kind: 'custom' } & ProxyRequest);

function sessionProxyPath(sessionId: string): string {
  return `/api/sessions/${encodeURIComponent(sessionId)}/proxy`;
}

export function getSessionProxy(sessionId: string): Promise<SessionProxy> {
  return request('GET', sessionProxyPath(sessionId)) as Promise<SessionProxy>;
}

export function saveSessionProxy(
  sessionId: string,
  proxy: SessionProxyRequest,
): Promise<SessionProxy> {
  return request('PUT', sessionProxyPath(sessionId), proxy) as Promise<SessionProxy>;
}

export async function restartWithNewProxy(sessionId: string): Promise<Launched> {
  const launched = await launch(`${sessionProxyPath(sessionId)}/restart`, {});
  announceRelaunch(sessionId);
  return launched;
}

export interface LaunchProfileList {
  readonly profiles: readonly LaunchProfileView[];
}

const launchProfilesPath = '/api/launch-profiles';

export function getLaunchProfiles(): Promise<LaunchProfileList> {
  return request('GET', launchProfilesPath) as Promise<LaunchProfileList>;
}

export function createLaunchProfile(profile: LaunchProfileRequest): Promise<LaunchProfileList> {
  return request('POST', launchProfilesPath, profile) as Promise<LaunchProfileList>;
}

export function saveLaunchProfile(
  profileId: number,
  profile: LaunchProfileRequest,
): Promise<LaunchProfileList> {
  return request(
    'PUT',
    `${launchProfilesPath}/${String(profileId)}`,
    profile,
  ) as Promise<LaunchProfileList>;
}

export function deleteLaunchProfile(profileId: number): Promise<LaunchProfileList> {
  return request(
    'DELETE',
    `${launchProfilesPath}/${String(profileId)}`,
  ) as Promise<LaunchProfileList>;
}

function sessionLaunchProfilePath(sessionId: string): string {
  return `/api/sessions/${encodeURIComponent(sessionId)}/launch-profile`;
}

export function getSessionLaunchProfile(sessionId: string): Promise<SessionLaunchProfile> {
  return request('GET', sessionLaunchProfilePath(sessionId)) as Promise<SessionLaunchProfile>;
}

export function saveSessionLaunchProfile(
  sessionId: string,
  profileId: number | null,
): Promise<SessionLaunchProfile> {
  return request('PUT', sessionLaunchProfilePath(sessionId), {
    profileId,
  }) as Promise<SessionLaunchProfile>;
}

export async function restartWithNewProfile(sessionId: string): Promise<Launched> {
  const launched = await launch(`${sessionLaunchProfilePath(sessionId)}/restart`, {});
  announceRelaunch(sessionId);
  return launched;
}

export function getTerminalTheme(): Promise<SystemTerminalTheme> {
  return request('GET', '/api/terminal-theme') as Promise<SystemTerminalTheme>;
}

export function addProject(path: string): Promise<Project> {
  return request('POST', '/api/projects', { path }) as Promise<Project>;
}

export function listCards(projectId: number | null): Promise<readonly CardSummary[]> {
  const query = projectId === null ? '' : `?projectId=${String(projectId)}`;
  return request('GET', `/api/cards${query}`) as Promise<readonly CardSummary[]>;
}

export function createCard(input: { projectId: number; title: string }): Promise<CardView> {
  return request('POST', '/api/cards', input) as Promise<CardView>;
}

export async function deleteEmptyCard(cardId: number): Promise<void> {
  await request('DELETE', cardPath(cardId));
}

export function getCard(cardId: number): Promise<CardView> {
  return request('GET', cardPath(cardId)) as Promise<CardView>;
}

export function getCardHistory(cardId: number, olderThan?: number): Promise<CardHistoryPage> {
  const query = olderThan === undefined ? '' : `?olderThan=${String(olderThan)}`;
  return request('GET', `${cardPath(cardId)}/history${query}`) as Promise<CardHistoryPage>;
}

export function updateCard(cardId: number, changes: CardChanges): Promise<CardView> {
  return request('PATCH', cardPath(cardId), changes) as Promise<CardView>;
}

export function withAttachments(attachmentIds: readonly number[]): { attachmentIds?: number[] } {
  return attachmentIds.length === 0 ? {} : { attachmentIds: [...attachmentIds] };
}

function withRequestId(requestId: string | undefined): { requestId?: string } {
  return requestId === undefined ? {} : { requestId };
}

export function addItem(
  cardId: number,
  text: string,
  attachmentIds: readonly number[] = [],
  requestId?: string,
  listId?: number,
): Promise<CardView> {
  return request('POST', `${cardPath(cardId)}/items`, {
    text,
    ...withAttachments(attachmentIds),
    ...withRequestId(requestId),
    ...(listId === undefined ? {} : { listId }),
  }) as Promise<CardView>;
}

export function moveItemToList(cardId: number, itemId: number, listId: number): Promise<CardView> {
  return request('POST', `${cardPath(cardId)}/items/${String(itemId)}/list`, {
    listId,
  }) as Promise<CardView>;
}

function listPath(cardId: number, listId: number): string {
  return `${cardPath(cardId)}/lists/${String(listId)}`;
}

export interface PlanListChanges {
  readonly name?: string;
  readonly working?: true;
}

export function addPlanList(cardId: number, name: string): Promise<CardView> {
  return request('POST', `${cardPath(cardId)}/lists`, { name }) as Promise<CardView>;
}

export function updatePlanList(
  cardId: number,
  listId: number,
  changes: PlanListChanges,
): Promise<CardView> {
  return request('PATCH', listPath(cardId, listId), changes) as Promise<CardView>;
}

export function deletePlanList(
  cardId: number,
  listId: number,
  withSteps: boolean,
): Promise<CardView> {
  const query = withSteps ? '?withSteps=1' : '';
  return request('DELETE', `${listPath(cardId, listId)}${query}`) as Promise<CardView>;
}

export function updateItem(
  cardId: number,
  itemId: number,
  changes: ItemChanges,
): Promise<CardView> {
  return request(
    'PATCH',
    `${cardPath(cardId)}/items/${String(itemId)}`,
    changes,
  ) as Promise<CardView>;
}

export function markDoneStepsSeen(cardId: number, itemIds: readonly number[]): Promise<unknown> {
  return request('POST', `${cardPath(cardId)}/items/seen`, { itemIds });
}

export function moveItem(
  cardId: number,
  itemId: number,
  placement: ItemPlacement,
): Promise<CardView> {
  return request(
    'POST',
    `${cardPath(cardId)}/items/${String(itemId)}/move`,
    placement,
  ) as Promise<CardView>;
}

export interface SentSteps {
  readonly queued: boolean;
}

export function sendSteps(
  cardId: number,
  itemIds: readonly number[],
  listId: number,
): Promise<SentSteps> {
  return request('POST', `${cardPath(cardId)}/send`, { itemIds, listId }) as Promise<SentSteps>;
}

export function sendSubsteps(
  cardId: number,
  stepId: number,
  substepIds: readonly number[],
): Promise<SentSteps> {
  return request('POST', `${cardPath(cardId)}/items/${String(stepId)}/substeps/send`, {
    substepIds,
  }) as Promise<SentSteps>;
}

export function refreshPlan(cardId: number): Promise<SentSteps> {
  return request('POST', `${cardPath(cardId)}/refresh-plan`, {}) as Promise<SentSteps>;
}

export type SessionNotice = 'told' | 'interrupted' | 'not-told' | 'none';

export interface DeletedStep extends CardView {
  readonly sessionNotice: SessionNotice;
}

export function askAboutStep(
  cardId: number,
  itemId: number,
  question: string,
  threadId?: number,
): Promise<SentSteps> {
  return request('POST', `${cardPath(cardId)}/items/${String(itemId)}/question`, {
    question,
    ...(threadId === undefined ? {} : { threadId }),
  }) as Promise<SentSteps>;
}

export function askAboutSubstep(
  cardId: number,
  stepId: number,
  substepId: number,
  question: string,
): Promise<SentSteps> {
  return request('POST', `${cardPath(cardId)}/items/${String(stepId)}/question`, {
    question,
    substepId,
  }) as Promise<SentSteps>;
}

export function askAboutSteps(
  cardId: number,
  itemIds: readonly number[],
  question: string,
): Promise<SentSteps> {
  return request('POST', `${cardPath(cardId)}/question`, {
    itemIds,
    question,
  }) as Promise<SentSteps>;
}

export function deleteItem(cardId: number, itemId: number): Promise<DeletedStep> {
  return request('DELETE', `${cardPath(cardId)}/items/${String(itemId)}`) as Promise<DeletedStep>;
}

export function restoreItem(cardId: number, itemId: number): Promise<CardView> {
  return request(
    'POST',
    `${cardPath(cardId)}/items/${String(itemId)}/restore`,
  ) as Promise<CardView>;
}

function substepPath(cardId: number, substepId: number): string {
  return `${cardPath(cardId)}/substeps/${String(substepId)}`;
}

export function addSubstep(
  cardId: number,
  itemId: number,
  text: string,
  attachmentIds: readonly number[],
  requestId: string,
): Promise<CardView> {
  return request('POST', `${cardPath(cardId)}/items/${String(itemId)}/substeps`, {
    text,
    ...withAttachments(attachmentIds),
    requestId,
  }) as Promise<CardView>;
}

export function updateSubstep(
  cardId: number,
  substepId: number,
  changes: {
    readonly text?: string;
    readonly done?: boolean;
    readonly attachmentIds?: readonly number[];
  },
): Promise<CardView> {
  return request('PATCH', substepPath(cardId, substepId), changes) as Promise<CardView>;
}

export function moveSubstep(
  cardId: number,
  substepId: number,
  placement: ItemPlacement,
): Promise<CardView> {
  return request('POST', `${substepPath(cardId, substepId)}/move`, placement) as Promise<CardView>;
}

export function deleteSubstep(cardId: number, substepId: number): Promise<CardView> {
  return request('DELETE', substepPath(cardId, substepId)) as Promise<CardView>;
}

export function restoreSubstep(cardId: number, substepId: number): Promise<CardView> {
  return request('POST', `${substepPath(cardId, substepId)}/restore`) as Promise<CardView>;
}

export function deleteNote(cardId: number, noteId: number): Promise<CardView> {
  return request('DELETE', `${cardPath(cardId)}/notes/${String(noteId)}`) as Promise<CardView>;
}

export function restoreNote(cardId: number, noteId: number): Promise<CardView> {
  return request(
    'POST',
    `${cardPath(cardId)}/notes/${String(noteId)}/restore`,
  ) as Promise<CardView>;
}

export function addNote(
  cardId: number,
  body: string,
  attachmentIds: readonly number[] = [],
  requestId?: string,
): Promise<CardView> {
  return request('POST', `${cardPath(cardId)}/notes`, {
    body,
    ...withAttachments(attachmentIds),
    ...withRequestId(requestId),
  }) as Promise<CardView>;
}

export interface RunningUpload {
  readonly done: Promise<Attachment>;
  readonly abort: () => void;
}

export function uploadAttachment(
  cardId: number,
  file: File,
  onProgress: (fraction: number) => void,
): RunningUpload {
  const token = currentToken();
  const upload = new XMLHttpRequest();
  const query = new URLSearchParams({ name: file.name, type: file.type });
  upload.open('POST', `${cardPath(cardId)}/attachments?${query.toString()}`);
  if (token !== '') upload.setRequestHeader('authorization', `Bearer ${token}`);
  upload.setRequestHeader('content-type', 'application/octet-stream');
  upload.upload.addEventListener('progress', (event) => {
    if (event.lengthComputable && event.total > 0) onProgress(event.loaded / event.total);
  });
  const done = new Promise<Attachment>((resolve, reject) => {
    upload.addEventListener('load', () => {
      let payload: unknown = null;
      try {
        payload = JSON.parse(upload.responseText);
      } catch {
        payload = null;
      }
      if (upload.status === 401) rejectToken(token, errorReasonOf(payload));
      if (upload.status === 413 && payload === null) {
        reject(new ApiError(413, 'The relay refused a file this large; update the relay server'));
        return;
      }
      try {
        resolve(payloadOf({ status: upload.status, payload }) as Attachment);
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
    upload.addEventListener('error', () => {
      reject(new ApiError(0, 'The upload failed; check the connection'));
    });
    upload.addEventListener('abort', () => {
      reject(new ApiError(0, 'The upload was cancelled'));
    });
  });
  upload.send(file);
  return {
    done,
    abort: () => {
      upload.abort();
    },
  };
}

export async function fetchAttachment(attachmentId: number): Promise<Blob> {
  const token = currentToken();
  const response = await fetch(`/api/attachments/${String(attachmentId)}`, {
    headers: token === '' ? {} : { authorization: `Bearer ${token}` },
    cache: 'no-cache',
  });
  if (response.status === 401) rejectToken(token);
  if (!response.ok)
    throw new ApiError(response.status, `The server answered ${String(response.status)}`);
  return response.blob();
}

export function listCardFiles(cardId: number): Promise<readonly CardFileEntry[]> {
  return request('GET', `/api/cards/${String(cardId)}/files`) as Promise<readonly CardFileEntry[]>;
}

export async function fetchSessionFile(fileId: number): Promise<Blob> {
  const token = currentToken();
  const response = await fetch(`/api/files/${String(fileId)}/download`, {
    headers: token === '' ? {} : { authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (response.status === 401) rejectToken(token);
  if (!response.ok)
    throw new ApiError(response.status, `The server answered ${String(response.status)}`);
  return response.blob();
}

export async function downloadSessionFile(fileId: number): Promise<void> {
  const { url } = (await request('POST', `/api/files/${String(fileId)}/ticket`, {})) as {
    url: string;
  };
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', '');
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
}

export async function openSessionFile(fileId: number): Promise<void> {
  await request('POST', `/api/files/${String(fileId)}/open`, {});
}

export interface Launched {
  readonly target: string;
  readonly sessionId: string | null;
  readonly telegramNotice?: string;
}

async function launch<T extends Launched>(path: string, body: object): Promise<T> {
  const launched = (await request('POST', path, body)) as T;
  if (launched.telegramNotice !== undefined) announceLaunchNotice(launched.telegramNotice);
  return launched;
}

export function startSession(
  cardId: number,
  resume: string | null,
  claudeArgs: readonly string[] = [],
  profileId: number | null = null,
  telegramBot?: boolean,
): Promise<Launched> {
  const body =
    resume !== null
      ? { resume, ...(telegramBot === undefined ? {} : { telegramBot }) }
      : {
          ...(claudeArgs.length > 0 ? { claudeArgs } : {}),
          ...(profileId === null ? {} : { profileId }),
          ...(telegramBot === false ? { telegramBot } : {}),
        };
  return launch(`${cardPath(cardId)}/sessions`, body);
}

export function getLaunchStages(cardId: number): Promise<LaunchStages> {
  return request('GET', `${cardPath(cardId)}/launch`) as Promise<LaunchStages>;
}

function sessionPath(sessionId: string): string {
  return `/api/sessions/${encodeURIComponent(sessionId)}`;
}

export function moveSession(sessionId: string): Promise<Launched> {
  return launch(`${sessionPath(sessionId)}/move`, {});
}

export interface SessionCopy {
  readonly pid: number;
  readonly target: string | null;
  readonly shown: boolean;
}

export function listSessionCopies(
  sessionId: string,
): Promise<{ readonly copies: readonly SessionCopy[] }> {
  return request('GET', `${sessionPath(sessionId)}/copies`) as Promise<{
    readonly copies: readonly SessionCopy[];
  }>;
}

export interface KeptCopy {
  readonly stopped: readonly number[];
  readonly refused: readonly { readonly pid: number; readonly reason: string }[];
}

export function keepSessionCopy(sessionId: string): Promise<KeptCopy> {
  return request('POST', `${sessionPath(sessionId)}/keep`, {}) as Promise<KeptCopy>;
}

export type SessionProcessState = 'running' | 'stopped' | 'ended' | 'unknown';

export interface SessionProcess {
  readonly state: SessionProcessState;
}

export function getSessionProcess(sessionId: string): Promise<SessionProcess> {
  return request('GET', `${sessionPath(sessionId)}/process`) as Promise<SessionProcess>;
}

export function continueSession(sessionId: string): Promise<SessionProcess> {
  return request('POST', `${sessionPath(sessionId)}/continue`, {}) as Promise<SessionProcess>;
}

export function endSession(sessionId: string): Promise<Session> {
  return request('POST', `${sessionPath(sessionId)}/end`, {}) as Promise<Session>;
}

export function setSessionIcon(sessionId: string, icon: string | null): Promise<Session> {
  return request('PUT', `${sessionPath(sessionId)}/icon`, { icon }) as Promise<Session>;
}

export function markReplySeen(sessionId: string): Promise<Session> {
  return request('POST', `${sessionPath(sessionId)}/seen`, {}) as Promise<Session>;
}

export async function uploadSessionIcon(photo: Blob): Promise<string> {
  const token = currentToken();
  const response = await fetch('/api/session-icons', {
    method: 'POST',
    headers: {
      ...(token === '' ? {} : { authorization: `Bearer ${token}` }),
      'content-type': 'image/png',
    },
    body: photo,
  });
  const payload: unknown = await response.json().catch(() => null);
  if (response.status === 401) rejectToken(token);
  if (!response.ok) {
    throw new ApiError(response.status, errorMessageOf(payload, response.status));
  }
  return (payload as { readonly icon: string }).icon;
}

export async function fetchSessionIconImage(contentHash: string): Promise<Blob> {
  const token = currentToken();
  const response = await fetch(`/api/session-icons/${contentHash}.png`, {
    headers: token === '' ? {} : { authorization: `Bearer ${token}` },
  });
  if (response.status === 401) rejectToken(token);
  if (!response.ok)
    throw new ApiError(response.status, `The server answered ${String(response.status)}`);
  return response.blob();
}

export function setSessionClaudeArgs(
  sessionId: string,
  claudeArgs: readonly string[],
): Promise<Session> {
  return request('PUT', `${sessionPath(sessionId)}/claude-args`, {
    claudeArgs,
  }) as Promise<Session>;
}

export function pauseSession(sessionId: string): Promise<Session> {
  return request('POST', `${sessionPath(sessionId)}/pause`, {}) as Promise<Session>;
}

export function unpauseSession(sessionId: string): Promise<Session> {
  return request('POST', `${sessionPath(sessionId)}/unpause`, {}) as Promise<Session>;
}

export function getUsage(): Promise<UsageSnapshot | null> {
  return request('GET', '/api/usage') as Promise<UsageSnapshot | null>;
}

export function listSessions(): Promise<readonly SessionSummary[]> {
  return request('GET', '/api/sessions') as Promise<readonly SessionSummary[]>;
}

export interface MachineFacts {
  readonly userHome: string;
}

export function getMachine(): Promise<MachineFacts> {
  return request('GET', '/api/machine') as Promise<MachineFacts>;
}

export function listMachineSessions(spaceId: number | null): Promise<MachineSessionList> {
  const space = spaceId === null ? '' : `&space=${String(spaceId)}`;
  return request('GET', `/api/sessions?scope=machine${space}`) as Promise<MachineSessionList>;
}

export interface ResumedSession extends Launched {
  readonly cardId: number;
}

export function resumeMachineSession(sessionId: string): Promise<ResumedSession> {
  return launch<ResumedSession>(`${sessionPath(sessionId)}/resume`, {});
}

const sessionHasCardStatus = 409;

export async function createCardForSession(sessionId: string): Promise<CardView> {
  const path = `/api/sessions/${encodeURIComponent(sessionId)}/card`;
  const { status, payload } = await send('POST', path, {});
  if (status === sessionHasCardStatus && isCardView(payload)) return payload;
  if (status < 200 || status > 299) {
    throw new ApiError(status, errorMessageOf(payload, status), errorReasonOf(payload), payload);
  }
  return payload as CardView;
}

function isCardView(payload: unknown): payload is CardView {
  return typeof payload === 'object' && payload !== null && 'card' in payload;
}

const questionPath = (sessionId: string, questionId: number) =>
  `${sessionPath(sessionId)}/questions/${String(questionId)}`;

export async function answerQuestion(
  sessionId: string,
  questionId: number,
  answers: QuestionAnswers,
): Promise<void> {
  await request('POST', `${questionPath(sessionId, questionId)}/answer`, { answers });
}

export async function releaseQuestion(sessionId: string, questionId: number): Promise<void> {
  await request('POST', `${questionPath(sessionId, questionId)}/release`, {});
}

export function getRemoteStatus(): Promise<RemoteView> {
  return request('GET', '/api/remote') as Promise<RemoteView>;
}

export function setRemoteEnabled(enabled: boolean): Promise<RemoteView> {
  return request('POST', '/api/remote', { enabled }) as Promise<RemoteView>;
}

export function connectRelay(relayUrl: string, secret: string): Promise<RemoteView> {
  return request('POST', '/api/remote/connect', { relayUrl, secret }) as Promise<RemoteView>;
}

export interface PairingProfile {
  readonly name: string;
  readonly permissions: DevicePermissions;
}

export function startPairing(profile?: PairingProfile): Promise<PairingLink> {
  return request('POST', '/api/remote/pairing', profile ?? {}) as Promise<PairingLink>;
}

export function startDeviceLink(deviceId: number): Promise<PairingLink> {
  return request(
    'POST',
    `/api/remote/devices/${String(deviceId)}/link`,
    {},
  ) as Promise<PairingLink>;
}

export async function signOutThisDevice(): Promise<void> {
  await request('POST', '/api/remote/sign-out', {});
}

export function renameDevice(deviceId: number, name: string): Promise<ListedDevice> {
  return request('PUT', `/api/remote/devices/${String(deviceId)}/name`, {
    name,
  }) as Promise<ListedDevice>;
}

export function saveDevicePermissions(
  deviceId: number,
  permissions: DevicePermissions,
): Promise<ListedDevice> {
  return request(
    'PUT',
    `/api/remote/devices/${String(deviceId)}/permissions`,
    permissions,
  ) as Promise<ListedDevice>;
}

export function getAccess(): Promise<AccessView> {
  return request('GET', '/api/access') as Promise<AccessView>;
}

export function listDevices(): Promise<readonly ListedDevice[]> {
  return request('GET', '/api/remote/devices') as Promise<readonly ListedDevice[]>;
}

export async function revokeDevice(deviceId: number): Promise<void> {
  await request('DELETE', `/api/remote/devices/${String(deviceId)}`);
}

export function getRelayServer(): Promise<RelayServerView> {
  return request('GET', '/api/remote/server') as Promise<RelayServerView>;
}

export function saveRelayServer(settings: RelayServerSettings): Promise<RelayServerView> {
  return request('PUT', '/api/remote/server', settings) as Promise<RelayServerView>;
}

export function listSshKeys(): Promise<SshKeyList> {
  return request('GET', '/api/remote/server/keys') as Promise<SshKeyList>;
}

export function fetchHostKey(): Promise<HostKeyOffer> {
  return request('POST', '/api/remote/server/host-key', {}) as Promise<HostKeyOffer>;
}

export function confirmHostKey(fingerprint: string): Promise<HostKeyView> {
  return request('POST', '/api/remote/server/host-key/confirm', {
    fingerprint,
  }) as Promise<HostKeyView>;
}

export function checkRelayServer(): Promise<readonly ServerCheck[]> {
  return request('POST', '/api/remote/server/check', {}) as Promise<readonly ServerCheck[]>;
}

export function deployRelay(): Promise<RelayJob> {
  return request('POST', '/api/remote/server/deploy', {}) as Promise<RelayJob>;
}

export function removeRelay(purgeCertificate: boolean): Promise<RelayJob> {
  return request('POST', '/api/remote/server/remove', { purgeCertificate }) as Promise<RelayJob>;
}

export function cancelRelayJob(): Promise<RelayJob | null> {
  return request('POST', '/api/remote/server/job/cancel', {}) as Promise<RelayJob | null>;
}

export function getRelayJob(): Promise<RelayJob | null> {
  return request('GET', '/api/remote/server/job') as Promise<RelayJob | null>;
}

export async function claimDevice(code: string, name: string): Promise<string> {
  const response = await fetch('/api/remote/claim', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code, name }),
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(response.status, errorMessageOf(payload, response.status));
  const token =
    typeof payload === 'object' && payload !== null && 'token' in payload ? payload.token : null;
  if (typeof token !== 'string' || token === '') {
    throw new ApiError(response.status, 'The board answered without a device token');
  }
  return token;
}

export async function getCloudUrl(): Promise<string> {
  const account = (await request('GET', '/api/account')) as Pick<AccountView, 'cloudUrl'>;
  return account.cloudUrl;
}

export function joinWaitlist(
  email: string,
  plan: WaitlistPlan,
  consent: boolean,
): Promise<WaitlistSignUp> {
  return request('POST', '/api/account/waitlist', {
    email,
    plan,
    consent,
  }) as Promise<WaitlistSignUp>;
}

export function getRelease(): Promise<ReleaseView> {
  return request('GET', '/api/release') as Promise<ReleaseView>;
}
