import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CardFileEntry } from '@tracker/core/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AllFilesToggle, FilesPane } from '../src/components/FilesPane.tsx';
import { NotesFeed } from '../src/components/NotesFeed.tsx';
import { OpensFilesContext } from '../src/workbench/device-access.ts';
import { emulateScreenWidth } from './screen-width.ts';

vi.mock('../src/api/token.ts', () => ({
  currentToken: () => 'secret',
  rejectToken: vi.fn(),
}));

const convertToHtml = vi.fn();
vi.mock('mammoth', () => ({
  default: {
    convertToHtml,
    images: { imgElement: (convert: unknown) => ({ convert }) },
  },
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
    path: '/work/site/report.pdf',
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

function answerWith(
  files: readonly CardFileEntry[],
  contents: Readonly<Record<number, () => Response>> = {},
) {
  fetchMock.mockImplementation((url: string) => {
    const contentOf = /^\/api\/files\/(\d+)\/download$/.exec(url);
    const content = contentOf === null ? undefined : contents[Number(contentOf[1])];
    if (content !== undefined) return Promise.resolve(content());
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
  localStorage.setItem('tracker.allSessionFiles', 'on');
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

  it('downloads a file from its download button through a one-time download link', async () => {
    answerWith([entry({ id: 7, name: 'отчёт.txt' })]);
    render(<FilesPane cardId={cardId} labelsSessions={false} />);
    const download = await screen.findByRole('button', { name: 'Download отчёт.txt' });
    expect(download.getAttribute('title')).toBe('Download отчёт.txt');
    await userEvent.click(download);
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

  it('says the download failed when the board refuses it', async () => {
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(
        url.endsWith('/files')
          ? new Response(JSON.stringify([entry({ id: 7, name: 'a.txt' })]), { status: 200 })
          : new Response('null', { status: 500 }),
      ),
    );
    render(<FilesPane cardId={cardId} labelsSessions={false} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Download a.txt' }));
    expect(await screen.findByText('The download failed')).toBeDefined();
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

    const row = container.querySelector('.session-file-open') as HTMLElement;
    row.focus();
    await userEvent.keyboard('{Control>}f{/Control}');
    expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: 'Search files' }));
  });

  it('focuses the search on Cmd+F inside the pane', async () => {
    const { container } = await openPane();
    (container.querySelector('.session-file-open') as HTMLElement).focus();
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
    body: 'Here it is: [Quarterly report](tabline-file:7)',
    createdAt: '2026-11-27T10:00:00.000Z',
    attachments: [],
  };

  it('shows the title as a link that downloads the file', async () => {
    answerWith([]);
    render(<NotesFeed notes={[note]} onAdd={vi.fn()} onDelete={vi.fn()} />);
    const link = screen.getByRole('button', { name: 'Download Quarterly report' });
    expect(link.textContent).toBe('Quarterly report');
    expect(screen.getByRole('listitem').textContent).toContain('Here it is: Quarterly report');
    expect(screen.queryByText(/tabline-file/)).toBeNull();
    await userEvent.click(link);
    await waitFor(() => {
      expect(navigations).toEqual([{ href: '/api/files/download?ticket=t7', download: '' }]);
    });
  });

  it('shows any other markdown link as written, with only its web address clickable', () => {
    render(
      <NotesFeed
        notes={[{ ...note, body: '[click](https://evil.example) [x](javascript:alert(1))' }]}
        onAdd={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    const links = screen.getAllByRole('link');
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['https://evil.example', 'https://evil.example'],
    ]);
    expect(screen.getByText(/\[x\]\(javascript:alert\(1\)\)/)).toBeDefined();
  });
});

describe('previewing a file', () => {
  const createObjectURL = vi.fn<(blob: Blob) => string>(() => 'blob:preview-1');
  const revokeObjectURL = vi.fn();

  beforeEach(() => {
    createObjectURL.mockClear();
    revokeObjectURL.mockClear();
    convertToHtml.mockReset();
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = revokeObjectURL;
  });

  const textOf = (body: string) => () => new Response(body, { status: 200 });

  async function openPreview(file: CardFileEntry, contents: Record<number, () => Response> = {}) {
    answerWith([file], contents);
    render(<FilesPane cardId={cardId} labelsSessions={false} />);
    await userEvent.click(await screen.findByRole('button', { name: `Preview ${file.name}` }));
    return screen.getByRole('dialog', { name: file.name });
  }

  it('opens the preview on click instead of downloading', async () => {
    const dialog = await openPreview(entry({ id: 3, name: 'notes.txt', size: 5 }), {
      3: textOf('hello'),
    });
    expect(within(dialog).getByText('notes.txt')).toBeDefined();
    expect(within(dialog).getByText('5 B')).toBeDefined();
    expect(navigations).toEqual([]);
    expect(fetchMock.mock.calls.map(([url]) => String(url))).not.toContain('/api/files/3/ticket');
  });

  it('shows text with its whitespace kept, fetched with the board token in a header', async () => {
    const dialog = await openPreview(entry({ id: 3, name: 'main.ts', size: 20 }), {
      3: textOf('const a = 1;\n  return a;'),
    });
    const text = await within(dialog).findByText(/const a = 1;/);
    expect(text.tagName).toBe('PRE');
    expect(text.textContent).toBe('const a = 1;\n  return a;');
    const contentCall = fetchMock.mock.calls.find(([url]) => url === '/api/files/3/download');
    expect(contentCall?.[1]).toMatchObject({ headers: { authorization: 'Bearer secret' } });
  });

  it('shows an image through a blob URL and revokes it on close', async () => {
    const dialog = await openPreview(entry({ id: 4, name: 'chart.svg', size: 300 }), {
      4: textOf('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
    });
    const image = await within(dialog).findByRole('img', { name: 'chart.svg' });
    expect(image.getAttribute('src')).toBe('blob:preview-1');
    expect(createObjectURL.mock.calls[0]?.[0].type).toBe('image/svg+xml');
    expect(dialog.querySelector('svg circle, object, iframe')).toBeNull();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:preview-1');
  });

  it('shows a PDF in a frame from a blob URL', async () => {
    const dialog = await openPreview(entry({ id: 6, name: 'q3.pdf', size: 300 }), {
      6: textOf('%PDF-1.4'),
    });
    await waitFor(() => {
      expect(dialog.querySelector('iframe')?.getAttribute('src')).toBe('blob:preview-1');
    });
    expect(createObjectURL.mock.calls[0]?.[0].type).toBe('application/pdf');
  });

  it('offers only a download for a file it cannot show', async () => {
    const dialog = await openPreview(entry({ id: 8, name: 'archive.zip', size: 300 }));
    expect(within(dialog).getByText('No preview for this file')).toBeDefined();
    expect(fetchMock.mock.calls.map(([url]) => String(url))).not.toContain('/api/files/8/download');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Download' }));
    await waitFor(() => {
      expect(navigations).toEqual([{ href: '/api/files/download?ticket=t8', download: '' }]);
    });
  });

  it('does not read a text file over 2 MB', async () => {
    const dialog = await openPreview(entry({ id: 9, name: 'big.log', size: 3 * 1024 * 1024 }));
    expect(within(dialog).getByText('No preview for this file')).toBeDefined();
    expect(fetchMock.mock.calls.map(([url]) => String(url))).not.toContain('/api/files/9/download');
  });

  it('says it could not open the file and keeps the download', async () => {
    const dialog = await openPreview(entry({ id: 3, name: 'notes.txt', size: 5 }), {
      3: () => new Response('null', { status: 500 }),
    });
    expect(await within(dialog).findByText('Could not open the file')).toBeDefined();
    expect(within(dialog).getByRole('button', { name: 'Download' })).toBeDefined();
  });

  it('converts a Word document and shows only its safe markup', async () => {
    convertToHtml.mockResolvedValue({
      value: '<h1>Plan</h1><p onclick="steal()">Body<script>steal()</script></p>',
      messages: [],
    });
    const dialog = await openPreview(entry({ id: 5, name: 'plan.docx', size: 1000 }), {
      5: textOf('PK'),
    });
    expect(await within(dialog).findByRole('heading', { name: 'Plan' })).toBeDefined();
    expect(convertToHtml).toHaveBeenCalledWith(
      expect.objectContaining({ arrayBuffer: expect.any(ArrayBuffer) as unknown }),
      expect.anything(),
    );
    const body = within(dialog).getByText('Body');
    expect(body.getAttribute('onclick')).toBeNull();
    expect(dialog.querySelector('script')).toBeNull();
  });

  it('closes on Escape and gives focus back to the row', async () => {
    const dialog = await openPreview(entry({ id: 3, name: 'notes.txt', size: 5 }), {
      3: textOf('hello'),
    });
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Preview notes.txt' }));
  });

  function grantClipboard() {
    const clipboard = {
      writeText: vi.fn<(text: string) => Promise<void>>(() => Promise.resolve()),
      write: vi.fn<(items: readonly unknown[]) => Promise<void>>(() => Promise.resolve()),
    };
    Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true });
    return clipboard;
  }

  it('copies the text of a rendered file as it is in the file', async () => {
    const dialog = await openPreview(entry({ id: 3, name: 'README.md', size: 20 }), {
      3: () => new Response('# Title'),
    });
    const clipboard = grantClipboard();
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Copy' }));
    expect(clipboard.writeText).toHaveBeenCalledWith('# Title');
    expect(await within(dialog).findByText('Copied')).toBeDefined();
  });

  it('says so when copying fails', async () => {
    const dialog = await openPreview(entry({ id: 3, name: 'notes.txt', size: 5 }), {
      3: () => new Response('hello'),
    });
    grantClipboard().writeText.mockRejectedValue(new Error('denied'));
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Copy' }));
    expect(await within(dialog).findByText('Could not copy')).toBeDefined();
  });

  it('copies an image as an image', async () => {
    vi.stubGlobal(
      'ClipboardItem',
      class {
        readonly types: readonly string[];
        constructor(data: Record<string, unknown>) {
          this.types = Object.keys(data);
          for (const part of Object.values(data)) Promise.resolve(part).catch(() => undefined);
        }
      },
    );
    const dialog = await openPreview(entry({ id: 4, name: 'chart.png', size: 300 }), {
      4: () => new Response('png'),
    });
    const clipboard = grantClipboard();
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Copy' }));
    expect(clipboard.write.mock.calls[0]?.[0]).toMatchObject([{ types: ['image/png'] }]);
    vi.unstubAllGlobals();
  });

  it('offers no Copy for a file it cannot show', async () => {
    const dialog = await openPreview(entry({ id: 8, name: 'archive.zip', size: 300 }));
    expect(within(dialog).queryByRole('button', { name: 'Copy' })).toBeNull();
  });

  it('renders Markdown, and shows its text with Source', async () => {
    const dialog = await openPreview(entry({ id: 3, name: 'README.md', size: 20 }), {
      3: () => new Response('# Plan'),
    });
    expect(await within(dialog).findByRole('heading', { name: 'Plan' })).toBeDefined();
    const source = within(dialog).getByRole('button', { name: 'Source' });
    await userEvent.click(source);
    expect(source.getAttribute('aria-pressed')).toBe('true');
    expect(within(dialog).getByText('# Plan')).toBeDefined();
  });

  it('shows a web page in a frame that runs no scripts, and says so when it has some', async () => {
    const html = '<h1>Report</h1><script>go()</script>';
    const dialog = await openPreview(entry({ id: 3, name: 'report.html', size: 40 }), {
      3: () => new Response(html),
    });
    expect(await within(dialog).findByText(/^Scripts are off in this preview/)).toBeDefined();
    const frame = dialog.querySelector('iframe');
    expect(frame?.getAttribute('sandbox')).toBe('');
    expect(frame?.getAttribute('srcdoc')).toBe(html);
  });

  it('shows a CSV file as a table', async () => {
    const dialog = await openPreview(entry({ id: 3, name: 'a.csv', size: 9 }), {
      3: () => new Response('name,age\nAda,36'),
    });
    expect(await within(dialog).findByRole('columnheader', { name: 'age' })).toBeDefined();
    expect(within(dialog).getByRole('cell', { name: '36' })).toBeDefined();
    expect(within(dialog).queryByRole('button', { name: 'Source' })).not.toBeNull();
  });

  it('opens the preview from the keyboard', async () => {
    answerWith([entry({ id: 3, name: 'notes.txt', size: 5 })], { 3: textOf('hello') });
    render(<FilesPane cardId={cardId} labelsSessions={false} />);
    (await screen.findByRole('button', { name: 'Preview notes.txt' })).focus();
    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('dialog', { name: 'notes.txt' })).toBeDefined();
  });

  it('opens as a bottom sheet on a phone', async () => {
    emulateScreenWidth(390);
    try {
      const dialog = await openPreview(entry({ id: 3, name: 'notes.txt', size: 5 }), {
        3: textOf('hello'),
      });
      expect(dialog.classList.contains('file-preview-sheet')).toBe(true);
      expect(dialog.querySelector('.file-preview-handle')).not.toBeNull();
    } finally {
      emulateScreenWidth(1200);
    }
  });
});

describe('choosing between shared files and every session file', () => {
  const shared = entry({ id: 1, name: 'shared.pdf', offered: true, title: 'Shared one' });
  const scratch = entry({ id: 2, name: 'scratch.log' });
  const names = () =>
    screen
      .queryAllByRole('listitem')
      .map((row) => row.querySelector('.session-file-name')?.textContent);

  beforeEach(() => {
    localStorage.clear();
  });

  function renderPane() {
    return render(
      <>
        <AllFilesToggle />
        <FilesPane cardId={cardId} labelsSessions={false} />
      </>,
    );
  }

  const toggle = () => screen.getByRole('button', { name: 'Show all session files' });

  it('hides files that were not shared until the toggle shows every file', async () => {
    answerWith([shared, scratch]);
    renderPane();
    await screen.findAllByRole('listitem');
    expect(names()).toEqual(['shared.pdf']);
    await userEvent.click(toggle());
    expect(names()).toEqual(['shared.pdf', 'scratch.log']);
  });

  it('keeps the choice in one stored setting', async () => {
    answerWith([shared, scratch]);
    const view = renderPane();
    await screen.findAllByRole('listitem');
    await userEvent.click(toggle());
    expect(localStorage.getItem('tracker.allSessionFiles')).toBe('on');
    view.unmount();
    renderPane();
    await screen.findAllByRole('listitem');
    expect(names()).toEqual(['shared.pdf', 'scratch.log']);
    await userEvent.click(toggle());
    expect(localStorage.getItem('tracker.allSessionFiles')).toBe('off');
  });

  it('says in aria-pressed and the title which set is shown', async () => {
    answerWith([shared, scratch]);
    renderPane();
    await screen.findAllByRole('listitem');
    expect(toggle().getAttribute('aria-pressed')).toBe('false');
    expect(toggle().title).toBe(
      'Showing files shared with you; show every file the session changed',
    );
    await userEvent.click(toggle());
    expect(toggle().getAttribute('aria-pressed')).toBe('true');
    expect(toggle().title).toBe(
      'Showing every file the session changed; show only files shared with you',
    );
  });

  it('offers to show all files when none is shared yet', async () => {
    answerWith([scratch, entry({ id: 3, name: 'other.log' })]);
    renderPane();
    expect(await screen.findByText('Nothing shared yet.')).toBeDefined();
    expect(screen.queryByRole('searchbox')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Show all 2 files' }));
    expect(names()).toEqual(['scratch.log', 'other.log']);
    expect(toggle().getAttribute('aria-pressed')).toBe('true');
  });

  it('keeps the plain empty text when the session has no files at all', async () => {
    answerWith([]);
    renderPane();
    expect(await screen.findByText('Files the session writes appear here.')).toBeDefined();
    expect(screen.queryByText('Nothing shared yet.')).toBeNull();
  });

  it('searches only inside the shown set', async () => {
    answerWith([shared, entry({ id: 4, name: 'shared-notes.txt' })]);
    renderPane();
    await screen.findAllByRole('listitem');
    const field = screen.getByRole('searchbox', { name: 'Search files' });
    await userEvent.type(field, 'notes');
    expect(screen.getByText('No files match')).toBeDefined();
    await userEvent.click(toggle());
    expect(names()).toEqual(['shared-notes.txt']);
  });
});

describe('opening a file in its own program', () => {
  const report = entry({ id: 7, name: 'report.html', size: 40 });

  function renderAtBoardMachine() {
    render(
      <OpensFilesContext value={true}>
        <FilesPane cardId={cardId} labelsSessions={false} />
      </OpensFilesContext>,
    );
  }

  const openCalls = () =>
    fetchMock.mock.calls.filter(([url]) => url === '/api/files/7/open').length;

  it('opens from the row and from the preview without downloading', async () => {
    answerWith([report], { 7: () => new Response('<script>go()</script>') });
    renderAtBoardMachine();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Open report.html on this computer' }),
    );
    expect(openCalls()).toBe(1);
    await userEvent.click(screen.getByRole('button', { name: 'Preview report.html' }));
    const dialog = screen.getByRole('dialog', { name: 'report.html' });
    expect(await within(dialog).findByText(/Open the file to see the whole page/)).toBeDefined();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Open' }));
    expect(openCalls()).toBe(2);
    expect(navigations).toEqual([]);
  });

  it('shows why the file did not open', async () => {
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(
        url.endsWith('/files')
          ? new Response(JSON.stringify([report]), { status: 200 })
          : new Response(JSON.stringify({ error: 'No program opened it' }), { status: 409 }),
      ),
    );
    renderAtBoardMachine();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Open report.html on this computer' }),
    );
    expect(await screen.findByText('No program opened it')).toBeDefined();
  });

  it('offers only the download away from the board machine', async () => {
    answerWith([report]);
    render(<FilesPane cardId={cardId} labelsSessions={false} />);
    expect(await screen.findByRole('button', { name: 'Download report.html' })).toBeDefined();
    expect(screen.queryByRole('button', { name: /on this computer/ })).toBeNull();
  });
});
