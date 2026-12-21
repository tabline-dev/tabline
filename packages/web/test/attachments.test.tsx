import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  type Attachment,
  attachmentSizeLimit,
  type Note,
  type PlanItem,
} from '@tracker/core/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UploadFile } from '../src/attachment-uploads.ts';
import { NotesFeed } from '../src/components/NotesFeed.tsx';
import { PlanChecklist } from '../src/components/PlanChecklist.tsx';
import { emulateScreenWidth } from './screen-width.ts';
import { noSubstepActions } from './substep-actions.ts';

vi.mock('../src/api/token.ts', () => ({
  currentToken: () => 'secret',
  rejectToken: vi.fn(),
}));

interface StartedUpload {
  readonly file: File;
  readonly progress: (fraction: number) => void;
  readonly finish: (attachment: Attachment) => void;
  readonly fail: (error: Error) => void;
  aborted: boolean;
}

function fakeUploads() {
  const started: StartedUpload[] = [];
  const upload: UploadFile = (file, onProgress) => {
    let finish: (attachment: Attachment) => void = () => undefined;
    let fail: (error: Error) => void = () => undefined;
    const done = new Promise<Attachment>((resolve, reject) => {
      finish = resolve;
      fail = reject;
    });
    const entry: StartedUpload = { file, progress: onProgress, finish, fail, aborted: false };
    started.push(entry);
    return {
      done,
      abort: () => {
        entry.aborted = true;
        fail(new Error('cancelled'));
      },
    };
  };
  return { started, upload: vi.fn(upload) };
}

function attachment(id: number, name: string, mime: string, size: number): Attachment {
  return {
    id,
    cardId: 1,
    noteId: null,
    planItemId: null,
    substepId: null,
    name,
    mime,
    size,
    storedName: `1/ab12-${name}`,
    path: `/home/u/.tabline/attachments/1/ab12-${name}`,
    createdAt: '2026-12-05T10:00:00.000Z',
    createdBy: 'user',
  };
}

function fileNamed(name: string, type: string, size = 2048): File {
  return new File([new Uint8Array(size)], name, { type });
}

function chooseFiles(files: readonly File[]): void {
  fireEvent.change(screen.getByLabelText('Choose files'), { target: { files } });
}

function note(attachments: readonly Attachment[]): Note {
  return {
    id: 3,
    cardId: 1,
    author: 'user',
    body: 'See the files',
    createdAt: '2026-12-05T10:00:00.000Z',
    attachments,
  };
}

function step(attachments: readonly Attachment[]): PlanItem {
  return {
    id: 30,
    cardId: 1,
    listId: 1,
    position: 1,
    text: 'Match the mockup',
    done: false,
    doneAt: null,
    doneBy: null,
    startedAt: null,
    pausedAt: null,
    sentAt: null,
    takenAt: null,
    awaitingSend: false,
    doneUnseen: false,
    substeps: [],
    addedBy: 'user',
    editedAt: null,
    editedBy: null,
    attachments,
  };
}

const checklistHandlers = {
  sendable: false,
  onSend: vi.fn(),
  onAsk: vi.fn(() => Promise.resolve()),
  onAskSteps: vi.fn(() => Promise.resolve()),
  onToggle: vi.fn(),
  onSetStatus: vi.fn(),
  onRename: vi.fn(),
  onMove: vi.fn(),
  onDelete: vi.fn(),
  onToggleSteps: vi.fn(),
  onSetStepStatuses: vi.fn(),
  substepActions: noSubstepActions(),
  onDeleteSteps: vi.fn(),
};

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({
    ok: true,
    status: 200,
    blob: () => Promise.resolve(new Blob(['image'])),
  });
  vi.stubGlobal('fetch', fetchMock);
  URL.createObjectURL = vi.fn(() => 'blob:attachment');
  URL.revokeObjectURL = vi.fn();
  emulateScreenWidth(1200);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('attaching files to a new note', () => {
  it('uploads the chosen files and shows each with its preview or name, and its progress', async () => {
    const { started, upload } = fakeUploads();
    render(<NotesFeed notes={[]} onAdd={vi.fn()} onDelete={vi.fn()} onUpload={upload} />);
    await userEvent.click(screen.getByRole('button', { name: 'Attach files' }));
    chooseFiles([fileNamed('mockup.png', 'image/png'), fileNamed('spec.pdf', 'application/pdf')]);
    expect(started.map((entry) => entry.file.name)).toEqual(['mockup.png', 'spec.pdf']);
    const chips = screen.getByRole('list', { name: 'Files to attach' });
    expect(within(chips).getByRole('img', { name: 'mockup.png' })).toBeDefined();
    expect(within(chips).getByText('spec.pdf')).toBeDefined();
    expect(within(chips).getByText('2 KB')).toBeDefined();
    act(() => {
      started[0]?.progress(0.5);
    });
    expect(
      within(chips)
        .getByRole('progressbar', { name: 'Uploading mockup.png' })
        .getAttribute('aria-valuenow'),
    ).toBe('50');
  });

  it('writes a note that is only a file once its upload has finished', async () => {
    const { started, upload } = fakeUploads();
    const onAdd = vi.fn(() => Promise.resolve());
    render(<NotesFeed notes={[]} onAdd={onAdd} onDelete={vi.fn()} onUpload={upload} />);
    chooseFiles([fileNamed('photo.jpg', 'image/jpeg')]);
    const add = screen.getByRole('button', { name: 'Add note' });
    expect(add.hasAttribute('disabled')).toBe(true);
    expect(add.getAttribute('title')).toBe('Wait for the files to upload');
    await userEvent.type(screen.getByRole('textbox', { name: 'New note' }), '{Enter}');
    expect(onAdd).not.toHaveBeenCalled();
    await act(async () => {
      started[0]?.finish(attachment(7, 'photo.jpg', 'image/jpeg', 2048));
      await Promise.resolve();
    });
    await userEvent.click(screen.getByRole('button', { name: 'Add note' }));
    expect(onAdd).toHaveBeenCalledWith('', [7], expect.any(String));
    await waitFor(() => {
      expect(screen.queryByRole('list', { name: 'Files to attach' })).toBeNull();
    });
  });

  it('cancels an upload when its file is removed', async () => {
    const { started, upload } = fakeUploads();
    render(<NotesFeed notes={[]} onAdd={vi.fn()} onDelete={vi.fn()} onUpload={upload} />);
    chooseFiles([fileNamed('big.mov', 'video/quicktime')]);
    await userEvent.click(screen.getByRole('button', { name: 'Remove big.mov' }));
    expect(started[0]?.aborted).toBe(true);
    expect(screen.queryByText('big.mov')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add note' })).toBeNull();
  });

  it('says why an upload failed and keeps the note from being written', async () => {
    const { started, upload } = fakeUploads();
    render(<NotesFeed notes={[]} onAdd={vi.fn()} onDelete={vi.fn()} onUpload={upload} />);
    chooseFiles([fileNamed('a.png', 'image/png')]);
    await act(async () => {
      started[0]?.fail(new Error('A file can be at most 25 MB'));
      await Promise.resolve();
    });
    expect(screen.getByText('A file can be at most 25 MB')).toBeDefined();
    const add = screen.getByRole('button', { name: 'Add note' });
    expect(add.hasAttribute('disabled')).toBe(true);
    expect(add.getAttribute('title')).toBe('Remove the files that failed');
  });

  it('does not upload a file over 25 MB', () => {
    const { started, upload } = fakeUploads();
    render(<NotesFeed notes={[]} onAdd={vi.fn()} onDelete={vi.fn()} onUpload={upload} />);
    const huge = fileNamed('huge.zip', 'application/zip', 1);
    Object.defineProperty(huge, 'size', { value: attachmentSizeLimit + 1 });
    chooseFiles([huge]);
    expect(started).toEqual([]);
    expect(screen.getByText('Larger than 25 MB')).toBeDefined();
  });

  it('takes at most ten files', () => {
    const { started, upload } = fakeUploads();
    render(<NotesFeed notes={[]} onAdd={vi.fn()} onDelete={vi.fn()} onUpload={upload} />);
    chooseFiles(
      Array.from({ length: 12 }, (_, index) => fileNamed(`${String(index)}.png`, 'image/png')),
    );
    expect(started).toHaveLength(10);
    expect(screen.getByText('A note or step holds at most 10 files')).toBeDefined();
  });

  it('attaches an image pasted into the note field', () => {
    const { started, upload } = fakeUploads();
    render(<NotesFeed notes={[]} onAdd={vi.fn()} onDelete={vi.fn()} onUpload={upload} />);
    fireEvent.paste(screen.getByRole('textbox', { name: 'New note' }), {
      clipboardData: { files: [fileNamed('image.png', 'image/png')], types: ['Files'] },
    });
    expect(started.map((entry) => entry.file.name)).toEqual(['image.png']);
  });

  it('offers to take a photo or choose a file on a phone', async () => {
    emulateScreenWidth(400);
    const { started, upload } = fakeUploads();
    render(<NotesFeed notes={[]} onAdd={vi.fn()} onDelete={vi.fn()} onUpload={upload} />);
    expect(screen.queryByRole('menuitem', { name: 'Take photo' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Attach' }));
    expect(screen.getByRole('menuitem', { name: 'Take photo' })).toBeDefined();
    expect(screen.getByRole('menuitem', { name: 'Choose file' })).toBeDefined();
    const camera = screen.getByLabelText('Take a photo');
    expect(camera.getAttribute('accept')).toBe('image/*');
    expect(camera.getAttribute('capture')).toBe('environment');
    expect(screen.getByLabelText('Choose files').hasAttribute('capture')).toBe(false);
    fireEvent.change(camera, { target: { files: [fileNamed('photo.jpg', 'image/jpeg')] } });
    expect(started.map((entry) => entry.file.name)).toEqual(['photo.jpg']);
    expect(screen.queryByRole('menuitem', { name: 'Take photo' })).toBeNull();
  });
});

describe('upload tiles above the field', () => {
  let previews: string[] = [];
  const createPreview = vi.fn<(source: Blob | MediaSource) => string>(() => {
    const url = `blob:preview-${String(previews.length + 1)}`;
    previews.push(url);
    return url;
  });
  const revokePreview = vi.fn<(url: string) => void>();

  beforeEach(() => {
    previews = [];
    createPreview.mockClear();
    revokePreview.mockClear();
    URL.createObjectURL = createPreview;
    URL.revokeObjectURL = revokePreview;
  });

  function tiles(): HTMLElement {
    return screen.getByRole('list', { name: 'Files to attach' });
  }

  function tileOf(name: string): HTMLElement {
    const tile = within(tiles())
      .getAllByRole('listitem')
      .find((item) => item.getAttribute('data-name') === name);
    if (tile === undefined) throw new Error(`no tile for ${name}`);
    return tile;
  }

  it('puts the tiles above the field', () => {
    const { upload } = fakeUploads();
    render(<NotesFeed notes={[]} onAdd={vi.fn()} onDelete={vi.fn()} onUpload={upload} />);
    chooseFiles([fileNamed('photo.jpg', 'image/jpeg')]);
    const field = screen.getByRole('textbox', { name: 'New note' });
    expect(tiles().compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows a chosen image at once from its local preview, dimmed under a progress ring', () => {
    const { started, upload } = fakeUploads();
    render(<NotesFeed notes={[]} onAdd={vi.fn()} onDelete={vi.fn()} onUpload={upload} />);
    const chosen = fileNamed('photo.jpg', 'image/jpeg');
    chooseFiles([chosen]);
    expect(createPreview).toHaveBeenCalledWith(chosen);
    const tile = tileOf('photo.jpg');
    expect(tile.classList.contains('upload-tile-uploading')).toBe(true);
    expect(within(tile).getByRole('img', { name: 'photo.jpg' }).getAttribute('src')).toBe(
      'blob:preview-1',
    );
    act(() => {
      started[0]?.progress(0.25);
    });
    const ring = within(tile).getByRole('progressbar', { name: 'Uploading photo.jpg' });
    expect(ring.getAttribute('aria-valuenow')).toBe('25');
  });

  it('turns the tile into the thumbnail once the image is uploaded', async () => {
    const { started, upload } = fakeUploads();
    render(<NotesFeed notes={[]} onAdd={vi.fn()} onDelete={vi.fn()} onUpload={upload} />);
    chooseFiles([fileNamed('photo.jpg', 'image/jpeg')]);
    await act(async () => {
      started[0]?.finish(attachment(7, 'photo.jpg', 'image/jpeg', 2048));
      await Promise.resolve();
    });
    const tile = tileOf('photo.jpg');
    expect(tile.classList.contains('upload-tile-uploading')).toBe(false);
    expect(within(tile).queryByRole('progressbar')).toBeNull();
    expect(within(tile).getByRole('img', { name: 'photo.jpg' })).toBeDefined();
  });

  it('shows another file as a tile with an icon, its name and its size, without a preview', () => {
    const { upload } = fakeUploads();
    render(<NotesFeed notes={[]} onAdd={vi.fn()} onDelete={vi.fn()} onUpload={upload} />);
    chooseFiles([fileNamed('spec.pdf', 'application/pdf')]);
    const tile = tileOf('spec.pdf');
    expect(createPreview).not.toHaveBeenCalled();
    expect(tile.classList.contains('upload-tile-file')).toBe(true);
    expect(within(tile).getByText('spec.pdf')).toBeDefined();
    expect(within(tile).getByText('2 KB')).toBeDefined();
  });

  it('shows an image the browser cannot preview as a file tile', () => {
    const { upload } = fakeUploads();
    render(<NotesFeed notes={[]} onAdd={vi.fn()} onDelete={vi.fn()} onUpload={upload} />);
    chooseFiles([fileNamed('photo.heic', 'image/heic')]);
    fireEvent.error(within(tileOf('photo.heic')).getByRole('img', { name: 'photo.heic' }));
    expect(tileOf('photo.heic').classList.contains('upload-tile-file')).toBe(true);
    expect(within(tileOf('photo.heic')).getByText('photo.heic')).toBeDefined();
  });

  it('cancels the upload and lets go of the preview when the tile is removed', async () => {
    const { started, upload } = fakeUploads();
    render(<NotesFeed notes={[]} onAdd={vi.fn()} onDelete={vi.fn()} onUpload={upload} />);
    chooseFiles([fileNamed('photo.jpg', 'image/jpeg')]);
    await userEvent.click(
      within(tileOf('photo.jpg')).getByRole('button', { name: 'Remove photo.jpg' }),
    );
    expect(started[0]?.aborted).toBe(true);
    expect(revokePreview).toHaveBeenCalledWith('blob:preview-1');
    expect(screen.queryByRole('list', { name: 'Files to attach' })).toBeNull();
  });

  it('lets go of the previews once the note is saved, and not while it is being sent', async () => {
    const { started, upload } = fakeUploads();
    let answer: () => void = () => undefined;
    const onAdd = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          answer = resolve;
        }),
    );
    render(<NotesFeed notes={[]} onAdd={onAdd} onDelete={vi.fn()} onUpload={upload} />);
    chooseFiles([fileNamed('photo.jpg', 'image/jpeg')]);
    await act(async () => {
      started[0]?.finish(attachment(7, 'photo.jpg', 'image/jpeg', 2048));
      await Promise.resolve();
    });
    await userEvent.click(screen.getByRole('button', { name: 'Add note' }));
    expect(revokePreview).not.toHaveBeenCalled();
    await act(async () => {
      answer();
      await Promise.resolve();
    });
    expect(revokePreview).toHaveBeenCalledWith('blob:preview-1');
  });

  it('brings the tiles back with their previews when saving the note fails', async () => {
    const { started, upload } = fakeUploads();
    const onAdd = vi.fn(() => Promise.reject(new Error('offline')));
    render(<NotesFeed notes={[]} onAdd={onAdd} onDelete={vi.fn()} onUpload={upload} />);
    chooseFiles([fileNamed('photo.jpg', 'image/jpeg')]);
    await act(async () => {
      started[0]?.finish(attachment(7, 'photo.jpg', 'image/jpeg', 2048));
      await Promise.resolve();
    });
    await userEvent.click(screen.getByRole('button', { name: 'Add note' }));
    await waitFor(() => {
      expect(within(tileOf('photo.jpg')).getByRole('img').getAttribute('src')).toBe(
        'blob:preview-1',
      );
    });
    expect(revokePreview).not.toHaveBeenCalled();
  });

  it('lets go of every preview when the field goes away', () => {
    const { upload } = fakeUploads();
    const { unmount } = render(
      <NotesFeed notes={[]} onAdd={vi.fn()} onDelete={vi.fn()} onUpload={upload} />,
    );
    chooseFiles([fileNamed('a.png', 'image/png'), fileNamed('b.png', 'image/png')]);
    unmount();
    expect(revokePreview).toHaveBeenCalledWith('blob:preview-1');
    expect(revokePreview).toHaveBeenCalledWith('blob:preview-2');
  });

  it('marks a failed upload on its tile and uploads the same file again on retry', async () => {
    const { started, upload } = fakeUploads();
    const onAdd = vi.fn(() => Promise.resolve());
    render(<NotesFeed notes={[]} onAdd={onAdd} onDelete={vi.fn()} onUpload={upload} />);
    const chosen = fileNamed('photo.jpg', 'image/jpeg');
    chooseFiles([chosen]);
    await act(async () => {
      started[0]?.fail(new Error('The upload failed; check the connection'));
      await Promise.resolve();
    });
    expect(tileOf('photo.jpg').classList.contains('upload-tile-failed')).toBe(true);
    expect(screen.getByText('The upload failed; check the connection')).toBeDefined();
    await userEvent.click(screen.getByRole('button', { name: 'Retry photo.jpg' }));
    expect(started[1]?.file).toBe(chosen);
    expect(tileOf('photo.jpg').classList.contains('upload-tile-uploading')).toBe(true);
    await act(async () => {
      started[1]?.finish(attachment(9, 'photo.jpg', 'image/jpeg', 2048));
      await Promise.resolve();
    });
    await userEvent.click(screen.getByRole('button', { name: 'Add note' }));
    expect(onAdd).toHaveBeenCalledWith('', [9], expect.any(String));
  });

  it('offers no retry for a file too large to upload', () => {
    const { upload } = fakeUploads();
    render(<NotesFeed notes={[]} onAdd={vi.fn()} onDelete={vi.fn()} onUpload={upload} />);
    const huge = fileNamed('huge.zip', 'application/zip', 1);
    Object.defineProperty(huge, 'size', { value: attachmentSizeLimit + 1 });
    chooseFiles([huge]);
    expect(tileOf('huge.zip').classList.contains('upload-tile-failed')).toBe(true);
    expect(screen.queryByRole('button', { name: 'Retry huge.zip' })).toBeNull();
  });
});

describe('attaching files to a new step', () => {
  it('adds a step from files dropped onto the step field', async () => {
    const { started, upload } = fakeUploads();
    const onAdd = vi.fn(() => Promise.resolve());
    render(<PlanChecklist items={[]} {...checklistHandlers} onAdd={onAdd} onUpload={upload} />);
    fireEvent.drop(screen.getByRole('textbox', { name: 'New step' }), {
      dataTransfer: { files: [fileNamed('mockup.png', 'image/png')], types: ['Files'] },
    });
    await act(async () => {
      started[0]?.finish(attachment(8, 'mockup.png', 'image/png', 2048));
      await Promise.resolve();
    });
    await userEvent.click(screen.getByRole('button', { name: 'Add step' }));
    expect(onAdd).toHaveBeenCalledWith('', [8], expect.any(String));
  });
});

describe('attaching files to a step or sub-step that exists', () => {
  const onRename = vi.fn();
  const onAdd = vi.fn(() => Promise.resolve());

  function renderStepWith(upload: UploadFile) {
    onRename.mockReset();
    const held = step([attachment(1, 'old.png', 'image/png', 2048)]);
    render(
      <PlanChecklist
        items={[held]}
        {...checklistHandlers}
        substepActions={{ ...noSubstepActions(), onAdd }}
        onRename={onRename}
        onAdd={vi.fn(() => Promise.resolve())}
        onUpload={upload}
      />,
    );
  }

  it('keeps the step open for editing until its file is uploaded, then saves both', async () => {
    const { started, upload } = fakeUploads();
    renderStepWith(upload);
    await userEvent.click(screen.getByRole('button', { name: 'Edit step 1' }));
    const field = screen.getByRole('textbox', { name: 'step 1' });
    fireEvent.drop(field, {
      dataTransfer: { files: [fileNamed('mockup.png', 'image/png')], types: ['Files'] },
    });
    await userEvent.click(document.body);
    expect(onRename).not.toHaveBeenCalled();
    expect(screen.getByRole('textbox', { name: 'step 1' })).toBe(field);
    await act(async () => {
      started[0]?.finish(attachment(8, 'mockup.png', 'image/png', 2048));
      await Promise.resolve();
    });
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onRename).toHaveBeenCalledWith(30, 'Match the mockup', [8]);
    expect(screen.queryByRole('textbox', { name: 'step 1' })).toBeNull();
  });

  it('counts the files the step already has towards its ten', async () => {
    const { started, upload } = fakeUploads();
    renderStepWith(upload);
    await userEvent.click(screen.getByRole('button', { name: 'Edit step 1' }));
    fireEvent.drop(screen.getByRole('textbox', { name: 'step 1' }), {
      dataTransfer: {
        files: Array.from({ length: 10 }, (_, index) =>
          fileNamed(`${String(index)}.png`, 'image/png'),
        ),
        types: ['Files'],
      },
    });
    expect(started).toHaveLength(9);
  });

  it('adds a sub-step from a file', async () => {
    const { started, upload } = fakeUploads();
    renderStepWith(upload);
    await userEvent.click(screen.getByRole('button', { name: /^Add a sub-step to/ }));
    fireEvent.drop(screen.getByRole('textbox', { name: /^New sub-step of/ }), {
      dataTransfer: { files: [fileNamed('crash.log', 'text/plain')], types: ['Files'] },
    });
    await act(async () => {
      started[0]?.finish(attachment(9, 'crash.log', 'text/plain', 2048));
      await Promise.resolve();
    });
    await userEvent.click(screen.getByRole('button', { name: 'Add sub-step' }));
    expect(onAdd).toHaveBeenCalledWith(30, '', [9], expect.any(String));
  });
});

describe('showing attachments', () => {
  it('shows an image of a note as a thumbnail, checked with the board before any cached copy, that opens the full image in the board viewer', async () => {
    render(
      <NotesFeed
        notes={[note([attachment(5, 'shot.png', 'image/png', 4096)])]}
        onAdd={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    const image = await screen.findByRole('img', { name: 'shot.png' });
    expect(image.getAttribute('src')).toBe('blob:attachment');
    expect(image.closest('a')).toBeNull();
    expect(fetchMock).toHaveBeenCalledWith('/api/attachments/5', {
      headers: { authorization: 'Bearer secret' },
      cache: 'no-cache',
    });
    await userEvent.click(screen.getByRole('button', { name: 'Open shot.png' }));
    const viewer = screen.getByRole('dialog', { name: 'shot.png' });
    expect(within(viewer).getByRole('img', { name: 'shot.png' }).getAttribute('src')).toBe(
      'blob:attachment',
    );
    expect(within(viewer).getByText('4 KB')).toBeDefined();
    expect(within(viewer).getByRole('button', { name: 'Zoom in' })).toBeDefined();
    await userEvent.click(within(viewer).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog', { name: 'shot.png' })).toBeNull();
  });

  it('downloads the image from the board viewer under its own name', async () => {
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    render(
      <PlanChecklist
        items={[step([attachment(5, 'shot.png', 'image/png', 4096)])]}
        {...checklistHandlers}
        onAdd={vi.fn(() => Promise.resolve())}
      />,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Open shot.png' }));
    const viewer = screen.getByRole('dialog', { name: 'shot.png' });
    await userEvent.click(within(viewer).getByRole('button', { name: 'Download' }));
    await waitFor(() => {
      expect(click).toHaveBeenCalled();
    });
    click.mockRestore();
  });

  it('shows an image the browser cannot decode as a file to download', async () => {
    render(
      <NotesFeed
        notes={[note([attachment(5, 'broken.png', 'image/png', 4096)])]}
        onAdd={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    fireEvent.error(await screen.findByRole('img', { name: 'broken.png' }));
    expect(screen.getByRole('button', { name: 'Download broken.png' })).toBeDefined();
    expect(screen.queryByRole('img', { name: 'broken.png' })).toBeNull();
  });

  it('shows another file of a step by name and size and downloads it on click', async () => {
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    render(
      <PlanChecklist
        items={[step([attachment(6, 'spec.pdf', 'application/pdf', 12 * 1024)])]}
        {...checklistHandlers}
        onAdd={vi.fn(() => Promise.resolve())}
      />,
    );
    const file = screen.getByRole('button', { name: 'Download spec.pdf' });
    expect(file.textContent).toContain('12 KB');
    expect(fetchMock).not.toHaveBeenCalled();
    await userEvent.click(file);
    await waitFor(() => {
      expect(click).toHaveBeenCalled();
    });
    expect(fetchMock).toHaveBeenCalledWith('/api/attachments/6', {
      headers: { authorization: 'Bearer secret' },
      cache: 'no-cache',
    });
    click.mockRestore();
  });
});
