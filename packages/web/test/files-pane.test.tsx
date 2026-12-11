import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CardFileEntry } from '@tracker/core/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FilesPane } from '../src/components/FilesPane.tsx';
import { NotesFeed } from '../src/components/NotesFeed.tsx';

vi.mock('../src/api/token.ts', () => ({
  currentToken: () => 'secret',
  rejectToken: vi.fn(),
}));

const sessionId = '11111111-1111-4111-8111-111111111111';
const otherSessionId = '22222222-2222-4222-8222-222222222222';
const cardId = 5;

function entry(overrides: Partial<CardFileEntry>): CardFileEntry {
  return {
    sessionId,
    sessionTitle: null,
    id: 1,
    name: 'report.pdf',
    dir: '',
    size: 2048,
    exists: true,
    lastChangedAt: new Date(Date.now() - 5 * 60_000).toISOString(),
    offered: false,
    title: null,
    ...overrides,
  };
}

const fetchMock = vi.fn();
const navigations: { readonly href: string; readonly download: string | null }[] = [];

function answerWith(files: readonly CardFileEntry[]) {
  fetchMock.mockImplementation((url: string) => {
    if (url.endsWith('/files')) {
      return Promise.resolve(new Response(JSON.stringify(files), { status: 200 }));
    }
    const ticketOf = /^\/api\/files\/(\d+)\/ticket$/.exec(url);
    if (ticketOf !== null) {
      return Promise.resolve(
        new Response(JSON.stringify({ url: `/api/files/download?ticket=t${ticketOf[1] ?? ''}` }), {
          status: 200,
        }),
      );
    }
    return Promise.resolve(new Response('null', { status: 404 }));
  });
}

beforeEach(() => {
  fetchMock.mockReset();
  navigations.length = 0;
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    navigations.push({
      href: this.getAttribute('href') ?? '',
      download: this.getAttribute('download'),
    });
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('FilesPane', () => {
  it('lists each file with its folder, size, age and the title it was shared under', async () => {
    answerWith([
      entry({ id: 2, name: 'q3.pdf', offered: true, title: 'Quarterly report' }),
      entry({ id: 1, name: 'plan.md', dir: 'docs', size: 300 }),
    ]);
    render(<FilesPane cardId={cardId} labelsSessions={false} />);
    const rows = await screen.findAllByRole('listitem');
    expect(rows.map((row) => row.textContent)).toEqual([
      'q3.pdf2 KB5 min agoShared as Quarterly report',
      'plan.mddocs300 B5 min ago',
    ]);
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/cards/${String(cardId)}/files`,
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('names the session of each file when the card has more than one session', async () => {
    answerWith([
      entry({ id: 2, name: 'b.txt', sessionId: otherSessionId, sessionTitle: 'Second go' }),
      entry({ id: 1, name: 'a.txt' }),
    ]);
    render(<FilesPane cardId={cardId} labelsSessions />);
    const rows = await screen.findAllByRole('listitem');
    expect(within(rows[0] as HTMLElement).getByText('Second go').className).toBe(
      'session-file-session',
    );
    expect(within(rows[1] as HTMLElement).getByText('Session 11111111')).toBeDefined();
  });

  it('downloads a file on click by letting the browser open a one-time download link', async () => {
    answerWith([entry({ id: 7, name: 'отчёт.txt' })]);
    render(<FilesPane cardId={cardId} labelsSessions={false} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Download отчёт.txt' }));
    await waitFor(() => {
      expect(navigations).toEqual([{ href: '/api/files/download?ticket=t7', download: '' }]);
    });
    const ticketCall = fetchMock.mock.calls.find(([url]) => url === '/api/files/7/ticket');
    expect(ticketCall?.[1]).toMatchObject({
      method: 'POST',
      headers: { authorization: 'Bearer secret' },
    });
    expect(fetchMock.mock.calls.map(([url]) => String(url))).not.toContain(
      '/api/files/download?ticket=t7',
    );
  });

  it('marks a deleted file as gone and does not offer to download it', async () => {
    answerWith([entry({ name: 'old.log', exists: false, size: null })]);
    render(<FilesPane cardId={cardId} labelsSessions={false} />);
    const row = await screen.findByRole('listitem');
    expect(within(row).getByText('Deleted')).toBeDefined();
    expect(within(row).queryByRole('button')).toBeNull();
  });

  it('says where files come from while there are none', async () => {
    answerWith([]);
    render(<FilesPane cardId={cardId} labelsSessions={false} />);
    expect(await screen.findByText('Files the session writes appear here.')).toBeDefined();
  });
});

describe('searching the files', () => {
  const library = [
    entry({ id: 1, name: 'Report.pdf', dir: 'docs/q3' }),
    entry({ id: 2, name: 'plan.md', dir: 'docs' }),
    entry({ id: 3, name: 'main.ts', dir: 'src/app' }),
  ];

  async function openPane(files: readonly CardFileEntry[] = library) {
    answerWith(files);
    const view = render(<FilesPane cardId={cardId} labelsSessions={false} />);
    await screen.findAllByRole('listitem');
    return view;
  }

  const names = () =>
    screen
      .queryAllByRole('listitem')
      .map((row) => row.querySelector('.session-file-name')?.textContent);

  it('filters by file name ignoring case', async () => {
    await openPane();
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search files' }), 'REPORT');
    expect(names()).toEqual(['Report.pdf']);
  });

  it('filters by the folder a file is in', async () => {
    await openPane();
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search files' }), 'src/app');
    expect(names()).toEqual(['main.ts']);
  });

  it('keeps only files that match every space-separated word', async () => {
    await openPane();
    const field = screen.getByRole('searchbox', { name: 'Search files' });
    await userEvent.type(field, 'docs');
    expect(names()).toEqual(['Report.pdf', 'plan.md']);
    await userEvent.type(field, ' q3 pdf');
    expect(names()).toEqual(['Report.pdf']);
  });

  it('highlights the matched part of the name', async () => {
    await openPane();
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search files' }), 'port pdf');
    const marks = Array.from(document.querySelectorAll('.session-file-name mark')).map(
      (mark) => mark.textContent,
    );
    expect(marks).toEqual(['port', 'pdf']);
  });

  it('says nothing matches and clears the search from the button', async () => {
    await openPane();
    const field = screen.getByRole('searchbox', { name: 'Search files' });
    await userEvent.type(field, 'zzz');
    expect(screen.getByText('No files match')).toBeDefined();
    expect(names()).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(screen.queryByText('No files match')).toBeNull();
    expect(names()).toHaveLength(3);
    expect((field as HTMLInputElement).value).toBe('');
  });

  it('clears the search on Escape', async () => {
    await openPane();
    const field = screen.getByRole('searchbox', { name: 'Search files' });
    await userEvent.type(field, 'plan');
    expect(names()).toEqual(['plan.md']);
    await userEvent.keyboard('{Escape}');
    expect((field as HTMLInputElement).value).toBe('');
    expect(names()).toHaveLength(3);
  });

  it('hides the search while the pane has no files', async () => {
    answerWith([]);
    render(<FilesPane cardId={cardId} labelsSessions={false} />);
    await screen.findByText('Files the session writes appear here.');
    expect(screen.queryByRole('searchbox')).toBeNull();
  });

  it('focuses the search on Ctrl+F only while focus is inside the pane', async () => {
    const { container } = await openPane();
    const outside = document.createElement('button');
    document.body.append(outside);
    outside.focus();
    const outsideEvent = new KeyboardEvent('keydown', {
      key: 'f',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    outside.dispatchEvent(outsideEvent);
    expect(outsideEvent.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(outside);
    outside.remove();

    const row = container.querySelector('button.session-file-row') as HTMLElement;
    row.focus();
    await userEvent.keyboard('{Control>}f{/Control}');
    expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: 'Search files' }));
  });

  it('focuses the search on Cmd+F inside the pane', async () => {
    const { container } = await openPane();
    (container.querySelector('button.session-file-row') as HTMLElement).focus();
    await userEvent.keyboard('{Meta>}f{/Meta}');
    expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: 'Search files' }));
  });

  it('keeps the search text while the pane stays open and drops it on a new pane', async () => {
    const first = await openPane();
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search files' }), 'plan');
    first.unmount();
    await openPane();
    expect(screen.getByRole<HTMLInputElement>('searchbox', { name: 'Search files' }).value).toBe(
      '',
    );
  });
});

describe('a shared file in a note', () => {
  const note = {
    id: 1,
    cardId: 1,
    author: sessionId,
    body: 'Here it is: [Quarterly report](trk-file:7)',
    createdAt: '2026-11-27T10:00:00.000Z',
    attachments: [],
  };

  it('shows the title as a link that downloads the file', async () => {
    answerWith([]);
    render(<NotesFeed notes={[note]} onAdd={vi.fn()} onDelete={vi.fn()} />);
    const link = screen.getByRole('button', { name: 'Download Quarterly report' });
    expect(link.textContent).toBe('Quarterly report');
    expect(screen.getByRole('listitem').textContent).toContain('Here it is: Quarterly report');
    expect(screen.queryByText(/trk-file/)).toBeNull();
    await userEvent.click(link);
    await waitFor(() => {
      expect(navigations).toEqual([{ href: '/api/files/download?ticket=t7', download: '' }]);
    });
  });

  it('leaves any other markdown link as plain text', () => {
    render(
      <NotesFeed
        notes={[{ ...note, body: '[click](https://evil.example) [x](javascript:alert(1))' }]}
        onAdd={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    expect(
      screen.getByText('[click](https://evil.example) [x](javascript:alert(1))'),
    ).toBeDefined();
    expect(screen.queryByRole('link')).toBeNull();
  });
});
