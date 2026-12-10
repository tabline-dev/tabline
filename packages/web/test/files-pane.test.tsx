import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SessionFileEntry } from '@tracker/core/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FilesPane } from '../src/components/FilesPane.tsx';
import { NotesFeed } from '../src/components/NotesFeed.tsx';

vi.mock('../src/api/token.ts', () => ({
  currentToken: () => 'secret',
  rejectToken: vi.fn(),
}));

const sessionId = '11111111-1111-4111-8111-111111111111';

function entry(overrides: Partial<SessionFileEntry>): SessionFileEntry {
  return {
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
const downloadedNames: string[] = [];

function answerWith(files: readonly SessionFileEntry[]) {
  fetchMock.mockImplementation((url: string) => {
    if (url.endsWith('/files')) {
      return Promise.resolve(new Response(JSON.stringify(files), { status: 200 }));
    }
    return Promise.resolve(
      new Response('content', {
        status: 200,
        headers: {
          'content-disposition': `attachment; filename="_____.txt"; filename*=UTF-8''${encodeURIComponent('отчёт.txt')}`,
        },
      }),
    );
  });
}

beforeEach(() => {
  fetchMock.mockReset();
  downloadedNames.length = 0;
  vi.stubGlobal('fetch', fetchMock);
  URL.createObjectURL = vi.fn(() => 'blob:file');
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    downloadedNames.push(this.download);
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
    render(<FilesPane sessionId={sessionId} />);
    const rows = await screen.findAllByRole('listitem');
    expect(rows.map((row) => row.textContent)).toEqual([
      'q3.pdf2 KB5 min agoShared as Quarterly report',
      'plan.mddocs300 B5 min ago',
    ]);
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/sessions/${sessionId}/files`,
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('downloads a file on click under the name the board gives it', async () => {
    answerWith([entry({ id: 7, name: 'отчёт.txt' })]);
    render(<FilesPane sessionId={sessionId} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Download отчёт.txt' }));
    await waitFor(() => {
      expect(downloadedNames).toEqual(['отчёт.txt']);
    });
    expect(fetchMock).toHaveBeenCalledWith('/api/files/7/download', {
      headers: { authorization: 'Bearer secret' },
      cache: 'no-store',
    });
  });

  it('marks a deleted file as gone and does not offer to download it', async () => {
    answerWith([entry({ name: 'old.log', exists: false, size: null })]);
    render(<FilesPane sessionId={sessionId} />);
    const row = await screen.findByRole('listitem');
    expect(within(row).getByText('Deleted')).toBeDefined();
    expect(within(row).queryByRole('button')).toBeNull();
  });

  it('says where files come from while there are none, and without a session', async () => {
    answerWith([]);
    const { unmount } = render(<FilesPane sessionId={sessionId} />);
    expect(await screen.findByText('Files the session writes appear here.')).toBeDefined();
    unmount();
    render(<FilesPane sessionId={null} />);
    expect(screen.getByText('Files the session writes appear here.')).toBeDefined();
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
      expect(downloadedNames).toEqual(['отчёт.txt']);
    });
    expect(fetchMock).toHaveBeenCalledWith('/api/files/7/download', expect.anything());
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
