import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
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

interface HeldAnswer {
  readonly onAdd: ReturnType<typeof vi.fn<(...args: unknown[]) => Promise<void>>>;
  readonly succeed: () => Promise<void>;
  readonly fail: () => Promise<void>;
}

function heldAnswers(): HeldAnswer {
  const answers: { resolve: () => void; reject: (error: Error) => void }[] = [];
  const onAdd = vi.fn(
    () =>
      new Promise<void>((resolve, reject) => {
        answers.push({ resolve, reject });
      }),
  );
  return {
    onAdd,
    succeed: async () => {
      await act(async () => {
        answers.shift()?.resolve();
        await Promise.resolve();
      });
    },
    fail: async () => {
      await act(async () => {
        answers.shift()?.reject(new Error('offline'));
        await Promise.resolve();
      });
    },
  };
}

function photo(id: number): Attachment {
  return {
    id,
    cardId: 1,
    noteId: null,
    planItemId: null,
    substepId: null,
    name: 'photo.jpg',
    mime: 'image/jpeg',
    size: 2048,
    storedName: `1/ab12-photo${String(id)}.jpg`,
    path: `/home/u/.tracker/attachments/1/ab12-photo${String(id)}.jpg`,
    createdAt: '2026-12-05T10:00:00.000Z',
    createdBy: 'user',
  };
}

function finishedUploads(): UploadFile {
  let nextId = 1;
  return () => {
    const id = nextId;
    nextId += 1;
    return { done: Promise.resolve(photo(id)), abort: () => undefined };
  };
}

async function attachPhoto(): Promise<void> {
  await act(async () => {
    fireEvent.change(screen.getByLabelText('Choose files'), {
      target: { files: [new File([new Uint8Array(8)], 'photo.jpg', { type: 'image/jpeg' })] },
    });
    await Promise.resolve();
  });
}

function requestIdOf(call: unknown[] | undefined): unknown {
  return call?.[2];
}

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:preview');
  URL.revokeObjectURL = vi.fn();
  emulateScreenWidth(1200);
});

afterEach(() => {
  vi.unstubAllGlobals();
  emulateTouchScreen(false);
  emulateScreenWidth(1200);
});

describe('sending a new step or note once', () => {
  it('sends a step with a photo once when Enter is pressed twice before the board answers', async () => {
    const answers = heldAnswers();
    render(
      <PlanChecklist
        items={[]}
        {...checklistHandlers}
        onAdd={answers.onAdd}
        onUpload={finishedUploads()}
      />,
    );
    await attachPhoto();
    const field = screen.getByRole('textbox', { name: 'New step' });
    await userEvent.type(field, 'Charger{Enter}{Enter}');
    expect(answers.onAdd).toHaveBeenCalledTimes(1);
    expect(answers.onAdd).toHaveBeenCalledWith('Charger', [1], expect.any(String));
  });

  it('sends a note once when Add note is clicked twice before the board answers', async () => {
    const answers = heldAnswers();
    render(<NotesFeed notes={[]} onAdd={answers.onAdd} onDelete={vi.fn()} />);
    await userEvent.type(screen.getByRole('textbox', { name: 'New note' }), 'Seen');
    const add = screen.getByRole('button', { name: 'Add note' });
    await userEvent.click(add);
    fireEvent.submit(add.closest('form') ?? add);
    expect(answers.onAdd).toHaveBeenCalledTimes(1);
  });

  it('takes the text and the files out of the field as the note is sent', async () => {
    const answers = heldAnswers();
    render(
      <NotesFeed
        notes={[]}
        onAdd={answers.onAdd}
        onDelete={vi.fn()}
        onUpload={finishedUploads()}
      />,
    );
    await attachPhoto();
    const field = screen.getByRole('textbox', { name: 'New note' });
    await userEvent.type(field, 'Seen{Enter}');
    expect((field as HTMLTextAreaElement).value).toBe('');
    expect(screen.queryByRole('list', { name: 'Files to attach' })).toBeNull();
    await answers.succeed();
    expect((field as HTMLTextAreaElement).value).toBe('');
    expect(screen.queryByRole('list', { name: 'Files to attach' })).toBeNull();
  });

  it('puts the text and the files back when sending fails, and resends under the same request id', async () => {
    const answers = heldAnswers();
    render(
      <NotesFeed
        notes={[]}
        onAdd={answers.onAdd}
        onDelete={vi.fn()}
        onUpload={finishedUploads()}
      />,
    );
    await attachPhoto();
    const field = screen.getByRole('textbox', { name: 'New note' });
    await userEvent.type(field, 'Seen{Enter}');
    await answers.fail();
    expect((field as HTMLTextAreaElement).value).toBe('Seen');
    expect(screen.getByRole('list', { name: 'Files to attach' })).toBeDefined();
    await userEvent.click(screen.getByRole('button', { name: 'Add note' }));
    expect(answers.onAdd).toHaveBeenCalledTimes(2);
    expect(answers.onAdd.mock.calls[1]?.slice(0, 2)).toEqual(['Seen', [1]]);
    expect(requestIdOf(answers.onAdd.mock.calls[1])).toBe(requestIdOf(answers.onAdd.mock.calls[0]));
  });

  it('sends a changed note after a failure under a new request id', async () => {
    const answers = heldAnswers();
    render(<NotesFeed notes={[]} onAdd={answers.onAdd} onDelete={vi.fn()} />);
    const field = screen.getByRole('textbox', { name: 'New note' });
    await userEvent.type(field, 'Seen{Enter}');
    await answers.fail();
    await userEvent.type(field, ' twice{Enter}');
    expect(answers.onAdd.mock.calls[1]?.[0]).toBe('Seen twice');
    expect(requestIdOf(answers.onAdd.mock.calls[1])).not.toBe(
      requestIdOf(answers.onAdd.mock.calls[0]),
    );
  });

  it('sends the next note under a new request id', async () => {
    const answers = heldAnswers();
    render(<NotesFeed notes={[]} onAdd={answers.onAdd} onDelete={vi.fn()} />);
    const field = screen.getByRole('textbox', { name: 'New note' });
    await userEvent.type(field, 'One{Enter}');
    await answers.succeed();
    await userEvent.type(field, 'One{Enter}');
    expect(answers.onAdd).toHaveBeenCalledTimes(2);
    expect(requestIdOf(answers.onAdd.mock.calls[1])).not.toBe(
      requestIdOf(answers.onAdd.mock.calls[0]),
    );
  });

  it('holds a note typed while the last one is being sent until the board answers', async () => {
    const answers = heldAnswers();
    render(<NotesFeed notes={[]} onAdd={answers.onAdd} onDelete={vi.fn()} />);
    const field = screen.getByRole('textbox', { name: 'New note' });
    await userEvent.type(field, 'One{Enter}Two{Enter}');
    expect(answers.onAdd).toHaveBeenCalledTimes(1);
    expect((field as HTMLTextAreaElement).value).toBe('Two');
    await answers.succeed();
    await userEvent.type(field, '{Enter}');
    expect(answers.onAdd).toHaveBeenLastCalledWith('Two', [], expect.any(String));
  });
});

describe('sending once from a phone', () => {
  beforeEach(() => {
    emulateScreenWidth(390);
    emulateTouchScreen(true);
    offerSpeechRecognition();
  });

  it('sends once on a double tap of send and keeps the send button instead of the microphone', async () => {
    const answers = heldAnswers();
    render(<NotesFeed notes={[]} onAdd={answers.onAdd} onDelete={vi.fn()} />);
    await userEvent.type(screen.getByRole('textbox', { name: 'New note' }), 'Seen');
    const send = screen.getByRole('button', { name: 'Add note' });
    await userEvent.click(send);
    await userEvent.click(screen.getByRole('button', { name: 'Add note' }));
    expect(answers.onAdd).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Dictate' })).toBeNull();
    await answers.succeed();
    expect(screen.getByRole('button', { name: 'Dictate' })).toBeDefined();
  });

  it('sends dictated words once and ignores Enter while they are being sent', async () => {
    const answers = heldAnswers();
    render(<PlanChecklist items={[]} {...checklistHandlers} onAdd={answers.onAdd} />);
    const field = screen.getByRole('textbox', { name: 'New step' });
    await userEvent.click(screen.getByRole('button', { name: 'Dictate' }));
    act(() => {
      latestRecognition().hear([{ transcript: 'check the charger', isFinal: false }]);
    });
    await userEvent.type(field, '{Enter}');
    await userEvent.type(field, '{Enter}');
    expect(answers.onAdd).toHaveBeenCalledTimes(1);
    expect(answers.onAdd).toHaveBeenCalledWith('check the charger', [], expect.any(String));
    await waitFor(() => {
      expect((field as HTMLTextAreaElement).value).toBe('');
    });
  });
});
