import type {
  CardStatus,
  CardSummary,
  CardView,
  Device,
  ItemPlacement,
  MachineSessionList,
  PairingLink,
  Project,
  QuestionAnswers,
  RemoteView,
  Session,
  SessionSummary,
  Space,
  SpaceFolderCheck,
  UsageSnapshot,
} from '@tracker/core/types';
import { currentToken, rejectToken } from './token.ts';

export class ApiError extends Error {
  readonly status: number;
  readonly reason: string | null;

  constructor(status: number, message: string, reason: string | null = null) {
    super(message);
    this.name = new.target.name;
    this.status = status;
    this.reason = reason;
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
  const { status, payload } = await send(method, path, body);
  if (status < 200 || status > 299) {
    throw new ApiError(status, errorMessageOf(payload, status), errorReasonOf(payload));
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

export function listProjects(): Promise<readonly Project[]> {
  return request('GET', '/api/projects') as Promise<readonly Project[]>;
}

export interface SpaceChanges {
  readonly name?: string;
  readonly folders?: readonly string[];
}

const spacePath = (spaceId: number) => `/api/spaces/${String(spaceId)}`;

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

export async function deleteSpace(spaceId: number): Promise<void> {
  await request('DELETE', spacePath(spaceId));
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

export function updateCard(cardId: number, changes: CardChanges): Promise<CardView> {
  return request('PATCH', cardPath(cardId), changes) as Promise<CardView>;
}

export function addItem(cardId: number, text: string): Promise<CardView> {
  return request('POST', `${cardPath(cardId)}/items`, { text }) as Promise<CardView>;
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

export function sendSteps(cardId: number, itemIds: readonly number[]): Promise<SentSteps> {
  return request('POST', `${cardPath(cardId)}/send`, { itemIds }) as Promise<SentSteps>;
}

export type SessionNotice = 'told' | 'interrupted' | 'not-told' | 'none';

export interface DeletedStep extends CardView {
  readonly sessionNotice: SessionNotice;
}

export function askAboutStep(cardId: number, itemId: number, question: string): Promise<SentSteps> {
  return request('POST', `${cardPath(cardId)}/items/${String(itemId)}/question`, {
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

export function deleteNote(cardId: number, noteId: number): Promise<CardView> {
  return request('DELETE', `${cardPath(cardId)}/notes/${String(noteId)}`) as Promise<CardView>;
}

export function restoreNote(cardId: number, noteId: number): Promise<CardView> {
  return request(
    'POST',
    `${cardPath(cardId)}/notes/${String(noteId)}/restore`,
  ) as Promise<CardView>;
}

export function addNote(cardId: number, body: string): Promise<CardView> {
  return request('POST', `${cardPath(cardId)}/notes`, { body }) as Promise<CardView>;
}

export interface Launched {
  readonly target: string;
  readonly sessionId: string | null;
}

export function startSession(cardId: number, resume: string | null): Promise<Launched> {
  return request('POST', `${cardPath(cardId)}/sessions`, {
    ...(resume === null ? {} : { resume }),
  }) as Promise<Launched>;
}

function sessionPath(sessionId: string): string {
  return `/api/sessions/${encodeURIComponent(sessionId)}`;
}

export function moveSession(sessionId: string): Promise<Launched> {
  return request('POST', `${sessionPath(sessionId)}/move`, {}) as Promise<Launched>;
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
  return request('POST', `${sessionPath(sessionId)}/resume`, {}) as Promise<ResumedSession>;
}

const sessionHasCardStatus = 409;

export async function createCardForSession(sessionId: string): Promise<CardView> {
  const path = `/api/sessions/${encodeURIComponent(sessionId)}/card`;
  const { status, payload } = await send('POST', path, {});
  if (status === sessionHasCardStatus && isCardView(payload)) return payload;
  if (status < 200 || status > 299) {
    throw new ApiError(status, errorMessageOf(payload, status), errorReasonOf(payload));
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

export function startPairing(): Promise<PairingLink> {
  return request('POST', '/api/remote/pairing', {}) as Promise<PairingLink>;
}

export function listDevices(): Promise<readonly Device[]> {
  return request('GET', '/api/remote/devices') as Promise<readonly Device[]>;
}

export async function revokeDevice(deviceId: number): Promise<void> {
  await request('DELETE', `/api/remote/devices/${String(deviceId)}`);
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
