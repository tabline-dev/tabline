import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Attachment } from '@tracker/core/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UploadFile } from '../src/attachment-uploads.ts';
import { NotesFeed } from '../src/components/NotesFeed.tsx';
import { PlanChecklist } from '../src/components/PlanChecklist.tsx';
import { latestRecognition, offerSpeechRecognition } from './fake-recognition.ts';
import { emulateScreenWidth, emulateTouchScreen } from './screen-width.ts';
import { noSubstepActions } from './substep-actions.ts';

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

function heldUpload(): { upload: UploadFile; finish: (attachment: Attachment) => void } {
  let finish: (attachment: Attachment) => void = () => undefined;
  const upload: UploadFile = () => ({
    done: new Promise<Attachment>((resolve) => {
      finish = resolve;
    }),
    abort: () => undefined,
  });
  return {
    upload,
    finish: (attachment) => {
      finish(attachment);
    },
  };
}

function photoAttachment(): Attachment {
  return {
    id: 8,
    cardId: 1,
    noteId: null,
    planItemId: null,
    substepId: null,
    name: 'photo.jpg',
    mime: 'image/jpeg',
    size: 2048,
    storedName: '1/ab12-photo.jpg',
    path: '/home/u/.tracker/attachments/1/ab12-photo.jpg',
    createdAt: '2026-12-05T10:00:00.000Z',
    createdBy: 'user',
  };
}

function renderNotes(onAdd = vi.fn(() => Promise.resolve()), upload?: UploadFile) {
  render(
    <NotesFeed
      notes={[]}
      onAdd={onAdd}
      onDelete={vi.fn()}
      {...(upload === undefined ? {} : { onUpload: upload })}
    />,
  );
  return onAdd;
}

function composeRow(): HTMLElement {
  const field = screen.getByRole('textbox');
  const row = field.closest<HTMLElement>('.compose-row');
  if (row === null) throw new Error('the field is not in a compose row');
  return row;
}

function rowButtonNames(): string[] {
  return within(composeRow())
    .getAllByRole('button')
    .map((button) => button.getAttribute('aria-label') ?? '');
}

describe('the compose row on a phone', () => {
  beforeEach(() => {
    emulateScreenWidth(390);
    emulateTouchScreen(true);
    offerSpeechRecognition();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    emulateTouchScreen(false);
    emulateScreenWidth(1200);
  });

  it('puts the paperclip left of the field and the microphone right of it', () => {
    renderNotes(undefined, heldUpload().upload);
    const row = composeRow();
    const children = Array.from(row.children);
    const field = screen.getByRole('textbox', { name: 'New note' });
    const attach = within(row).getByRole('button', { name: 'Attach' });
    const dictate = within(row).getByRole('button', { name: 'Dictate' });
    expect(children.indexOf(attach.closest('.attach') ?? attach)).toBeLessThan(
      children.indexOf(field),
    );
    expect(children.indexOf(field)).toBeLessThan(children.indexOf(dictate));
    expect(rowButtonNames()).toEqual(['Attach', 'Dictate']);
  });

  it('turns the microphone into the send button once there is text, and back after sending', async () => {
    const onAdd = renderNotes();
    await userEvent.type(screen.getByRole('textbox', { name: 'New note' }), 'Seen on iOS');
    expect(rowButtonNames()).toEqual(['Add note']);
    await userEvent.click(screen.getByRole('button', { name: 'Add note' }));
    expect(onAdd).toHaveBeenCalledWith('Seen on iOS', [], expect.any(String));
    expect(rowButtonNames()).toEqual(['Dictate']);
  });

  it('keeps the stop button in place while words are dictated, then offers send', async () => {
    renderNotes();
    await userEvent.click(screen.getByRole('button', { name: 'Dictate' }));
    act(() => {
      latestRecognition().hear([{ transcript: 'seen on iOS', isFinal: true }]);
    });
    expect(rowButtonNames()).toEqual(['Stop dictation']);
    await userEvent.click(screen.getByRole('button', { name: 'Stop dictation' }));
    expect(latestRecognition().stopped).toBe(true);
    expect(rowButtonNames()).toEqual(['Add note']);
  });

  it('offers send for an attachment alone and shows its chip above the row', async () => {
    const onAdd = vi.fn(() => Promise.resolve());
    const { upload, finish } = heldUpload();
    renderNotes(onAdd, upload);
    fireEvent.change(screen.getByLabelText('Choose files'), {
      target: { files: [new File([new Uint8Array(8)], 'photo.jpg', { type: 'image/jpeg' })] },
    });
    const chips = screen.getByRole('list', { name: 'Files to attach' });
    expect(
      chips.compareDocumentPosition(composeRow()) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    await act(async () => {
      finish(photoAttachment());
      await Promise.resolve();
    });
    expect(rowButtonNames()).toEqual(['Attach', 'Add note']);
    await userEvent.click(screen.getByRole('button', { name: 'Add note' }));
    expect(onAdd).toHaveBeenCalledWith('', [8], expect.any(String));
  });

  it('opens the take photo or choose file sheet from the paperclip', async () => {
    renderNotes(undefined, heldUpload().upload);
    await userEvent.click(screen.getByRole('button', { name: 'Attach' }));
    expect(screen.getByRole('menuitem', { name: 'Take photo' })).toBeDefined();
    expect(screen.getByRole('menuitem', { name: 'Choose file' })).toBeDefined();
  });

  it('starts a new line on Enter in a note, since a phone keyboard has no Shift+Enter', async () => {
    const onAdd = renderNotes();
    const field = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'New note' });
    await userEvent.type(field, 'Seen on iOS{Enter}and Android');
    expect(field.value).toBe('Seen on iOS\nand Android');
    expect(onAdd).not.toHaveBeenCalled();
    expect(field.getAttribute('enterkeyhint')).toBe('enter');
  });

  it('adds a step on Enter, since a step is one line', async () => {
    const onAdd = vi.fn(() => Promise.resolve());
    render(<PlanChecklist items={[]} {...checklistHandlers} onAdd={onAdd} />);
    const field = screen.getByRole('textbox', { name: 'New step' });
    expect(field.getAttribute('enterkeyhint')).toBe('send');
    await userEvent.type(field, 'Ship it{Enter}');
    expect(onAdd).toHaveBeenCalledWith('Ship it', [], expect.any(String));
  });

  it('keeps the keyboard up when send is pressed, so the field never loses focus', async () => {
    renderNotes();
    const field = screen.getByRole('textbox', { name: 'New note' });
    await userEvent.type(field, 'Seen on iOS');
    const send = screen.getByRole('button', { name: 'Add note' });
    expect(fireEvent.pointerDown(send)).toBe(false);
    expect(fireEvent.mouseDown(send)).toBe(false);
    await userEvent.click(send);
    expect(document.activeElement).toBe(field);
  });

  it('keeps the field focused when the microphone is pressed', async () => {
    renderNotes();
    const field = screen.getByRole('textbox', { name: 'New note' });
    await userEvent.click(field);
    await userEvent.click(screen.getByRole('button', { name: 'Dictate' }));
    expect(document.activeElement).toBe(field);
  });

  it('returns focus to the field after adding from the send button by keyboard', async () => {
    const onAdd = renderNotes();
    const field = screen.getByRole('textbox', { name: 'New note' });
    await userEvent.type(field, 'Seen on iOS');
    screen.getByRole('button', { name: 'Add note' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(onAdd).toHaveBeenCalledWith('Seen on iOS', [], expect.any(String));
    expect(document.activeElement).toBe(field);
  });

  it('adds a note on Enter in a narrow window without a touch screen', async () => {
    emulateTouchScreen(false);
    const onAdd = renderNotes();
    const field = screen.getByRole('textbox', { name: 'New note' });
    expect(field.closest('.compose-row')).not.toBeNull();
    await userEvent.type(field, 'Seen{Enter}');
    expect(onAdd).toHaveBeenCalledWith('Seen', [], expect.any(String));
  });

  it('shows a disabled send button where the browser cannot dictate', async () => {
    vi.stubGlobal('webkitSpeechRecognition', undefined);
    render(<PlanChecklist items={[]} {...checklistHandlers} onAdd={vi.fn()} />);
    const send = screen.getByRole<HTMLButtonElement>('button', { name: 'Add step' });
    expect(send.disabled).toBe(true);
    await userEvent.type(screen.getByRole('textbox', { name: 'New step' }), 'Ship');
    expect(send.disabled).toBe(false);
  });
});

describe('the compose field on a wide screen', () => {
  beforeEach(() => {
    emulateScreenWidth(1200);
  });

  it('shows Add note as an icon button inside the field only while there is text, and adds on Enter', async () => {
    const onAdd = renderNotes();
    const field = screen.getByRole('textbox', { name: 'New note' });
    expect(field.closest('.compose-row')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add note' })).toBeNull();
    await userEvent.type(field, 'Seen');
    const add = screen.getByRole('button', { name: 'Add note' });
    expect(add.textContent).toBe('');
    expect(add.querySelector('svg')).not.toBeNull();
    expect(add.parentElement).toBe(field.parentElement);
    await userEvent.type(field, '{Enter}');
    expect(onAdd).toHaveBeenCalledWith('Seen', [], expect.any(String));
  });
});
