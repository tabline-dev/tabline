import type {
  CardStatus,
  CardSummary,
  CardView,
  ItemPlacement,
  Project,
} from '@tracker/core/types';
import { currentToken, rejectToken } from './token.ts';

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = new.target.name;
    this.status = status;
  }
}

export interface CardChanges {
  readonly title?: string;
  readonly description?: string;
  readonly status?: CardStatus;
}

export interface ItemChanges {
  readonly text?: string;
  readonly done?: boolean;
}

async function request(method: string, path: string, body?: unknown): Promise<unknown> {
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
  if (response.status === 401) rejectToken(token);
  if (!response.ok) throw new ApiError(response.status, errorMessageOf(payload, response.status));
  return payload;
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

export function addNote(cardId: number, body: string): Promise<CardView> {
  return request('POST', `${cardPath(cardId)}/notes`, { body }) as Promise<CardView>;
}

export function startSession(cardId: number, resume: string | null): Promise<{ target: string }> {
  return request('POST', `${cardPath(cardId)}/sessions`, {
    ...(resume === null ? {} : { resume }),
  }) as Promise<{ target: string }>;
}
