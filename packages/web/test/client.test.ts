import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { rejectToken, currentToken } = vi.hoisted(() => ({
  rejectToken: vi.fn(),
  currentToken: vi.fn(() => 'secret'),
}));

vi.mock('../src/api/token.ts', () => ({ currentToken, rejectToken }));

const {
  ApiError,
  addItem,
  addNote,
  claimDevice,
  continueSession,
  endSession,
  setSessionClaudeArgs,
  setSessionIcon,
  createCard,
  createCardForSession,
  getSessionProcess,
  getTerminalTheme,
  listCards,
  listFolders,
  listSessions,
  disconnectSessionTelegram,
  restartWithNewProxy,
  restartStaleSessions,
  checkProxy,
  moveSession,
  resumeMachineSession,
  startSession,
  uploadAttachment,
  uploadSessionIcon,
  fetchSessionIconImage,
  joinWaitlist,
} = await import('../src/api/client.ts');
const { listenToLaunchNotices, listenToRelaunches } = await import('../src/launch-notices.ts');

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

  it('lists the folders at a path, answering nothing for a path that does not exist', async () => {
    const listing = { path: '/srv', parent: '/', truncated: false, folders: [] };
    answer(200, listing);
    expect(await listFolders('~/a b', false)).toEqual(listing);
    expect(fetchMock).toHaveBeenCalledWith('/api/folders?path=~%2Fa%20b', expect.anything());
    await listFolders('/srv', true);
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/folders?path=%2Fsrv&hidden=1',
      expect.anything(),
    );
    answer(404, { error: '/nowhere does not exist' });
    expect(await listFolders('/nowhere', false)).toBeNull();
    answer(403, { error: "/root cannot be read by the board's user" });
    await expect(listFolders('/root', false)).rejects.toThrow(
      "/root cannot be read by the board's user",
    );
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

  it('sends the request id and the files of a new step and a new note', async () => {
    answer(201, { card: { id: 2 } });
    await addItem(2, 'Charger', [7], 'r-1');
    expect(fetchMock).toHaveBeenLastCalledWith('/api/cards/2/items', {
      method: 'POST',
      headers: { authorization: 'Bearer secret', 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'Charger', attachmentIds: [7], requestId: 'r-1' }),
    });
    await addNote(2, 'Seen', [], 'r-2');
    expect(fetchMock).toHaveBeenLastCalledWith('/api/cards/2/notes', {
      method: 'POST',
      headers: { authorization: 'Bearer secret', 'content-type': 'application/json' },
      body: JSON.stringify({ body: 'Seen', requestId: 'r-2' }),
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
    expect(rejectToken).toHaveBeenCalledWith('secret', null);
  });

  it('passes on that the board no longer knows this device', async () => {
    answer(401, {
      error: 'This device is not paired with the board any more',
      reason: 'device-not-paired',
    });
    await expect(listCards(null)).rejects.toThrow('not paired');
    expect(rejectToken).toHaveBeenCalledWith('secret', 'device-not-paired');
  });

  it('claims a pairing code without sending any token and returns the device token', async () => {
    answer(200, { token: 'device-token' });
    expect(await claimDevice('code', 'iPhone Safari')).toBe('device-token');
    expect(fetchMock).toHaveBeenCalledWith('/api/remote/claim', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: 'code', name: 'iPhone Safari' }),
    });
  });

  it('fails a claim with the reason the board gave', async () => {
    answer(403, {
      error:
        "This pairing link was already used or has expired. Ask the board's owner for a new link.",
    });
    await expect(claimDevice('code', 'Phone')).rejects.toThrow(
      "This pairing link was already used or has expired. Ask the board's owner for a new link.",
    );
    expect(rejectToken).not.toHaveBeenCalled();
  });

  it('keeps the token when the server answers anything but 401', async () => {
    answer(403, { error: 'Forbidden' });
    await expect(listCards(null)).rejects.toThrow('Forbidden');
    expect(rejectToken).not.toHaveBeenCalled();
  });

  it('lists the live sessions', async () => {
    answer(200, [{ session: { id: 's' } }]);
    expect(await listSessions()).toEqual([{ session: { id: 's' } }]);
    expect(fetchMock).toHaveBeenCalledWith('/api/sessions', {
      method: 'GET',
      headers: { authorization: 'Bearer secret' },
      body: null,
    });
  });

  it('asks how the process of a session is doing', async () => {
    answer(200, { state: 'stopped' });
    expect(await getSessionProcess('s 1')).toEqual({ state: 'stopped' });
    expect(fetchMock).toHaveBeenCalledWith('/api/sessions/s%201/process', {
      method: 'GET',
      headers: { authorization: 'Bearer secret' },
      body: null,
    });
  });

  it('sends the ticked consent box with a waitlist sign-up', async () => {
    answer(200, { joined: true, email: 'bob@example.com', plan: 'team' });
    expect(await joinWaitlist('bob@example.com', 'team', true)).toEqual({
      joined: true,
      email: 'bob@example.com',
      plan: 'team',
    });
    expect(fetchMock).toHaveBeenCalledWith('/api/account/waitlist', {
      method: 'POST',
      headers: { authorization: 'Bearer secret', 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'bob@example.com', plan: 'team', consent: true }),
    });
  });

  it('asks the server to end a session', async () => {
    answer(200, { id: 's1', state: 'done' });
    expect(await endSession('s1')).toEqual({ id: 's1', state: 'done' });
    expect(fetchMock).toHaveBeenCalledWith('/api/sessions/s1/end', {
      method: 'POST',
      headers: { authorization: 'Bearer secret', 'content-type': 'application/json' },
      body: '{}',
    });
  });

  it('asks the server to set or remove the icon of a session', async () => {
    answer(200, { id: 's1', icon: '🧪' });
    expect(await setSessionIcon('s1', '🧪')).toEqual({ id: 's1', icon: '🧪' });
    expect(fetchMock).toHaveBeenCalledWith('/api/sessions/s1/icon', {
      method: 'PUT',
      headers: { authorization: 'Bearer secret', 'content-type': 'application/json' },
      body: '{"icon":"🧪"}',
    });
  });

  it('uploads a session photo as a PNG and answers the icon that names it', async () => {
    answer(201, { icon: `image:${'a'.repeat(64)}` });
    const photo = new Blob(['png'], { type: 'image/png' });
    expect(await uploadSessionIcon(photo)).toBe(`image:${'a'.repeat(64)}`);
    expect(fetchMock).toHaveBeenCalledWith('/api/session-icons', {
      method: 'POST',
      headers: { authorization: 'Bearer secret', 'content-type': 'image/png' },
      body: photo,
    });
  });

  it('says why the board refused a session photo', async () => {
    answer(400, { error: 'A session photo must be a PNG image' });
    await expect(uploadSessionIcon(new Blob(['x'], { type: 'image/png' }))).rejects.toThrow(
      'A session photo must be a PNG image',
    );
  });

  it('loads a session photo with the board token', async () => {
    const photo = new Blob(['png'], { type: 'image/png' });
    fetchMock.mockResolvedValue({ status: 200, ok: true, blob: () => Promise.resolve(photo) });
    expect(await fetchSessionIconImage('b'.repeat(64))).toBe(photo);
    expect(fetchMock).toHaveBeenCalledWith(`/api/session-icons/${'b'.repeat(64)}.png`, {
      headers: { authorization: 'Bearer secret' },
    });
  });

  it('stores the Claude arguments of a session', async () => {
    answer(200, { id: 's1', claudeArgs: ['--model', 'opus'] });
    await setSessionClaudeArgs('s1', ['--model', 'opus']);
    expect(fetchMock).toHaveBeenCalledWith('/api/sessions/s1/claude-args', {
      method: 'PUT',
      headers: { authorization: 'Bearer secret', 'content-type': 'application/json' },
      body: '{"claudeArgs":["--model","opus"]}',
    });
  });

  it('starts a new session with Claude arguments only when there are some', async () => {
    answer(201, { target: 'tabline-1', sessionId: null });
    await startSession(1, null, ['--model', 'opus']);
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/cards/1/sessions',
      expect.objectContaining({ body: '{"claudeArgs":["--model","opus"]}' }),
    );
    await startSession(1, null, []);
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/cards/1/sessions',
      expect.objectContaining({ body: '{}' }),
    );
  });

  it('starts a new session with a launch profile only when one is chosen', async () => {
    answer(201, { target: 'tabline-1', sessionId: null });
    await startSession(1, null, [], 3);
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/cards/1/sessions',
      expect.objectContaining({ body: '{"profileId":3}' }),
    );
    await startSession(1, null, ['--verbose'], 3);
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/cards/1/sessions',
      expect.objectContaining({ body: '{"claudeArgs":["--verbose"],"profileId":3}' }),
    );
  });

  it('tells the server when a new session gets no Telegram bot', async () => {
    answer(201, { target: 'tabline-1', sessionId: null });
    await startSession(1, null, [], null, false);
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/cards/1/sessions',
      expect.objectContaining({ body: '{"telegramBot":false}' }),
    );
  });

  it('tells the server whether a resumed session gets a Telegram bot only when that was chosen', async () => {
    answer(201, { target: 'tabline-1', sessionId: 's1' });
    await startSession(1, 's1');
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/cards/1/sessions',
      expect.objectContaining({ body: '{"resume":"s1"}' }),
    );
    answer(201, { target: 'tabline-1', sessionId: 's1' });
    await startSession(1, 's1', [], null, true);
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/cards/1/sessions',
      expect.objectContaining({ body: '{"resume":"s1","telegramBot":true}' }),
    );
  });

  it('asks the server to continue a paused session', async () => {
    answer(200, { state: 'running' });
    expect(await continueSession('s1')).toEqual({ state: 'running' });
    expect(fetchMock).toHaveBeenCalledWith('/api/sessions/s1/continue', {
      method: 'POST',
      headers: { authorization: 'Bearer secret', 'content-type': 'application/json' },
      body: '{}',
    });
  });

  it('asks for the system terminal theme', async () => {
    answer(200, { source: 'none' });
    expect(await getTerminalTheme()).toEqual({ source: 'none' });
    expect(fetchMock).toHaveBeenCalledWith('/api/terminal-theme', {
      method: 'GET',
      headers: { authorization: 'Bearer secret' },
      body: null,
    });
  });

  it('makes a card for a session and returns its view', async () => {
    answer(201, { card: { id: 8 } });
    expect(await createCardForSession('0a1b')).toEqual({ card: { id: 8 } });
    expect(fetchMock).toHaveBeenCalledWith('/api/sessions/0a1b/card', {
      method: 'POST',
      headers: { authorization: 'Bearer secret', 'content-type': 'application/json' },
      body: '{}',
    });
  });

  it('returns the card a session already has when the server refuses to make another', async () => {
    answer(409, { card: { id: 3 } });
    expect(await createCardForSession('0a1b')).toEqual({ card: { id: 3 } });
  });

  it('fails with the server message when no card can be made for a session', async () => {
    answer(404, { error: 'Session 0a1b is not known to Tabline' });
    await expect(createCardForSession('0a1b')).rejects.toThrow(
      'Session 0a1b is not known to Tabline',
    );
  });

  it('announces the Telegram notice a launch answers with', async () => {
    const heard: string[] = [];
    const stopListening = listenToLaunchNotices((notice) => heard.push(notice));
    answer(201, { target: 'tabline-1', sessionId: null, telegramNotice: 'Started without a bot' });
    expect(await startSession(1, null)).toMatchObject({ target: 'tabline-1' });
    answer(201, { target: 'tabline-2', sessionId: 's1', telegramNotice: 'No bot either' });
    await moveSession('s1');
    answer(201, {
      target: 'tabline-5',
      sessionId: 's2',
      cardId: 3,
      telegramNotice: 'From the list',
    });
    expect(await resumeMachineSession('s2')).toMatchObject({ cardId: 3 });
    answer(201, { target: 'tabline-3', sessionId: null });
    await startSession(1, null);
    stopListening();
    answer(201, { target: 'tabline-4', sessionId: null, telegramNotice: 'Unheard' });
    await startSession(1, null);
    expect(heard).toEqual(['Started without a bot', 'No bot either', 'From the list']);
  });

  it('announces the restart and the notice when it disconnects a Telegram bot', async () => {
    const notices: string[] = [];
    const relaunched: string[] = [];
    const stopNotices = listenToLaunchNotices((notice) => notices.push(notice));
    const stopRelaunches = listenToRelaunches((sessionId) => relaunched.push(sessionId));
    answer(201, { target: 'tabline-1', sessionId: 's1', telegramNotice: 'No bot' });
    await disconnectSessionTelegram('s1');
    stopNotices();
    stopRelaunches();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/sessions/s1/telegram/disconnect',
      expect.objectContaining({ method: 'POST' }),
    );
    expect(notices).toEqual(['No bot']);
    expect(relaunched).toEqual(['s1']);
  });

  it('announces the restart when it restarts a session with its new proxy', async () => {
    const relaunched: string[] = [];
    const stopRelaunches = listenToRelaunches((sessionId) => relaunched.push(sessionId));
    answer(201, { target: 'tabline-1', sessionId: 's1' });
    await restartWithNewProxy('s1');
    stopRelaunches();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/sessions/s1/proxy/restart',
      expect.objectContaining({ method: 'POST' }),
    );
    expect(relaunched).toEqual(['s1']);
  });

  it('announces each session it restarted onto the new board default, not the ones that failed', async () => {
    const relaunched: string[] = [];
    const stopRelaunches = listenToRelaunches((sessionId) => relaunched.push(sessionId));
    const sessions = [
      { id: 's1', title: 'Fix login', error: null },
      { id: 's2', title: 'Video', error: 'The board cannot tell how this session was started' },
    ];
    answer(200, { sessions });
    expect(await restartStaleSessions()).toEqual({ sessions });
    stopRelaunches();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/proxy/restart-sessions',
      expect.objectContaining({ method: 'POST' }),
    );
    expect(relaunched).toEqual(['s1']);
  });

  it('asks the board to check a proxy', async () => {
    answer(200, { outcome: 'reachable', message: 'Anthropic reachable through this proxy' });
    await checkProxy({ url: 'http://p.lan:1', noProxy: '', keepPassword: false, sessionId: 's1' });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/proxy/check',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          url: 'http://p.lan:1',
          noProxy: '',
          keepPassword: false,
          sessionId: 's1',
        }),
      }),
    );
  });
});

class FakeUpload extends EventTarget {
  static last: FakeUpload | null = null;
  readonly upload = new EventTarget();
  readonly headers: Record<string, string> = {};
  method = '';
  url = '';
  sent: unknown = null;
  status = 0;
  responseText = '';
  aborted = false;

  constructor() {
    super();
    FakeUpload.last = this;
  }

  open(method: string, url: string): void {
    this.method = method;
    this.url = url;
  }

  setRequestHeader(name: string, value: string): void {
    this.headers[name] = value;
  }

  send(body: unknown): void {
    this.sent = body;
  }

  abort(): void {
    this.aborted = true;
    this.dispatchEvent(new Event('abort'));
  }

  answer(status: number, body: unknown): void {
    this.status = status;
    this.responseText = JSON.stringify(body);
    this.dispatchEvent(new Event('load'));
  }
}

describe('uploading an attachment', () => {
  beforeEach(() => {
    rejectToken.mockReset();
    currentToken.mockReturnValue('secret');
    vi.stubGlobal('XMLHttpRequest', FakeUpload);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends the file as raw bytes with its name and type, reports progress and gives back the record', async () => {
    const progress: number[] = [];
    const file = new File(['bytes'], 'screen shot.png', { type: 'image/png' });
    const running = uploadAttachment(2, file, (fraction) => progress.push(fraction));
    const upload = FakeUpload.last;
    if (upload === null) throw new Error('no upload started');
    expect(upload.method).toBe('POST');
    expect(upload.url).toBe('/api/cards/2/attachments?name=screen+shot.png&type=image%2Fpng');
    expect(upload.headers).toEqual({
      authorization: 'Bearer secret',
      'content-type': 'application/octet-stream',
    });
    expect(upload.sent).toBe(file);
    upload.upload.dispatchEvent(
      Object.assign(new Event('progress'), { lengthComputable: true, loaded: 1, total: 4 }),
    );
    upload.answer(201, { id: 7, name: 'screen shot.png' });
    expect(await running.done).toEqual({ id: 7, name: 'screen shot.png' });
    expect(progress).toEqual([0.25]);
  });

  it('fails with the message the server sent', async () => {
    const running = uploadAttachment(2, new File(['x'], 'a.bin'), () => undefined);
    FakeUpload.last?.answer(413, { error: 'A file can be at most 25 MB' });
    await expect(running.done).rejects.toThrow('A file can be at most 25 MB');
  });

  it('says the relay refused a file it answered too large without a JSON body', async () => {
    const running = uploadAttachment(2, new File(['x'], 'a.bin'), () => undefined);
    const upload = FakeUpload.last;
    if (upload === null) throw new Error('no upload started');
    upload.status = 413;
    upload.responseText = 'Request body is too large';
    upload.dispatchEvent(new Event('load'));
    await expect(running.done).rejects.toThrow(
      'The relay refused a file this large; update the relay server',
    );
  });

  it('stops the request when cancelled', async () => {
    const running = uploadAttachment(2, new File(['x'], 'a.bin'), () => undefined);
    running.abort();
    expect(FakeUpload.last?.aborted).toBe(true);
    await expect(running.done).rejects.toThrow('The upload was cancelled');
  });
});
