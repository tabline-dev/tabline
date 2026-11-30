import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { rejectToken, currentToken } = vi.hoisted(() => ({
  rejectToken: vi.fn(),
  currentToken: vi.fn(() => 'secret'),
}));

vi.mock('../src/api/token.ts', () => ({ currentToken, rejectToken }));

const { ApiError, addNote, createCard, listCards } = await import('../src/api/client.ts');

const fetchMock = vi.fn();

function answer(status: number, body: unknown) {
  fetchMock.mockResolvedValue({
    status,
    ok: status >= 200 && status < 300,
    json: () =>
      body === undefined ? Promise.reject(new SyntaxError('empty')) : Promise.resolve(body),
  });
}

describe('client requests', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    rejectToken.mockReset();
    currentToken.mockReturnValue('secret');
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends the token as a bearer header and returns the parsed body', async () => {
    answer(200, [{ card: { id: 1 } }]);
    expect(await listCards(null)).toEqual([{ card: { id: 1 } }]);
    expect(fetchMock).toHaveBeenCalledWith('/api/cards', {
      method: 'GET',
      headers: { authorization: 'Bearer secret' },
      body: null,
    });
  });

  it('sends no authorization header when there is no token', async () => {
    currentToken.mockReturnValue('');
    answer(200, []);
    await listCards(4);
    expect(fetchMock).toHaveBeenCalledWith('/api/cards?projectId=4', {
      method: 'GET',
      headers: {},
      body: null,
    });
  });

  it('sends a JSON body with its content type', async () => {
    answer(200, { card: { id: 2 } });
    await addNote(2, 'hello');
    expect(fetchMock).toHaveBeenCalledWith('/api/cards/2/notes', {
      method: 'POST',
      headers: { authorization: 'Bearer secret', 'content-type': 'application/json' },
      body: JSON.stringify({ body: 'hello' }),
    });
  });

  it('throws the error message the server sent with the status', async () => {
    answer(400, { error: 'Title is required' });
    const failure = await createCard({ projectId: 1, title: '' }).catch((cause: unknown) => cause);
    expect(failure).toBeInstanceOf(ApiError);
    expect((failure as InstanceType<typeof ApiError>).message).toBe('Title is required');
    expect((failure as InstanceType<typeof ApiError>).status).toBe(400);
  });

  it('names its error class ApiError', async () => {
    answer(400, { error: 'Title is required' });
    const failure = await createCard({ projectId: 1, title: '' }).catch((cause: unknown) => cause);
    expect((failure as InstanceType<typeof ApiError>).name).toBe('ApiError');
  });

  it('names the status when the error body has no message', async () => {
    answer(500, undefined);
    await expect(listCards(null)).rejects.toThrow('The server answered 500');
  });

  it('names the status when the error field is not text', async () => {
    answer(502, { error: 7 });
    await expect(listCards(null)).rejects.toThrow('The server answered 502');
  });

  it('rejects the token that was sent when the server answers 401', async () => {
    answer(401, { error: 'Unauthorized' });
    await expect(listCards(null)).rejects.toThrow('Unauthorized');
    expect(rejectToken).toHaveBeenCalledWith('secret');
  });

  it('keeps the token when the server answers anything but 401', async () => {
    answer(403, { error: 'Forbidden' });
    await expect(listCards(null)).rejects.toThrow('Forbidden');
    expect(rejectToken).not.toHaveBeenCalled();
  });
});
